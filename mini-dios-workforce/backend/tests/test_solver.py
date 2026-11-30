"""Tests for Mini-DIOS Plastics Deterministic OR-Tools CP-SAT Solver (HC1-HC6 & ROI vs. FIFO)."""
from __future__ import annotations

from core.ontology import (
    MachineBreakdown,
    MoldPmLock,
    PlantPhysicsConfig,
    PressMachine,
    ProductionOrder,
    ResinShortage,
    ScenarioDisruptions,
    SolverConfig,
)
from core.seed import default_config, demo_dataset
from core.solver import solve_plant_schedule


def test_demo_solve_passes_all_6_hard_constraints_and_beats_fifo_baseline():
    ds = demo_dataset()
    cfg = default_config()
    res = solve_plant_schedule(ds, cfg)

    assert res.status in ("OPTIMAL", "FEASIBLE")
    assert res.audit.all_hard_constraints_passed is True
    assert len(res.audit.constraints_verified) == 6
    assert all(c.passed and c.violations == 0 for c in res.audit.constraints_verified)
    assert all(c.passed and c.violations == 0 for c in res.audit.baseline_constraints_verified)

    # All 24 orders must be scheduled in normal stock conditions
    assert res.optimized.kpis.unscheduled_orders == 0
    assert len([j for j in res.optimized.jobs if j.scheduled]) == 24

    # CP-SAT light-to-dark color sequencing + mold grouping MUST beat naive FIFO baseline
    assert res.scorecard.purge_scrap_kg_saved > 0
    assert res.scorecard.changeover_hours_saved > 0
    assert res.scorecard.cash_savings > 0
    assert res.optimized.kpis.purge_scrap_kg < res.baseline.kpis.purge_scrap_kg
    assert res.optimized.kpis.changeover_hours < res.baseline.kpis.changeover_hours


def test_drying_lead_time_and_auto_mold_pm_strictly_enforced():
    ds = demo_dataset()
    res = solve_plant_schedule(ds, default_config())

    # PET & ABS require 6h (360 min) drying floor before production starts
    for j in res.optimized.jobs:
        if not j.scheduled:
            continue
        if j.resin_code in ("PET", "ABS"):
            assert j.start_min >= 360, f"{j.order_id} ({j.resin_code}) started at {j.start_min}m < 360m"
        # M-04 is at 96.4% shot life -> 6h (360 min) mandatory PM block before first run
        if j.mold_id == "M-04":
            assert j.start_min >= 360, f"M-04 order {j.order_id} started at {j.start_min}m during PM block"


def test_composable_breakdown_pm_lock_and_rush_order_simultaneously():
    ds = demo_dataset()
    cfg = SolverConfig(
        w_changeover_scrap=35,
        w_otif=35,
        w_energy_cost=15,
        w_working_capital=15,
        scenarios=ScenarioDisruptions(
            machine_breakdowns=[MachineBreakdown(machine_id="P-500T", start_hr=48.0, duration_hrs=18.0)],
            mold_pm_locks=[MoldPmLock(mold_id="M-01", duration_hrs=8.0)],
            rush_orders=[
                ProductionOrder(
                    order_id="RUSH-CAP-01",
                    customer="Almarai Urgent Export",
                    sku_name="28mm CSD Cap — White Rush",
                    mold_id="M-01",
                    resin_code="HDPE",
                    color="White",
                    quantity_pcs=40_000,
                    part_weight_g=2.8,
                    max_regrind_pct=0.0,
                    due_hr=108.0,
                    late_penalty_per_hr=750.0,
                    is_export=True,
                )
            ],
        ),
    )
    res = solve_plant_schedule(ds, cfg)
    assert res.status in ("OPTIMAL", "FEASIBLE")
    assert res.audit.all_hard_constraints_passed is True

    # Verify zero overlap with P-500T breakdown [2880..3960m]
    for j in res.optimized.jobs:
        if j.scheduled and j.machine_id == "P-500T":
            assert j.end_min <= 2880 or j.setup_start_min >= 3960
        if j.scheduled and j.mold_id == "M-01":
            assert j.start_min >= 480  # 8h PM lock

    # Rush order must be present and scheduled
    rush_job = next(j for j in res.optimized.jobs if j.order_id == "RUSH-CAP-01")
    assert rush_job.scheduled is True


