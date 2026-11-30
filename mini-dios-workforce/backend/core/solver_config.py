"""Shared, environment-driven CP-SAT solver configuration (domain-agnostic).

Every CP-SAT engine (`legacy_cpsat_v1` and `uem_di_v1`) calls `configure_cp_solver` and
`build_solve_metadata` from this module so time budgets, gap limits, and worker counts stay in
exact parity across engines.

Environment variables (all optional, safe defaults):
    SOLVER_TIME_LIMIT_SECONDS                 = 25.0  (deep_optimal tier)
    SOLVER_FAST_TIME_LIMIT_SECONDS            = 5.0   (fast demo tier)
    SOLVER_CTP_TIME_LIMIT_SECONDS             = 15.0  (rush-order quote tier)
    SOLVER_BACKTEST_TIME_LIMIT_SECONDS        = 8.0   (historical replay tier)
    SOLVER_LABOR_FEEDBACK_TIME_LIMIT_SECONDS  = 4.0   (two-way feedback re-solve tier)
    SOLVER_RELATIVE_GAP_LIMIT                 = 0.0   (0.0 = prove optimality)
    SOLVER_NUM_WORKERS                        = 2
    SOLVER_DETERMINISTIC_RATIO                = 0.4   (deterministic work units per wall second; 0 = off)

Hardware-independent results: CP-SAT stops on a *deterministic* work budget
(`max_deterministic_time = time_limit_s * SOLVER_DETERMINISTIC_RATIO`) with `interleave_search`, so
the same inputs and the same `SOLVER_NUM_WORKERS` give the same schedule on a 4-core laptop and on a
0.1-CPU Render instance. The wall-clock limit stays as a safety cap; when it binds first (slow
hardware), `build_solve_metadata` reports `reproducible=False`.
"""
from __future__ import annotations

import math
import os
from typing import Any, Literal, Optional

SolveMode = Literal["deep_optimal", "fast"]
SolverTier = Literal["deep_optimal", "fast", "ctp", "backtest", "labor_feedback"]

DEFAULT_SOLVE_MODE: SolveMode = "deep_optimal"

TIER_ENV_DEFAULTS: dict[str, tuple[str, float]] = {
    "deep_optimal": ("SOLVER_TIME_LIMIT_SECONDS", 25.0),
    "fast": ("SOLVER_FAST_TIME_LIMIT_SECONDS", 5.0),
    "ctp": ("SOLVER_CTP_TIME_LIMIT_SECONDS", 15.0),
    "backtest": ("SOLVER_BACKTEST_TIME_LIMIT_SECONDS", 8.0),
    "labor_feedback": ("SOLVER_LABOR_FEEDBACK_TIME_LIMIT_SECONDS", 4.0),
}

MIN_TIME_LIMIT_S = 0.5
MAX_TIME_LIMIT_S = 120.0
DEFAULT_RELATIVE_GAP_LIMIT = 0.0
DEFAULT_NUM_WORKERS = 2
DEFAULT_DETERMINISTIC_RATIO = 0.4


def _env_float(name: str, default: float, lo: float, hi: float) -> float:
    raw = os.environ.get(name, "").strip()
    try:
        val = float(raw) if raw else float(default)
    except ValueError:
        val = float(default)
    if math.isnan(val) or math.isinf(val):
        val = float(default)
    return min(hi, max(lo, val))


def _env_int(name: str, default: int, lo: int, hi: int) -> int:
    raw = os.environ.get(name, "").strip()
    try:
        val = int(float(raw)) if raw else int(default)
    except ValueError:
        val = int(default)
    return min(hi, max(lo, val))


def clamp_time_limit(seconds: float) -> float:
    try:
        val = float(seconds)
    except (TypeError, ValueError):
        val = TIER_ENV_DEFAULTS["fast"][1]
    if math.isnan(val) or math.isinf(val):
        val = TIER_ENV_DEFAULTS["fast"][1]
    return min(MAX_TIME_LIMIT_S, max(MIN_TIME_LIMIT_S, val))


def get_tier_time_limit(tier: str) -> float:
    """Return the env-driven time limit (seconds) for a named solve tier."""
    env_name, default = TIER_ENV_DEFAULTS.get(tier, TIER_ENV_DEFAULTS[DEFAULT_SOLVE_MODE])
    return _env_float(env_name, default, MIN_TIME_LIMIT_S, MAX_TIME_LIMIT_S)


def resolve_solve_mode(mode: Optional[str]) -> SolveMode:
    return "fast" if str(mode or "").strip().lower() == "fast" else "deep_optimal"


def get_solve_mode_time_limit(mode: Optional[str]) -> float:
    return get_tier_time_limit(resolve_solve_mode(mode))


def get_relative_gap_limit() -> float:
    return _env_float("SOLVER_RELATIVE_GAP_LIMIT", DEFAULT_RELATIVE_GAP_LIMIT, 0.0, 1.0)


def get_num_workers() -> int:
    return _env_int("SOLVER_NUM_WORKERS", DEFAULT_NUM_WORKERS, 1, 64)


