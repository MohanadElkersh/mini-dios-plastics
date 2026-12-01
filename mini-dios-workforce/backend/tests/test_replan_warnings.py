"""Structured re-plan warnings, REM profitability, baseline reuse, old-JSON compatibility."""
from __future__ import annotations

import pytest

import core.solver as solver
from adapters.plastics import plastics_replan_warnings
from core.default_snapshot import serve_default_snapshot
from core.financials import compute_financial_report
from core.ontology import MachineBreakdown, SolveResult
from core.replan import (
    FreezeSpec,
    ReplanReference,
    build_replan_warning,
    parent_of_rem,
    rem_map,
)
from core.seed import default_config, demo_dataset
from core.solver import clear_all_sandbox_engine_overrides, set_sandbox_engine_override, solve_plant_schedule

ENGINES = ("legacy_cpsat_v1", "uem_di_v1")
T_MIN = 48 * 60


def _cfg(breakdown: bool):
    cfg = default_config().model_copy(deep=True)
    cfg.max_solve_seconds = 4.0
    if breakdown:
        cfg.scenarios.machine_breakdowns = [MachineBreakdown(machine_id="P-500T", start_hr=48.0, duration_hrs=18.0)]
    return cfg


def test_build_replan_warning_is_agnostic_and_substitutes_hour():
    w = build_replan_warning("locks_dropped", 2880, "from H{n} en", "من س{n}")
    assert (w.code, w.severity, w.replan_from_hr) == ("locks_dropped", "warning", 48.0)
    assert w.message_en == "from H48 en" and w.message_ar == "من س48"


def test_rem_map_and_parent():
    assert parent_of_rem("ORD-05-REM") == "ORD-05" and parent_of_rem("ORD-05-REM2") == "ORD-05"
    assert parent_of_rem("ORD-05") is None
    spec = FreezeSpec(now_min=60, fixed={}, rem_order_ids=["A-REM", "B-REM2"])
    assert rem_map(spec) == {"A-REM": "A", "B-REM2": "B"}
    assert rem_map(None) == {}


def test_plastics_warning_codes_and_texts():
    ref_missing = ReplanReference(now_min=T_MIN, ref_plan=None, warning="x")
    ws = plastics_replan_warnings(ref_missing, None, False)
    assert [w.code for w in ws] == ["reference_unavailable"]
    assert "H48" in ws[0].message_en and "48" in ws[0].message_ar and "{n}" not in ws[0].message_ar
    ref_ok = ReplanReference(now_min=T_MIN, ref_plan=object())  # type: ignore[arg-type]
    assert plastics_replan_warnings(ref_ok, None, False) == []
    ws2 = plastics_replan_warnings(ref_ok, None, True)
    assert [w.code for w in ws2] == ["locks_dropped"]
    assert plastics_replan_warnings(None, None, False) == []


def test_default_result_has_safe_defaults_and_old_json_loads():
    res = serve_default_snapshot(demo_dataset(), default_config(), "legacy_cpsat_v1")
    assert res is not None
    assert res.financials.total_weekly_savings == 16527.84
    assert res.replan_warnings == [] and res.locks_dropped is False and res.timezone == "UTC"
    assert res.created_at.endswith("+00:00")
    assert all(not r.is_remainder and r.parent_order_id is None for r in res.financials.order_profitability)
    assert not any(j.order_id.endswith("-REM") for j in res.optimized.jobs)
    raw = res.model_dump(mode="json")
    for k in ("replan_warnings", "locks_dropped", "timezone"):
        raw.pop(k)
    for row in raw["financials"]["order_profitability"]:
        row.pop("parent_order_id"), row.pop("is_remainder")
    old = SolveResult.model_validate(raw)
    assert old.timezone == "UTC" and old.locks_dropped is False and old.replan_warnings == []


@pytest.mark.parametrize("engine", ENGINES)
def test_reference_unavailable_flag_identical_across_engines(monkeypatch, engine):
    monkeypatch.setattr(
        solver,
        "_freeze_prepass",
        lambda *a, **k: ReplanReference(now_min=T_MIN, ref_plan=None, warning="Warning: as-planned reference unavailable"),
    )
    sandbox = f"warn-{engine}"
    set_sandbox_engine_override(sandbox, engine)  # type: ignore[arg-type]
    try:
        res = solve_plant_schedule(demo_dataset(), _cfg(True), sandbox_id=sandbox)
    finally:
        set_sandbox_engine_override(sandbox, None)
    assert [w.code for w in res.replan_warnings] == ["reference_unavailable"]
    assert res.locks_dropped is True and res.timezone == "UTC" and res.created_at.endswith("+00:00")
    assert res.replan_warnings[0].replan_from_hr == 48.0
    assert "replan_rem_map" not in res.audit.solver_params
    assert res.audit.solver_params["baseline_reused"] is False


