"""Deterministic financial engine unit tests for Mini-DIOS Plastics."""
from __future__ import annotations

import pytest

from core.seed import default_config, demo_dataset
from core.financials import compute_financial_report
from core.solver import solve_plant_schedule


def test_unit_selling_price_delta_flows_to_revenue_and_net_profit():
    # Price the SAME solved plan twice: a separate time-capped re-solve may stop on the wall clock
    # (reproducible=False) and return a different schedule, which would test search luck, not P&L.
    ds_base = demo_dataset()
    cfg = default_config()
    res_base = solve_plant_schedule(ds_base, cfg)
    fin_base = compute_financial_report(ds_base, cfg, res_base.baseline, res_base.optimized, res_base.workforce)
    assert fin_base.optimized.net_operating_profit == pytest.approx(
        res_base.financials.optimized.net_operating_profit, abs=0.01
    )

    # Increase unit_selling_price on ORD-01 (guaranteed scheduled) by +0.01 SAR/pc
    ds_up = demo_dataset()
    target_order = next(o for o in ds_up.orders if o.order_id == "ORD-01")
    assert next(j for j in res_base.optimized.jobs if j.order_id == "ORD-01").scheduled
    delta_price = 0.01
    expected_rev_delta = round(
        target_order.quantity_pcs * delta_price * (1.0 - target_order.discount_pct / 100.0),
        2,
    )
    target_order.unit_selling_price = round(target_order.unit_selling_price + delta_price, 4)

    fin_up = compute_financial_report(ds_up, cfg, res_base.baseline, res_base.optimized, res_base.workforce)

    actual_rev_delta = round(
        fin_up.optimized.recognized_revenue - fin_base.optimized.recognized_revenue,
        2,
    )
    actual_profit_delta = round(
        fin_up.optimized.net_operating_profit - fin_base.optimized.net_operating_profit,
        2,
    )

    assert actual_rev_delta == pytest.approx(expected_rev_delta, abs=0.5)
    assert actual_profit_delta == pytest.approx(expected_rev_delta, abs=0.5)


def test_weekly_fixed_overhead_reduces_net_profit_one_for_one():
    # Fixed overhead never enters the CP-SAT model, so price the SAME solved plan under both configs.
    ds = demo_dataset()
    cfg_base = default_config()
    res_base = solve_plant_schedule(ds, cfg_base)
    fin_base = compute_financial_report(ds, cfg_base, res_base.baseline, res_base.optimized, res_base.workforce)
    assert fin_base.optimized.gross_profit == pytest.approx(res_base.financials.optimized.gross_profit, abs=0.01)

    overhead_bump = 5000.0
    cfg_high = default_config()
    cfg_high.physics.weekly_fixed_overhead += overhead_bump
    fin_high = compute_financial_report(ds, cfg_high, res_base.baseline, res_base.optimized, res_base.workforce)

    # Gross profit and total weekly savings must be unchanged
    assert fin_high.optimized.gross_profit == pytest.approx(fin_base.optimized.gross_profit, abs=0.01)
    assert fin_high.total_weekly_savings == pytest.approx(fin_base.total_weekly_savings, abs=0.01)

    # Net operating profit drops 1-for-1 by overhead_bump
    profit_drop = round(
        fin_base.optimized.net_operating_profit - fin_high.optimized.net_operating_profit,
        2,
    )
    assert profit_drop == pytest.approx(overhead_bump, abs=0.01)


def test_annual_projected_savings_formula():
    ds = demo_dataset()
    cfg = default_config()
    cfg.physics.annual_operating_weeks = 48
    res = solve_plant_schedule(ds, cfg)

    fin = res.financials
    assert fin.annual_operating_weeks == 48
    assert fin.annual_projected_savings == pytest.approx(
        round(fin.total_weekly_savings * 48, 2), abs=0.02
    )
    assert fin.monthly_projected_savings == pytest.approx(
        round(fin.total_weekly_savings * 4.33, 2), abs=0.02
    )


def test_cpsat_net_profit_beats_fifo_baseline():
    ds = demo_dataset()
    cfg = default_config()
    res = solve_plant_schedule(ds, cfg)

    fin = res.financials
    assert fin.optimized.net_operating_profit > fin.baseline.net_operating_profit
    assert fin.total_weekly_savings > 0
    assert 15.0 <= fin.optimized.gross_margin_pct <= 40.0
    assert len(fin.order_profitability) == len(ds.orders)


def test_rem_job_rolls_up_to_parent_order_revenue():
    """A `<id>-REM` job resolves to its parent: done + remainder revenue == parent revenue."""
    ds = demo_dataset()
    cfg = default_config()
    res = solve_plant_schedule(ds, cfg)
    opt = res.optimized.model_copy(deep=True)
    done = next(j for j in opt.jobs if j.scheduled and j.order_id == "ORD-01")
    parent = next(o for o in ds.orders if o.order_id == "ORD-01")
    rem = done.model_copy(deep=True, update={"order_id": "ORD-01-REM"})
    done.quantity_pcs = parent.quantity_pcs // 3
    rem.quantity_pcs = parent.quantity_pcs - done.quantity_pcs
    opt.jobs.append(rem)

    fin = compute_financial_report(ds, cfg, res.baseline, opt, res.workforce)
    rows = {r.order_id: r for r in fin.order_profitability}
    assert rows["ORD-01-REM"].is_remainder and rows["ORD-01-REM"].parent_order_id == "ORD-01"
    assert rows["ORD-01"].parent_order_id is None and rows["ORD-01"].is_remainder is False
    expected = parent.quantity_pcs * parent.unit_selling_price * (1.0 - parent.discount_pct / 100.0)
    assert rows["ORD-01"].order_revenue + rows["ORD-01-REM"].order_revenue == pytest.approx(expected, abs=0.02)
    assert fin.optimized.recognized_revenue == pytest.approx(res.financials.optimized.recognized_revenue, abs=0.02)


def test_default_plan_savings_and_no_rem_rows():
    from core.default_snapshot import serve_default_snapshot

    # The demo plant is served from the shipped deterministic snapshot (a live solve is time-limited).
    res = serve_default_snapshot(demo_dataset(), default_config(), "legacy_cpsat_v1")
    assert res is not None
    assert res.financials.total_weekly_savings == pytest.approx(16527.84, abs=0.01)
    assert all(not r.is_remainder and r.parent_order_id is None for r in res.financials.order_profitability)