def test_resin_shortage_enforces_virgin_cap_and_protects_food_regrind():
    ds = demo_dataset()
    # Severe 60% HDPE virgin cut + 30% non-food regrind override
    cfg = SolverConfig(
        scenarios=ScenarioDisruptions(
            resin_shortages=[ResinShortage(resin_code="HDPE", available_pct_reduction=60.0, virgin_price_spike_pct=25.0)],
            allow_regrind_override_pct=30.0,
        )
    )
    res = solve_plant_schedule(ds, cfg)
    assert res.status in ("OPTIMAL", "FEASIBLE")
    assert res.audit.all_hard_constraints_passed is True

    hdpe_usage = next(r for r in res.optimized.resin_usage if r.resin_code == "HDPE")
    # Effective HDPE virgin stock = 18500 * 0.40 = 7400 kg
    assert hdpe_usage.virgin_available_kg == 7400.0
    assert hdpe_usage.virgin_used_kg + hdpe_usage.purge_scrap_kg <= 7400.5

    # Verify food-grade HDPE orders (max_regrind_pct == 0) NEVER get regrind even with override
    food_ids = {o.order_id for o in ds.orders if o.max_regrind_pct == 0.0}
    for j in res.optimized.jobs:
        if j.order_id in food_ids and j.scheduled:
            assert j.regrind_kg == 0.0


def test_ramadan_and_peak_tariff_modes_solve_cleanly():
    ds = demo_dataset()
    cfg = SolverConfig(avoid_peak_tariff_hrs=True, ramadan_shift_mode=True)
    res = solve_plant_schedule(ds, cfg)
    assert res.status in ("OPTIMAL", "FEASIBLE")
    assert res.audit.all_hard_constraints_passed is True
    types = {a.type for a in res.applied_scenarios}
    assert "peak_tariff_avoidance" in types
    assert "ramadan_shift_mode" in types


def test_plant_physics_config_deterministically_changes_kpis_and_edited_entities():
    ds = demo_dataset()
    base_res = solve_plant_schedule(ds, default_config())

    # 1. Doubling dark_to_light_purge_kg increases FIFO purge scrap kg & cost deterministically
    cfg_double_purge = SolverConfig(physics=PlantPhysicsConfig(dark_to_light_purge_kg=64.0))
    purge_res = solve_plant_schedule(ds, cfg_double_purge)
    assert purge_res.audit.all_hard_constraints_passed is True
    assert purge_res.baseline.kpis.purge_scrap_kg >= base_res.baseline.kpis.purge_scrap_kg + 150.0
    assert purge_res.baseline.kpis.purge_scrap_cost > base_res.baseline.kpis.purge_scrap_cost

    # 2. Doubling energy_tariff_per_kwh doubles energy cost deterministically
    cfg_double_energy = SolverConfig(physics=PlantPhysicsConfig(energy_tariff_per_kwh=0.64))
    energy_res = solve_plant_schedule(ds, cfg_double_energy)
    assert energy_res.audit.all_hard_constraints_passed is True
    assert energy_res.optimized.kpis.energy_cost > base_res.optimized.kpis.energy_cost * 1.8

    # 3. Increasing holding_cost_per_kg_per_day raises WIP holding cost
    cfg_high_wip = SolverConfig(physics=PlantPhysicsConfig(holding_cost_per_kg_per_day=2.5))
    wip_res = solve_plant_schedule(ds, cfg_high_wip)
    assert wip_res.audit.all_hard_constraints_passed is True
    assert wip_res.optimized.kpis.wip_holding_cost > base_res.optimized.kpis.wip_holding_cost * 5.0

    # 4. Ramadan shift hours (4h vs 6h) increases shift labor operating cost
    cfg_ram_6 = SolverConfig(ramadan_shift_mode=True, physics=PlantPhysicsConfig(ramadan_shift_hours=6))
    cfg_ram_4 = SolverConfig(ramadan_shift_mode=True, physics=PlantPhysicsConfig(ramadan_shift_hours=4))
    ram_6_res = solve_plant_schedule(ds, cfg_ram_6)
    ram_4_res = solve_plant_schedule(ds, cfg_ram_4)
    assert ram_4_res.optimized.kpis.operating_cost > ram_6_res.optimized.kpis.operating_cost

    # 5. Adding an extra press + order + 240h horizon is reflected directly in solve output
    edited_ds = ds.model_copy(deep=True)
    edited_ds.presses.append(
        PressMachine(
            machine_id="P-400T",
            name="Engel 400T Studio Press",
            process_type="Injection",
            tonnage=400,
            supports_hot_runner=True,
            hourly_energy_kwh=62.0,
            hourly_operating_cost=240.0,
            status="active",
        )
    )
    edited_ds.molds[0].compatible_machines.append("P-400T")
    edited_ds.orders.append(
        ProductionOrder(
            order_id="ORD-25",
            customer="Studio Test Client",
            sku_name="28mm Studio Cap — Yellow",
            mold_id="M-01",
            resin_code="HDPE",
            color="Yellow",
            quantity_pcs=50_000,
            part_weight_g=2.8,
            max_regrind_pct=0.0,
            due_hr=210.0,
            late_penalty_per_hr=400.0,
            is_export=True,
        )
    )
    edited_res = solve_plant_schedule(
        edited_ds,
        SolverConfig(physics=PlantPhysicsConfig(horizon_hrs=240, max_solve_seconds=3.0)),
    )
    assert edited_res.audit.all_hard_constraints_passed is True
    assert edited_res.optimized.kpis.total_orders == 25
    assert edited_res.audit.solver_params["horizon_hrs"] == 240
    assert any(p.machine_id == "P-400T" for p in edited_res.optimized.press_summaries)
    assert any(j.order_id == "ORD-25" and j.scheduled for j in edited_res.optimized.jobs)


