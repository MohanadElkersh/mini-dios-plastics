"""Mid-horizon breakdown "re-plan from now" freeze (both engines) + no-op guarantees.

Fast tier everywhere: assertions are about frozen-job equality and rule membership, never objectives.
"""
from __future__ import annotations

import pytest

from core.default_snapshot import serve_default_snapshot
from core.disruptions import apply_plant_scenarios
from core.ontology import MachineBreakdown
from core.replan import (
    FreezeSpec,
    build_freeze,
    compute_replan_now_min,
    freeze_clause,
)
from core.seed import default_config, demo_dataset
from core.solver import (
    _freeze_prepass,
    run_fifo_baseline,
    set_sandbox_engine_override,
    solve_plant_schedule,
)
from core.uem import (
    ActivityNode,
    ResourceNode,
    UEMGraph,
    UEMScheduledActivity,
    UEMSolution,
)
from core.uem_verify import verify_uem_solution

ENGINES = ("legacy_cpsat_v1", "uem_di_v1")
BROKEN_PRESS = "P-500T"
START_HR = 48.0
DURATION_HRS = 18.0
T_MIN = int(START_HR * 60)
DEFAULT_FACTORY_WEEKLY_SAVINGS_SAR = 16527.84


def _fast_cfg(*breakdowns: MachineBreakdown):
    cfg = default_config().model_copy(deep=True)
    cfg.max_solve_seconds = 4.0
    cfg.scenarios.machine_breakdowns = list(breakdowns)
    return cfg


def _midshift_cfg():
    return _fast_cfg(MachineBreakdown(machine_id=BROKEN_PRESS, start_hr=START_HR, duration_hrs=DURATION_HRS))


def _key(job):
    return (job.machine_id, job.setup_start_min, job.start_min, job.end_min)


@pytest.fixture(scope="module")
def replan_runs():
    """One as-planned reference + one re-plan solve per engine (shared by the module)."""
    ds = demo_dataset()
    out: dict[str, dict] = {}
    for engine in ENGINES:
        sandbox = f"replan-{engine}"
        set_sandbox_engine_override(sandbox, engine)  # type: ignore[arg-type]
        try:
            cfg = _midshift_cfg()
            ref_cfg = _fast_cfg()
            ref = serve_default_snapshot(ds, ref_cfg, engine)
            assert ref is not None, "shipped default snapshot is required for the reference"
            res = solve_plant_schedule(ds, cfg, sandbox_id=sandbox)
        finally:
            set_sandbox_engine_override(sandbox, None)
        eff_ds = apply_plant_scenarios(ds, cfg).dataset
        _, spec = build_freeze(eff_ds, cfg, ref.optimized, T_MIN)
        out[engine] = {"ref": ref, "res": res, "spec": spec, "cfg": cfg, "eff_ds": eff_ds}
    return out


def test_no_breakdown_or_start_zero_has_no_freeze_and_identical_baseline():
    ds = demo_dataset()

    # No breakdown / breakdown at hour 0 -> no freeze, no extra solve, nothing computed.
    assert compute_replan_now_min(default_config()) == 0
    zero_cfg = _fast_cfg(MachineBreakdown(machine_id=BROKEN_PRESS, start_hr=0.0, duration_hrs=12.0))
    assert compute_replan_now_min(zero_cfg) == 0
    assert _freeze_prepass(ds, default_config(), "legacy_cpsat_v1", None) is None
    assert _freeze_prepass(ds, zero_cfg, "uem_di_v1", None) is None
    assert compute_replan_now_min(_midshift_cfg()) == T_MIN

    # Default factory savings are untouched (proven snapshot, both engines).
    for engine in ENGINES:
        snap = serve_default_snapshot(ds, default_config(), engine)
        assert snap is not None
        assert snap.financials.total_weekly_savings == pytest.approx(DEFAULT_FACTORY_WEEKLY_SAVINGS_SAR, abs=0.005)
        assert "replan_from_min" not in snap.audit.solver_params

    # FIFO baseline is identical with freeze=None and with an empty freeze.
    state = apply_plant_scenarios(ds, default_config())
    horizon = 168 * 60 * 2
    plain = run_fifo_baseline(state.dataset, default_config(), state.mold_pm_durations_hrs, horizon)
    empty = run_fifo_baseline(
        state.dataset,
        default_config(),
        state.mold_pm_durations_hrs,
        horizon,
        freeze=FreezeSpec(now_min=0, fixed={}),
    )
    assert [(j.order_id, *_key(j)) for j in plain.jobs] == [(j.order_id, *_key(j)) for j in empty.jobs]


