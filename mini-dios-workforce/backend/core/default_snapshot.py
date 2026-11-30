"""Verified default-factory result snapshots (instant, hardware-independent first load).

The demo plant (`seed.demo_dataset()` + `seed.default_config()`) is what every prospect sees first.
On Render Free (0.1 CPU) a live Deep solve cannot finish the work a laptop does in the same wall-clock
budget, so the two would show different savings. Instead, `scripts/build_default_snapshots.py`
solves the default factory once per engine and currency until CP-SAT *proves* OPTIMAL, and stores
the full `SolveResult` here. `/api/optimize` serves that proven result for byte-identical default
inputs, so the first screen is instant and identical on every machine.

Safety rules (a snapshot is never served when any of these fail):
  * request inputs (dataset + config, ignoring only the wall-clock budget fields) hash to the
    snapshot key, for the same engine;
  * the running OR-Tools version equals the version that produced the snapshot;
  * the snapshot was proven OPTIMAL;
  * `DEFAULT_FACTORY_SNAPSHOT` is not disabled.
`tests/test_p0_demo_hardening.py` re-solves the default factory and asserts it still matches.
"""
from __future__ import annotations

import gzip
import hashlib
import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import ortools

from .ontology import PlantDataset, SolveResult, SolverConfig

SNAPSHOT_DIR = Path(__file__).resolve().parent / "snapshots"
SNAPSHOT_FORMAT_VERSION = 1
# Wall-clock budget fields only change *how long* CP-SAT may run, never the proven optimum.
_BUDGET_FIELDS = ("max_solve_seconds",)

_cache_lock = threading.Lock()
_cache: dict[str, Optional[dict[str, Any]]] = {}


def is_snapshot_enabled() -> bool:
    return os.environ.get("DEFAULT_FACTORY_SNAPSHOT", "true").strip().lower() not in ("false", "0", "no", "off")


def snapshot_inputs_key(dataset: PlantDataset, config: SolverConfig, engine: str) -> str:
    """Canonical SHA-256 of (engine, dataset, config minus wall-clock budget fields)."""
    cfg = config.model_dump(mode="json")
    for field in _BUDGET_FIELDS:
        cfg.pop(field, None)
    phys = cfg.get("physics")
    if isinstance(phys, dict):
        for field in _BUDGET_FIELDS:
            phys.pop(field, None)
    canonical = json.dumps(
        {"engine": engine, "dataset": dataset.model_dump(mode="json"), "config": cfg},
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def snapshot_path(engine: str, currency: str) -> Path:
    return SNAPSHOT_DIR / f"default_factory_{engine}_{currency}.json.gz"


def write_snapshot(result: SolveResult, dataset: PlantDataset, config: SolverConfig, generator: dict[str, Any]) -> Path:
    """Persist a proven-OPTIMAL default-factory result (used only by the build script)."""
    if result.status != "OPTIMAL":
        raise ValueError(f"Refusing to snapshot a non-proven result (status={result.status}).")
    engine = result.active_engine
    payload = {
        "format_version": SNAPSHOT_FORMAT_VERSION,
        "engine": engine,
        "currency": config.currency,
        "inputs_key": snapshot_inputs_key(dataset, config, engine),
        "ortools_version": getattr(ortools, "__version__", "unknown"),
        "generator": generator,
        "result": result.model_dump(mode="json"),
    }
    SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
    path = snapshot_path(engine, config.currency)
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    # mtime=0 keeps the .gz bytes reproducible for identical results.
    with open(path, "wb") as fh, gzip.GzipFile(fileobj=fh, mode="wb", mtime=0) as gz:
        gz.write(raw)
    with _cache_lock:
        _cache.pop(str(path), None)
    return path


def load_snapshot(engine: str, currency: str) -> Optional[dict[str, Any]]:
    path = snapshot_path(engine, currency)
    key = str(path)
    with _cache_lock:
        if key in _cache:
            return _cache[key]
    data: Optional[dict[str, Any]] = None
    try:
        if path.exists():
            with gzip.open(path, "rb") as fh:
                data = json.loads(fh.read().decode("utf-8"))
    except Exception as exc:  # corrupt file -> just solve live
        print(f"[DefaultSnapshot] Ignoring unreadable snapshot {path.name}: {exc!r}", flush=True)
        data = None
    with _cache_lock:
        _cache[key] = data
    return data


def clear_snapshot_cache() -> None:
    with _cache_lock:
        _cache.clear()


def serve_default_snapshot(dataset: PlantDataset, config: SolverConfig, engine: str) -> Optional[SolveResult]:
    """Return a fresh copy of the proven default-factory result, or None to solve live."""
    if not is_snapshot_enabled():
        return None
    snap = load_snapshot(engine, config.currency)
    if not snap or snap.get("format_version") != SNAPSHOT_FORMAT_VERSION:
        return None
    if snap.get("engine") != engine:
        return None
    if snap.get("ortools_version") != getattr(ortools, "__version__", "unknown"):
        return None
    if snap.get("inputs_key") != snapshot_inputs_key(dataset, config, engine):
        return None
    try:
        res = SolveResult.model_validate(snap["result"])
    except Exception:
        return None
    if res.status != "OPTIMAL":
        return None
    res.run_id = f"PL-{uuid.uuid4().hex[:8].upper()}"
    res.created_at = datetime.now(timezone.utc).isoformat()
    res.audit.solver_params["result_source"] = "default_factory_snapshot"
    res.audit.solver_params["snapshot_inputs_key"] = snap["inputs_key"]
    return res