# --------------------------------------------------------------------------------------------
# Press tonnage eligibility & penalty calibration (v1.5)
# --------------------------------------------------------------------------------------------
def test_undersized_press_never_eligible(monkeypatch):
    import copy

    from core.ontology import Mold, compatible_active_presses, press_ineligibility_reason

    ds = demo_dataset()
    presses_by_id = {p.machine_id: p for p in ds.presses}
    m01 = next(m for m in ds.molds if m.mold_id == "M-01")
    assert {p.machine_id for p in compatible_active_presses(m01, presses_by_id)} == {"P-150T", "P-250T"}

    ds.molds[[m.mold_id for m in ds.molds].index("M-01")].required_tonnage = 200.0
    m01 = next(m for m in ds.molds if m.mold_id == "M-01")
    assert [p.machine_id for p in compatible_active_presses(m01, presses_by_id)] == ["P-250T"]
    assert "clamp tonnage below required 200 t" in (press_ineligibility_reason(m01, presses_by_id["P-150T"]) or "")
    # Blow-molding presses skip the tonnage check
    m09 = next(m for m in ds.molds if m.mold_id == "M-09")
    assert m09.required_tonnage is None
    assert compatible_active_presses(m09, presses_by_id)

    # Both engines place no job on the undersized press
    for flag in ("false", "true"):
        monkeypatch.setenv("USE_UEM_ENGINE", flag)
        cfg = default_config()
        cfg.max_solve_seconds = 4.0
        cfg.physics.max_solve_seconds = 4.0
        res = solve_plant_schedule(copy.deepcopy(ds), cfg)
        assert res.audit.all_hard_constraints_passed is True
        m01_jobs = [j for j in res.optimized.jobs if j.mold_id == "M-01" and j.scheduled]
        assert m01_jobs and all(j.machine_id == "P-250T" for j in m01_jobs)

    # Legacy Mold JSON without the field still loads
    legacy_json = {
        "mold_id": "M-X",
        "name": "Legacy Mold",
        "compatible_machines": ["P-150T"],
        "cavities": 4,
        "cycle_time_sec": 12.0,
        "base_changeover_mins": 60,
        "current_shots": 0,
        "maintenance_interval_shots": 100000,
        "pm_duration_hrs": 4.0,
    }
    assert Mold.model_validate(legacy_json).required_tonnage is None