def test_freeze_set_rules_a_b_c_cprime_d():
    ds = demo_dataset()
    ref = serve_default_snapshot(ds, _fast_cfg(), "legacy_cpsat_v1")
    assert ref is not None
    ref_jobs = {j.order_id: j for j in ref.optimized.jobs if j.scheduled}
    cfg = _midshift_cfg()
    eff_ds = apply_plant_scenarios(ds, cfg).dataset
    new_ds, spec = build_freeze(eff_ds, cfg, ref.optimized, T_MIN)
    new_orders = {o.order_id: o for o in new_ds.orders}
    orig_orders = {o.order_id: o for o in eff_ds.orders}

    crossing_broken = []
    for oid, j in ref_jobs.items():
        if j.end_min <= T_MIN:  # rule A
            assert oid in spec.fixed and spec.fixed[oid].machine_id == j.machine_id
            assert (spec.fixed[oid].setup_start_min, spec.fixed[oid].start_min) == (j.setup_start_min, j.start_min)
        elif j.setup_start_min >= T_MIN:  # rule D
            assert oid not in spec.fixed
            assert new_orders[oid].quantity_pcs == orig_orders[oid].quantity_pcs
        elif j.machine_id != BROKEN_PRESS:  # rule B
            assert oid in spec.fixed
            assert new_orders[oid].quantity_pcs == orig_orders[oid].quantity_pcs
        elif j.start_min < T_MIN:
            crossing_broken.append(oid)

    # Rule C: production cut by the breakdown -> finished part locked, remainder is a free "-REM" order.
    assert crossing_broken, "demo reference must have a run cut by a 48h breakdown on the heavy press"
    molds = {m.mold_id: m for m in eff_ds.molds}
    for oid in crossing_broken:
        j = ref_jobs[oid]
        o = orig_orders[oid]
        m = molds[o.mold_id]
        shots = ((T_MIN - j.start_min) * 60) // m.cycle_time_sec
        done_qty = int(shots * m.cavities)
        if f"{oid}-REM" in new_orders:
            assert oid in spec.fixed and f"{oid}-REM" in spec.rem_order_ids
            assert new_orders[oid].quantity_pcs == done_qty
            assert new_orders[oid].quantity_pcs + new_orders[f"{oid}-REM"].quantity_pcs == o.quantity_pcs
            assert f"{oid}-REM" not in spec.fixed
            assert spec.fixed[oid].start_min == j.start_min
        else:  # released (done part too small) -> treated as rule D
            assert oid not in spec.fixed
    assert spec.locked_count == len(spec.fixed) > 0
    assert freeze_clause(spec) == (
        f"{spec.locked_count} jobs before H48 locked (already run); plan revised from H48."
    )

    # Rule C': changeover began, production had not started when the breakdown hit -> released.
    setup_job = next(
        j
        for j in sorted(ref_jobs.values(), key=lambda x: x.setup_start_min)
        if j.setup_mins > 0 and j.setup_start_min >= 60
    )
    t_cp = setup_job.setup_start_min + 1
    cfg_cp = _fast_cfg(MachineBreakdown(machine_id=setup_job.machine_id, start_hr=t_cp / 60.0, duration_hrs=6.0))
    eff_cp = apply_plant_scenarios(ds, cfg_cp).dataset
    cp_ds, cp_spec = build_freeze(eff_cp, cfg_cp, ref.optimized, t_cp)
    assert setup_job.order_id not in cp_spec.fixed
    assert f"{setup_job.order_id}-REM" not in {o.order_id for o in cp_ds.orders}
    cp_orders = {o.order_id: o for o in cp_ds.orders}
    assert cp_orders[setup_job.order_id].quantity_pcs == setup_job.quantity_pcs

    # No-op input: nothing before T -> nothing locked, clause empty.
    _, none_spec = build_freeze(eff_ds, cfg, ref.optimized, 1)
    assert freeze_clause(FreezeSpec(now_min=60, fixed={})) == ""
    assert none_spec.rem_order_ids == []


