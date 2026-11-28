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
    SOLVER_NUM_WORKERS                        = 4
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
DEFAULT_NUM_WORKERS = 4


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


def get_solver_tier_summary() -> dict[str, Any]:
    """Snapshot of every active tier + shared parameters (for health/diagnostics)."""
    return {
        "time_limits_s": {tier: get_tier_time_limit(tier) for tier in TIER_ENV_DEFAULTS},
        "relative_gap_limit": get_relative_gap_limit(),
        "num_search_workers": get_num_workers(),
    }


def configure_cp_solver(solver: Any, time_limit_s: float, random_seed: Optional[int] = None) -> dict[str, Any]:
    """Apply identical `max_time_in_seconds`, `relative_gap_limit`, `num_search_workers` to a CpSolver."""
    tl = clamp_time_limit(time_limit_s)
    gap = get_relative_gap_limit()
    workers = get_num_workers()
    solver.parameters.max_time_in_seconds = tl
    solver.parameters.relative_gap_limit = gap
    solver.parameters.num_search_workers = workers
    if random_seed is not None:
        solver.parameters.random_seed = int(random_seed)
    solver.parameters.log_search_progress = False
    return {
        "max_time_in_seconds": tl,
        "relative_gap_limit": gap,
        "num_search_workers": workers,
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
    }