def test_seed_required_tonnage_matches_adapter_derivation():
    from adapters.plastics import required_clamp_tons

    # (area cm2 per cavity, cavities, class) used to derive each seed literal
    derivation = {
        "M-01": (7.1, 32, "CLOSURE"),
        "M-02": (13.9, 16, "CLOSURE"),
        "M-03": (71.0, 8, "THIN_WALL"),
        "M-04": (183.0, 4, "POLYOLEFIN_GENERAL"),
        "M-05": (3.0, 16, "PET_PREFORM"),
        "M-06": (551.0, 2, "PS_ABS"),
        "M-07": (707.0, 1, "POLYOLEFIN_DEEP_DRAW"),
        "M-08": (2001.0, 1, "POLYOLEFIN_CRATE_GRID"),
    }
    molds = {m.mold_id: m for m in demo_dataset().molds}
    for mid, (area, cav, klass) in derivation.items():
        assert molds[mid].cavities == cav
        assert molds[mid].required_tonnage == __import__("pytest").approx(required_clamp_tons(area, cav, klass), abs=1.0)
    assert molds["M-09"].required_tonnage is None and molds["M-10"].required_tonnage is None
    # Every seed order keeps at least one eligible press
    ds = demo_dataset()
    from core.ontology import compatible_active_presses

    pbi = {p.machine_id: p for p in ds.presses}
    mbi = {m.mold_id: m for m in ds.molds}
    for o in ds.orders:
        assert compatible_active_presses(mbi[o.mold_id], pbi), o.order_id


def test_late_weight_scales_proportionally_vs_scrap():
    from adapters.plastics import compile_plastics_to_uem_graph
    from core.ontology import (
        late_penalty_cents_per_min,
        safety_buffer_penalty_cents_per_min,
        setup_downtime_cents_per_min,
        unscheduled_penalty_cents,
    )

    base = demo_dataset()
    cfg = default_config()
    ph = cfg.physics
    big = [o for o in base.orders if o.late_penalty_per_hr >= 300]
    assert big
    horizon_mins = ph.horizon_hrs * 60

    def graph_for(k: float):
        ds = demo_dataset()
        for o in ds.orders:
            o.late_penalty_per_hr = o.late_penalty_per_hr * k
        return ds, compile_plastics_to_uem_graph(ds, cfg, {}, {}, horizon_mins)

    ds1, g1 = graph_for(1.0)
    ds3, g3 = graph_for(3.0)
    by1 = {a.activity_id: a for a in g1.activities}
    by3 = {a.activity_id: a for a in g3.activities}
    for o1, o3 in zip(ds1.orders, ds3.orders):
        c1 = late_penalty_cents_per_min(o1, ph)
        c3 = late_penalty_cents_per_min(o3, ph)
        assert c3 == 3 * c1 or abs(c3 - 3 * c1) <= 2  # integer rounding only
        # Legacy helper and adapter activity carry identical values
        assert by1[o1.order_id].tardiness_penalty_cents_per_min == c1
        assert by3[o3.order_id].tardiness_penalty_cents_per_min == c3
        if o1.is_export:
            assert safety_buffer_penalty_cents_per_min(o3, ph) >= safety_buffer_penalty_cents_per_min(o1, ph)
    # Setup/purge (scrap) term does not move with the lateness weight
    assert g1.transitions.setup_downtime_cost_cents_per_min == g3.transitions.setup_downtime_cost_cents_per_min
    assert g1.transitions.setup_downtime_cost_cents_per_min == setup_downtime_cents_per_min(ph)
    assert setup_downtime_cents_per_min(ph) == int(round(250.0 / 60.0 * 100))
    # Drop penalty includes the order value on top of the lateness horizon
    o = ds1.orders[0]
    assert unscheduled_penalty_cents(o, ph, ph.horizon_hrs) > int(
        round(100 * o.late_penalty_per_hr * (ph.horizon_hrs + 24.0))
    )