def test_rem_rows_roll_up_to_parent_and_fallback_without_rem_orders():
    ds = demo_dataset()
    sandbox = "rem-fin"
    set_sandbox_engine_override(sandbox, "legacy_cpsat_v1")
    try:
        res = solve_plant_schedule(ds, _cfg(True), sandbox_id=sandbox)
    finally:
        set_sandbox_engine_override(sandbox, None)
    rem_map_audit = res.audit.solver_params.get("replan_rem_map", {})
    assert rem_map_audit, "mid-shift breakdown on the default plant must split a running order"
    assert res.audit.solver_params["baseline_reused"] is True  # default snapshot served as reference
    orders = {o.order_id: o for o in ds.orders}
    rows = {r.order_id: r for r in res.financials.order_profitability}
    for rem_id, parent in rem_map_audit.items():
        assert rows[rem_id].is_remainder and rows[rem_id].parent_order_id == parent
        assert rows[parent].is_remainder is False and rows[parent].parent_order_id is None
        o = orders[parent]
        expected = o.quantity_pcs * o.unit_selling_price * (1 - o.discount_pct / 100.0)
        assert rows[parent].order_revenue + rows[rem_id].order_revenue == pytest.approx(expected, abs=0.02)
        assert rows[parent].quantity_pcs + rows[rem_id].quantity_pcs == o.quantity_pcs
    # Recompute path that rebuilds the dataset WITHOUT the freeze split must still cover REM jobs.
    fin = compute_financial_report(ds, _cfg(True), res.baseline, res.optimized, res.workforce)
    rows2 = {r.order_id: r for r in fin.order_profitability}
    for rem_id, parent in rem_map_audit.items():
        assert rows2[rem_id].parent_order_id == parent
        assert rows2[parent].order_revenue + rows2[rem_id].order_revenue == pytest.approx(
            rows[parent].order_revenue + rows[rem_id].order_revenue, abs=0.02
        )
    assert fin.optimized.recognized_revenue == pytest.approx(res.financials.optimized.recognized_revenue, abs=0.05)
    # KPI: each parent counted once; lateness charged only on the final part.
    k = res.optimized.kpis
    assert k.total_orders == len(ds.orders)
    non_final = {p for p in rem_map_audit.values()}
    for pid in non_final:
        assert next(j for j in res.optimized.jobs if j.order_id == pid).tardiness_hrs == 0.0


def test_custom_plant_breakdown_replan_reuses_cached_baseline(monkeypatch):
    clear_all_sandbox_engine_overrides()
    ds = demo_dataset()
    ds.name = "Custom Plant (baseline cache test)"
    sandbox = "cache-test"
    set_sandbox_engine_override(sandbox, "legacy_cpsat_v1")
    try:
        first = solve_plant_schedule(ds, _cfg(False), sandbox_id=sandbox)
        assert first.status in ("OPTIMAL", "FEASIBLE")
        calls: list[int] = []
        real = solver._solve_plant_schedule_unguarded

        def counting(*a, **k):
            calls.append(1)
            return real(*a, **k)

        monkeypatch.setattr(solver, "_solve_plant_schedule_unguarded", counting)
        res = solve_plant_schedule(ds, _cfg(True), sandbox_id=sandbox)
    finally:
        set_sandbox_engine_override(sandbox, None)
        clear_all_sandbox_engine_overrides()
    assert len(calls) == 1, "reference must come from the cache, not a second solve"
    assert res.audit.solver_params["baseline_reused"] is True
    assert res.audit.solver_params["replan_from_min"] == T_MIN
    assert res.locks_dropped is False


def _split_ds_and_assignments(rem_scheduled: bool):
    from core.kpi import build_schedule_plan

    ds = demo_dataset()
    o = next(x for x in ds.orders if x.order_id == "ORD-01")
    done = o.model_copy(deep=True, update={"quantity_pcs": o.quantity_pcs // 3, "due_hr": 160.0})
    rem = o.model_copy(deep=True, update={"order_id": "ORD-01-REM", "quantity_pcs": o.quantity_pcs - done.quantity_pcs, "due_hr": 160.0})
    ds.orders = [done, rem]
    snap = serve_default_snapshot(demo_dataset(), default_config(), "legacy_cpsat_v1")
    press = next(j.machine_id for j in snap.optimized.jobs if j.order_id == "ORD-01")
    items = [{"order_id": "ORD-01", "scheduled": True, "machine_id": press, "start_min": 0}]
    if rem_scheduled:
        items.append({"order_id": "ORD-01-REM", "scheduled": True, "machine_id": press, "start_min": 3000})
    else:
        items.append({"order_id": "ORD-01-REM", "scheduled": False, "unscheduled_reason": "test"})
    return build_schedule_plan(ds, default_config(), items, {}), snap


def test_unscheduled_rem_part_never_counts_as_on_time():
    plan, _ = _split_ds_and_assignments(rem_scheduled=False)
    assert plan.kpis.total_orders == 1
    assert plan.kpis.on_time_orders == 0 and plan.kpis.otif_pct == 0.0
    ok, _ = _split_ds_and_assignments(rem_scheduled=True)
    assert ok.kpis.total_orders == 1 and ok.kpis.otif_pct == 100.0


def test_advisor_surfaces_unscheduled_rem_for_parent(default_result_fixture=None):
    from adapters.plastics_advisor import answer_advisor

    plan, snap = _split_ds_and_assignments(rem_scheduled=False)
    res = snap.model_copy(deep=True, update={"optimized": plan})
    out = answer_advisor(res, None, None, "", "late_risk", "en")
    assert "ORD-01-REM (remainder of ORD-01) could not be scheduled" in out["answer_text"]
    assert "ORD-01" in out["entities"]["orders"]
    assert "1 at risk" in out["answer_text"]
    ar = answer_advisor(res, None, None, "", "late_risk", "ar")
    assert "باقي الأمر ORD-01" in ar["answer_text"]