@pytest.mark.parametrize("engine", ENGINES)
def test_midshift_breakdown_preserves_prebreakdown_jobs(replan_runs, engine):
    run = replan_runs[engine]
    ref, res, spec = run["ref"], run["res"], run["spec"]
    assert res.status in ("OPTIMAL", "FEASIBLE")
    assert res.audit.all_hard_constraints_passed is True
    assert res.audit.solver_params.get("replan_from_min") == T_MIN

    ref_jobs = {j.order_id: j for j in ref.optimized.jobs if j.scheduled}
    new_jobs = {j.order_id: j for j in res.optimized.jobs if j.scheduled}

    # Finished-before-T jobs and undisturbed in-progress jobs on other presses never move.
    checked = 0
    for oid, j in ref_jobs.items():
        undisturbed = j.end_min <= T_MIN or (j.setup_start_min < T_MIN < j.end_min and j.machine_id != BROKEN_PRESS)
        if undisturbed:
            assert oid in new_jobs, f"{oid} vanished from the re-plan"
            assert _key(new_jobs[oid]) == _key(j), f"{oid} moved: {_key(j)} -> {_key(new_jobs[oid])}"
            checked += 1
    assert checked >= 5

    # Every pinned assignment (incl. the finished part of a split run) is honoured exactly.
    assert spec.fixed
    for oid, fa in spec.fixed.items():
        nj = new_jobs[oid]
        assert (nj.machine_id, nj.setup_start_min, nj.start_min) == (fa.machine_id, fa.setup_start_min, fa.start_min)
    for rem_id in spec.rem_order_ids:
        assert rem_id in new_jobs
        assert new_jobs[rem_id].setup_start_min >= T_MIN

    # Nothing on the broken press overlaps the outage window.
    w_end = int((START_HR + DURATION_HRS) * 60)
    for j in new_jobs.values():
        if j.machine_id == BROKEN_PRESS:
            assert not (j.end_min > T_MIN and j.setup_start_min < w_end), f"{j.order_id} overlaps the outage"

    # Free jobs never start their changeover before "now".
    for oid, j in new_jobs.items():
        if oid not in spec.fixed:
            assert j.setup_start_min >= T_MIN, f"{oid} busy start {j.setup_start_min} < {T_MIN}"

    clause = f"{spec.locked_count} jobs before H48 locked (already run); plan revised from H48."
    bd_desc = next(a.description for a in res.applied_scenarios if a.type == "machine_breakdown")
    assert clause in bd_desc


def test_midshift_breakdown_fifo_baseline_honours_freeze(replan_runs):
    run = replan_runs["legacy_cpsat_v1"]
    spec = run["spec"]
    base_jobs = {j.order_id: j for j in run["res"].baseline.jobs if j.scheduled}
    ref_jobs = {j.order_id: j for j in run["ref"].optimized.jobs if j.scheduled}
    for oid, fa in spec.fixed.items():
        bj = base_jobs[oid]
        assert (bj.machine_id, bj.start_min) == (fa.machine_id, fa.start_min)
        assert bj.setup_start_min == ref_jobs[oid].setup_start_min
    for oid, bj in base_jobs.items():
        if oid not in spec.fixed:
            assert bj.setup_start_min >= T_MIN
    assert all(c.passed for c in run["res"].audit.baseline_constraints_verified)