def get_deterministic_ratio() -> float:
    """Deterministic CP-SAT work units granted per wall-clock second of a tier (0 disables)."""
    return _env_float("SOLVER_DETERMINISTIC_RATIO", DEFAULT_DETERMINISTIC_RATIO, 0.0, 10.0)


def get_deterministic_time_limit(time_limit_s: float) -> Optional[float]:
    """Deterministic work budget for a wall-clock tier, or None when deterministic mode is off."""
    ratio = get_deterministic_ratio()
    if ratio <= 0:
        return None
    return round(clamp_time_limit(time_limit_s) * ratio, 4)


def get_solver_tier_summary() -> dict[str, Any]:
    """Snapshot of every active tier + shared parameters (for health/diagnostics)."""
    return {
        "time_limits_s": {tier: get_tier_time_limit(tier) for tier in TIER_ENV_DEFAULTS},
        "relative_gap_limit": get_relative_gap_limit(),
        "num_search_workers": get_num_workers(),
        "deterministic_ratio": get_deterministic_ratio(),
    }


def configure_cp_solver(solver: Any, time_limit_s: float, random_seed: Optional[int] = None) -> dict[str, Any]:
    """Apply identical `max_time_in_seconds`, `relative_gap_limit`, `num_search_workers` (and the
    deterministic work budget) to a CpSolver."""
    tl = clamp_time_limit(time_limit_s)
    gap = get_relative_gap_limit()
    workers = get_num_workers()
    det_limit = get_deterministic_time_limit(tl)
    solver.parameters.max_time_in_seconds = tl
    solver.parameters.relative_gap_limit = gap
    solver.parameters.num_search_workers = workers
    if det_limit is not None:
        # Deterministic, hardware-independent search: same inputs -> same schedule on any CPU.
        solver.parameters.max_deterministic_time = det_limit
        solver.parameters.interleave_search = True
    if random_seed is not None:
        solver.parameters.random_seed = int(random_seed)
    solver.parameters.log_search_progress = False
    return {
        "max_time_in_seconds": tl,
        "relative_gap_limit": gap,
        "num_search_workers": workers,
        "max_deterministic_time": det_limit,
    }


def compute_optimality_gap_pct(objective: float, best_bound: float) -> float:
    return round(abs(float(objective) - float(best_bound)) / max(abs(float(objective)), 1.0) * 100.0, 4)


def build_solve_metadata(
    solver: Any,
    status_str: str,
    has_solution: bool,
    solve_ms: int,
    time_limit_s: float,
) -> dict[str, Any]:
    """Uniform solve telemetry: status, wall time, applied time limit, and BestObjectiveBound gap %."""
    gap_pct: Optional[float] = None
    if has_solution:
        gap_pct = compute_optimality_gap_pct(solver.ObjectiveValue(), solver.BestObjectiveBound())
    return {
        "solver_status": status_str,
        "solve_time_ms": int(solve_ms),
        "time_limit_s": clamp_time_limit(time_limit_s),
        "optimality_gap_pct": gap_pct,
        **describe_reproducibility(solver, status_str),
    }


def describe_reproducibility(solver: Any, status_str: str) -> dict[str, Any]:
    """Report whether a solve stopped on a hardware-independent criterion.

    A result is reproducible on any CPU when CP-SAT proved its status (OPTIMAL / INFEASIBLE) or
    exhausted its deterministic work budget. If the wall-clock cap stopped it first (slow or busy
    hardware), a faster machine could return a different schedule, so it is NOT reproducible.

    CP-SAT's reported deterministic time can exceed `max_deterministic_time` even when the wall-clock
    cap is what ended the search (multi-worker accounting overshoots), so the wall-clock check wins:
    a solve whose wall time reached the cap is never marked reproducible unless its status is proven.
    """
    try:
        det_used = float(solver.ResponseProto().deterministic_time)
    except Exception:
        det_used = 0.0
    try:
        wall_used = float(solver.WallTime())
    except Exception:
        wall_used = 0.0
    det_limit = float(getattr(solver.parameters, "max_deterministic_time", 0.0) or 0.0)
    wall_limit = float(getattr(solver.parameters, "max_time_in_seconds", 0.0) or 0.0)
    det_enabled = 0.0 < det_limit < 1e9
    proved = status_str in ("OPTIMAL", "INFEASIBLE")
    wall_clock_hit = 0.0 < wall_limit < 1e9 and wall_used >= wall_limit * 0.98
    budget_reached = det_enabled and det_used >= det_limit * 0.98 and not wall_clock_hit
    if proved:
        stopped_by = "proof"
    elif wall_clock_hit:
        stopped_by = "wall_clock"
    elif budget_reached:
        stopped_by = "deterministic_budget"
    else:
        stopped_by = "other"
    return {
        "deterministic_time_used": round(det_used, 4),
        "wall_time_used_s": round(wall_used, 3),
        "stopped_by": stopped_by,
        "reproducible": bool(proved or budget_reached),
    }
