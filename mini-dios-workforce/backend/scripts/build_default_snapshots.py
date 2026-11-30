"""Regenerate the proven-OPTIMAL default-factory snapshots served on first load.

Run from `mini-dios-workforce/backend` after any change to the solver, seed data, or OR-Tools:

    python scripts/build_default_snapshots.py

Each engine (`legacy_cpsat_v1`, `uem_di_v1`) x currency (`SAR`, `EGP`) is solved with a generous
deterministic budget until CP-SAT proves OPTIMAL; the script fails rather than store anything less.
"""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_ROOT))

GENERATOR_ENV = {
    "SOLVER_NUM_WORKERS": "2",
    "SOLVER_RELATIVE_GAP_LIMIT": "0.0",
    "SOLVER_DETERMINISTIC_RATIO": "1.0",
    "SOLVER_MAX_CONCURRENT": "1",
}
GENERATOR_TIME_LIMIT_S = 120.0
ENGINES = (("legacy_cpsat_v1", "false"), ("uem_di_v1", "true"))
CURRENCIES = ("SAR", "EGP")


def main() -> int:
    os.environ.update(GENERATOR_ENV)
    from core.default_snapshot import write_snapshot
    from core.seed import default_config, demo_dataset
    from core.solver import solve_plant_schedule

    for engine, flag in ENGINES:
        os.environ["USE_UEM_ENGINE"] = flag
        for currency in CURRENCIES:
            ds = demo_dataset()
            cfg = default_config().model_copy(update={"currency": currency})
            solve_cfg = cfg.model_copy(deep=True)
            solve_cfg.max_solve_seconds = GENERATOR_TIME_LIMIT_S
            solve_cfg.physics.max_solve_seconds = 30.0
            t0 = time.perf_counter()
            res = solve_plant_schedule(ds, solve_cfg)
            dt = time.perf_counter() - t0
            if res.active_engine != engine or res.status != "OPTIMAL":
                print(f"FAILED {engine} {currency}: status={res.status} engine={res.active_engine}")
                return 1
            path = write_snapshot(
                res,
                ds,
                cfg,
                generator={**GENERATOR_ENV, "time_limit_s": GENERATOR_TIME_LIMIT_S},
            )
            print(
                f"{engine:16s} {currency}  {res.status}  weekly_savings={res.financials.total_weekly_savings:,.2f} "
                f"{res.currency}  schedule_sha={res.audit.schedule_sha256[:12]}  {dt:.1f}s -> {path.name}"
            )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
