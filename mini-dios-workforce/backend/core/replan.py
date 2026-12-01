"""Mid-horizon "re-plan from now" freeze logic (shared by both solver engines).

When a breakdown starts mid-horizon (`start_hr > 0`), work that has already happened in the
as-planned schedule must not move. This module turns a reference plan (the same plant and settings
solved WITHOUT the breakdowns) into:

  * a transformed dataset in which production that is cut by a breakdown is split into a finished
    part and a "-REM" remainder order, and
  * one `FixedAssignment` map that BOTH engines pin identically.

Rules (T = earliest breakdown start in minutes, evaluated on the reference jobs):
  A. job ended at or before T                          -> locked as-is
  B. job running / in setup at T and not cut by a
     breakdown on its own press                         -> locked as-is
  C. production running when a breakdown on its own
     press starts                                       -> split at that start: finished part is
     locked, remainder becomes "<id>-REM" (free)
  C'. changeover began but production had not started
     when the breakdown starts                          -> released (treated as D)
  D. changeover starts at or after T                    -> free, busy start floored at T

With no breakdown, or a breakdown at hour 0, nothing here runs and the model is byte-identical.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Optional

from .ontology import (
    AppliedScenario,
    ReplanWarning,
    PlantDataset,
    ProductionOrder,
    SchedulePlan,
    SolverConfig,
    order_duration_mins,
)


@dataclass(frozen=True)
class FixedAssignment:
    order_id: str
    machine_id: str
    setup_start_min: int
    start_min: int


@dataclass
class FreezeSpec:
    now_min: int
    fixed: dict[str, FixedAssignment]
    rem_order_ids: list[str] = field(default_factory=list)
    locked_count: int = 0
    warning: str = ""


@dataclass
class ReplanReference:
    """As-planned reference (breakdowns removed) handed to either engine; `ref_plan` None = no lock."""

    now_min: int
    ref_plan: Optional[SchedulePlan] = None
    warning: str = ""
    baseline_reused: bool = False


def compute_replan_now_min(config: SolverConfig) -> int:
    """Earliest breakdown start in minutes; 0 when there is no breakdown or it starts at hour 0."""
    bds = config.scenarios.machine_breakdowns
    if not bds:
        return 0
    earliest = min(int(round(bd.start_hr * 60)) for bd in bds)
    return earliest if earliest > 0 else 0


def _breakdown_windows(config: SolverConfig) -> dict[str, list[tuple[int, int]]]:
    out: dict[str, list[tuple[int, int]]] = {}
    for bd in config.scenarios.machine_breakdowns:
        s = int(round(bd.start_hr * 60))
        e = int(round((bd.start_hr + bd.duration_hrs) * 60))
        if e > s:
            out.setdefault(bd.machine_id, []).append((s, e))
    return out


def build_freeze(
    eff_ds: PlantDataset,
    config: SolverConfig,
    ref_plan: SchedulePlan,
    now_min: int,
) -> tuple[PlantDataset, FreezeSpec]:
    """Return (dataset with finished/REM split applied, `FreezeSpec`) for rules A, B, C, C', D."""
    t_now = int(now_min)
    molds_by_id = {m.mold_id: m for m in eff_ds.molds}
    ref_jobs = {j.order_id: j for j in ref_plan.jobs if j.scheduled}
    windows = _breakdown_windows(config)

    taken_ids = {o.order_id for o in eff_ds.orders}
    fixed: dict[str, FixedAssignment] = {}
    rem_ids: list[str] = []
    new_orders: list[ProductionOrder] = []
    rem_orders: list[ProductionOrder] = []

    for o in eff_ds.orders:
        rj = ref_jobs.get(o.order_id)
        if rj is None or rj.setup_start_min >= t_now:
            new_orders.append(o.model_copy(deep=True))  # rule D / never scheduled
            continue

        def lock(order: ProductionOrder) -> None:
            fixed[order.order_id] = FixedAssignment(
                order_id=order.order_id,
                machine_id=rj.machine_id,
                setup_start_min=int(rj.setup_start_min),
                start_min=int(rj.start_min),
            )
            new_orders.append(order)

        if rj.end_min <= t_now:  # rule A
            lock(o.model_copy(deep=True))
            continue

        # setup_start < T < end: running or in changeover at T
        cut: Optional[int] = None
        for bs, be in windows.get(rj.machine_id, []):
            if bs < rj.end_min and be > rj.setup_start_min:
                cut = bs if cut is None else min(cut, bs)
        if cut is None:  # rule B
            lock(o.model_copy(deep=True))
            continue
        if rj.start_min >= cut:  # rule C': changeover begun, production not started
            new_orders.append(o.model_copy(deep=True))
            continue

        # rule C: production running when the breakdown starts -> split at `cut`
        mold = molds_by_id[o.mold_id]
        elapsed = cut - int(rj.start_min)
        shots = int((elapsed * 60) // mold.cycle_time_sec)
        done_qty = shots * mold.cavities
        if done_qty < 1 or done_qty >= o.quantity_pcs:
            new_orders.append(o.model_copy(deep=True))
            continue
        done = o.model_copy(deep=True, update={"quantity_pcs": int(done_qty)})
        if order_duration_mins(done, mold) > elapsed:
            new_orders.append(o.model_copy(deep=True))
            continue
        rem_id = f"{o.order_id}-REM"
        n = 2
        while rem_id in taken_ids:
            rem_id = f"{o.order_id}-REM{n}"
            n += 1
        taken_ids.add(rem_id)
        rem = o.model_copy(
            deep=True,
            update={"order_id": rem_id, "quantity_pcs": int(o.quantity_pcs - done_qty)},
        )
        lock(done)
        rem_orders.append(rem)
        rem_ids.append(rem_id)

    ds = eff_ds.model_copy(deep=True)
    ds.orders = new_orders + rem_orders
    spec = FreezeSpec(
        now_min=t_now,
        fixed=fixed,
        rem_order_ids=rem_ids,
        locked_count=len(fixed),
    )
    return ds, spec


def freeze_clause(spec: FreezeSpec) -> str:
    """Audit sentence for the breakdown scenario; empty when nothing was locked."""
    if spec.locked_count <= 0:
        return ""
    h = f"H{spec.now_min / 60.0:.0f}"
    return f"{spec.locked_count} jobs before {h} locked (already run); plan revised from {h}."


def annotate_applied_scenarios(
    applied: list[AppliedScenario],
    now_min: int,
    spec: Optional[FreezeSpec],
    warning: str = "",
) -> None:
    """Append the freeze clause / warnings to the earliest breakdown `AppliedScenario` in place."""
    parts: list[str] = []
    if spec is not None:
        clause = freeze_clause(spec)
        if clause:
            parts.append(clause)
    if warning:
        parts.append(warning)
    if not parts:
        return
    marker = f"from H{now_min / 60.0:.0f} "
    target = next(
        (a for a in applied if a.type == "machine_breakdown" and marker in a.description),
        None,
    ) or next((a for a in applied if a.type == "machine_breakdown"), None)
    if target is not None:
        target.description = f"{target.description} {' '.join(parts)}"


_REM_RE = re.compile(r"^(?P<parent>.+)-REM\d*$")


def parent_of_rem(order_id: str) -> Optional[str]:
    """Parent id for a `<id>-REM[n]` remainder id; None for a normal id."""
    m = _REM_RE.match(order_id or "")
    return m.group("parent") if m else None


def rem_map(spec: Optional[FreezeSpec]) -> dict[str, str]:
    """`{ "<id>-REM": "<id>" }` for every remainder created by the freeze split."""
    if spec is None:
        return {}
    out: dict[str, str] = {}
    for rid in spec.rem_order_ids:
        parent = parent_of_rem(rid)
        if parent:
            out[rid] = parent
    return out


def build_replan_warning(
    code: str,
    now_min: int,
    message_en: str,
    message_ar: str,
) -> ReplanWarning:
    """Structured warning from caller-supplied texts (`{n}` is replaced by the re-plan hour)."""
    n = f"{now_min / 60.0:.0f}"
    return ReplanWarning(
        code=code,  # type: ignore[arg-type]
        severity="warning",
        message_en=message_en.replace("{n}", n),
        message_ar=message_ar.replace("{n}", n),
        replan_from_hr=round(now_min / 60.0, 2),
    )