def test_midshift_breakdown_engine_parity(replan_runs):
    leg, uem = replan_runs["legacy_cpsat_v1"], replan_runs["uem_di_v1"]
    # The shipped references are the same proven schedule, so the shared build_freeze emits one pin map.
    assert leg["ref"].audit.schedule_sha256 == uem["ref"].audit.schedule_sha256
    assert leg["spec"].fixed == uem["spec"].fixed
    assert leg["spec"].rem_order_ids == uem["spec"].rem_order_ids
    assert leg["res"].active_engine == "legacy_cpsat_v1"
    assert uem["res"].active_engine == "uem_di_v1"

    leg_jobs = {j.order_id: j for j in leg["res"].optimized.jobs if j.scheduled}
    uem_jobs = {j.order_id: j for j in uem["res"].optimized.jobs if j.scheduled}
    assert leg["spec"].fixed
    for oid, fa in leg["spec"].fixed.items():
        assert _key(leg_jobs[oid]) == _key(uem_jobs[oid])
        assert (leg_jobs[oid].machine_id, leg_jobs[oid].start_min) == (fa.machine_id, fa.start_min)
    assert set(leg_jobs) == set(uem_jobs)
    assert uem["res"].audit.solver_params["replan_from_min"] == leg["res"].audit.solver_params["replan_from_min"]


def test_uem_verify_flags_moved_fixed_activity():
    graph = UEMGraph(
        horizon_mins=1440,
        base_horizon_mins=1440,
        resources=[ResourceNode(resource_id="R1", name="R1"), ResourceNode(resource_id="R2", name="R2")],
        activities=[
            ActivityNode(
                activity_id="A1",
                name="A1",
                duration_mins=60,
                due_min=600,
                compatible_primary_ids=["R1", "R2"],
                fixed_primary_id="R1",
                fixed_start_min=0,
                fixed_busy_start_min=0,
            ),
            ActivityNode(
                activity_id="A2",
                name="A2",
                duration_mins=60,
                due_min=900,
                compatible_primary_ids=["R1"],
                busy_floor_min=120,
            ),
        ],
    )

    def solution(a1_start: int, a1_res: str, a2_busy: int) -> UEMSolution:
        return UEMSolution(
            status="OPTIMAL",
            solve_time_ms=1,
            objective_value=0.0,
            best_bound=0.0,
            gap_pct=0.0,
            activities=[
                UEMScheduledActivity(
                    activity_id="A1",
                    scheduled=True,
                    primary_resource_id=a1_res,
                    setup_start_min=a1_start,
                    start_min=a1_start,
                    end_min=a1_start + 60,
                ),
                UEMScheduledActivity(
                    activity_id="A2",
                    scheduled=True,
                    primary_resource_id="R1",
                    setup_start_min=a2_busy,
                    start_min=a2_busy,
                    end_min=a2_busy + 60,
                ),
            ],
        )

    def p5(sol: UEMSolution):
        return next(c for c in verify_uem_solution(graph, sol) if c.primitive_id == "UEM-P5")

    assert p5(solution(0, "R1", 120)).passed is True
    moved = p5(solution(30, "R1", 120))
    assert moved.passed is False and any("pinned activity moved" in d for d in moved.details)
    wrong_res = p5(solution(0, "R2", 120))
    assert wrong_res.passed is False and any("pinned to resource R1" in d for d in wrong_res.details)
    early = p5(solution(0, "R1", 90))
    assert early.passed is False and any("busy floor" in d for d in early.details)


@pytest.mark.parametrize("engine", ENGINES)
def test_midshift_breakdown_reports_rem_map_and_baseline_reuse(replan_runs, engine):
    run = replan_runs[engine]
    sp = run["res"].audit.solver_params
    assert sp.get("baseline_reused") is True  # default snapshot served as the as-planned reference
    expected = {rid: rid.rsplit("-REM", 1)[0] for rid in run["spec"].rem_order_ids}
    assert sp.get("replan_rem_map", {}) == expected
    assert run["res"].locks_dropped is False and run["res"].replan_warnings == []
    assert run["res"].timezone == "UTC"
