"""Deterministic "Ask IE Engineer" advisor for Mini-DIOS Plastics (Zero LLM Math).

Every number, order id, press id and rule id in an answer is read straight from the solved plan
(`SolveResult`) and the plant dataset. Four intents are supported (late risk, scrap/changeover,
tonnage/bottleneck, CEO summary) in English and Arabic. An optional AI polish may only re-word the
deterministic text and is rejected unless every number and ID survives. Never solves, never takes
the solver slot.
"""
from __future__ import annotations

import concurrent.futures
import os
import re
import unicodedata
from typing import Any, Optional

from core.dispatch import COLOR_AR, _plan_id
from core.ontology import PlantDataset, SolveResult, SolverConfig
from core.replan import parent_of_rem

INTENTS = ("late_risk", "scrap_changeover", "tonnage_bottleneck", "ceo_summary")

AI_POLISH_TIMEOUT_S = 6.0

# Thresholds (industrial-engineer grounding).
CRITICAL_LATE_HRS = 4.0
SLACK_AT_RISK_EXPORT_HRS = 6.0
SLACK_AT_RISK_DOMESTIC_HRS = 4.0
LEAK_SINGLE_PURGE_KG = 30.0
LEAK_SINGLE_MINS = 120
LEAK_CHANGEOVER_SHARE_PCT = 15.0
OVERSIZED_RATIO = 2.5
BUSY_ELEVATED_PCT = 82.0
BUSY_CRITICAL_PCT = 92.0
MAX_LIST = 5

# Transition class -> DMN purge rule id (ids from `build_plastics_dmn_registry`).
_TRANSITION_RULE: dict[str, str] = {
    "incompatible_resin_purge": "R_PURGE_1",
    "mold_swap_incompatible_resin": "R_PURGE_1",
    "dark_to_light_purge": "R_PURGE_2",
    "mold_swap_dark_to_light": "R_PURGE_2",
    "light_to_dark_purge": "R_PURGE_3",
    "mold_swap_light_to_dark": "R_PURGE_3",
    # "polyolefin_resin_purge" / "mold_swap_resin_change": by colour rank, see `_rule_for_transition`.
    "continuous_run": "R_PURGE_5",
}

_KEYWORDS: dict[str, tuple[str, ...]] = {
    "late_risk": (
        "late", "delay", "tardy", "overdue", "at risk", "risk", "due", "penalty", "on time", "otif",
        "متأخر", "تأخير", "تاخير", "مهدد", "غرامه", "موعد", "تسليم", "خطر",
    ),
    "scrap_changeover": (
        "scrap", "purge", "changeover", "change over", "waste", "setup", "set-up", "color", "colour",
        "خرده", "هدر", "تطهير", "تغيير", "تبديل", "الوان", "لون",
    ),
    "tonnage_bottleneck": (
        "tonnage", "clamp", "bottleneck", "constraint", "capacity", "utilization", "utilisation", "load",
        "قوه الغلق", "الغلق", "طن", "اختناق", "سعه", "حمل", "تحميل",
    ),
    "ceo_summary": (
        "summary", "summarize", "summarise", "ceo", "executive", "bullets", "savings", "overview",
        "لخص", "ملخص", "المدير", "التنفيذي", "توفير",
    ),
}
_TIE_ORDER = ("ceo_summary", "late_risk", "scrap_changeover", "tonnage_bottleneck")


# --------------------------------------------------------------------------------------------
# Intent routing
# --------------------------------------------------------------------------------------------
def _normalize(text: str) -> str:
    t = unicodedata.normalize("NFKD", text or "")
    t = "".join(ch for ch in t if not unicodedata.combining(ch))  # strips Arabic tashkeel/shadda
    t = t.replace("ة", "ه").replace("أ", "ا").replace("إ", "ا").replace("آ", "ا").replace("ى", "ي")
    return t.lower()


def route_intent(prompt: str) -> tuple[str, str]:
    """Return `(intent, source)` where source is "keyword" or "default"."""
    norm = _normalize(prompt)
    best_intent, best_hits = "ceo_summary", 0
    for intent in _TIE_ORDER:
        hits = sum(1 for kw in _KEYWORDS[intent] if _normalize(kw) in norm)
        if hits > best_hits:
            best_intent, best_hits = intent, hits
    if best_hits == 0:
        return "ceo_summary", "default"
    return best_intent, "keyword"


# --------------------------------------------------------------------------------------------
# Formatting helpers
# --------------------------------------------------------------------------------------------
def _money(v: float) -> str:
    return f"{float(v):,.2f}"


def _n1(v: float) -> str:
    return f"{float(v):.1f}"


def _g(v: float) -> str:
    return f"{float(v):g}"


def _tr(lang: str, en: str, ar: str) -> str:
    return ar if lang == "ar" else en


def _final_part_ids(jobs: list) -> set[str]:
    """Order ids that are NOT the last part of a split (breakdown) order; empty without remainders."""
    groups: dict[str, list[tuple[int, str]]] = {}
    for j in jobs:
        if j.scheduled:
            groups.setdefault(parent_of_rem(j.order_id) or j.order_id, []).append((j.end_min, j.order_id))
    non_final: set[str] = set()
    unsched_groups = {parent_of_rem(j.order_id) or j.order_id for j in jobs if not j.scheduled}
    for grp, parts in groups.items():
        if grp in unsched_groups and any(parent_of_rem(oid) or len(parts) > 1 for _, oid in parts):
            # a part of this parent is unscheduled: no scheduled part may stand in for "on time"
            non_final.update(oid for _, oid in parts)
            continue
        if len(parts) > 1:
            final = max(parts, key=lambda t: (t[0], t[1]))[1]
            non_final.update(oid for _, oid in parts if oid != final)
    return non_final


def _rule_for_transition(prev: Any, cur: Any) -> Optional[str]:
    """DMN purge rule matching a job's transition (colour direction decides resin-change cases)."""
    ttype = cur.transition_type
    if ttype in ("polyolefin_resin_purge", "mold_swap_resin_change"):
        if prev is None or cur.color_rank == prev.color_rank:
            return "R_PURGE_4"  # same pigment rank across compatible polyolefins
        return "R_PURGE_2" if cur.color_rank < prev.color_rank else "R_PURGE_3"
    return _TRANSITION_RULE.get(ttype)


def _empty_facts() -> dict[str, Any]:
    return {
        "run_id": "", "status": "", "active_engine": "", "reproducible": False, "stopped_by": "",
        "solve_time_ms": 0, "currency": "", "weekly_savings": 0.0,
        "late_orders": [], "top_purge": [], "clamp": [], "bottlenecks": [], "fired_rules": [],
        "replan_from_hr": None, "locks_dropped": False, "plan_id": "", "created_at": "",
    }


def _envelope(
    *, has_plan: bool, intent: str, intent_source: str, language: str, answer_text: str,
    summary_text: str = "", sections: Optional[list] = None, entities: Optional[dict] = None,
    facts: Optional[dict] = None,
) -> dict[str, Any]:
    return {
        "has_plan": has_plan,
        "intent": intent,
        "intent_source": intent_source,
        "mode": "deterministic",
        "language": language,
        "answer_text": answer_text,
        "summary_text": summary_text,
        "sections": sections or [],
        "entities": entities or {"orders": [], "presses": []},
        "facts": facts if facts is not None else _empty_facts(),
        "ai_error": None,
    }


NO_PLAN_EN = "Run a solve first, then ask again so the answer is based on a real plan."
NO_PLAN_AR = "شغّل الجدولة أولاً ثم اسأل مجدداً حتى تكون الإجابة مبنية على خطة فعلية."


def _no_plan_answer(intent: Optional[str], source: str, language: str) -> dict[str, Any]:
    text = f"{NO_PLAN_EN}\n{NO_PLAN_AR}"
    return _envelope(
        has_plan=False, intent=intent or "ceo_summary", intent_source=source, language=language,
        answer_text=text, summary_text=text,
    )


# --------------------------------------------------------------------------------------------
# Fact extraction
# --------------------------------------------------------------------------------------------
def _jobs_by_press(result: SolveResult) -> dict[str, list]:
    out: dict[str, list] = {}
    for j in result.optimized.jobs:
        if j.scheduled:
            out.setdefault(j.machine_id, []).append(j)
    for lst in out.values():
        lst.sort(key=lambda x: (x.start_min, x.order_id))
    return out


def _press_busy_pct(result: SolveResult, config: SolverConfig) -> dict[str, float]:
    horizon = float(config.physics.horizon_hrs)
    out: dict[str, float] = {}
    for ps in result.optimized.press_summaries:
        avail = max(horizon - float(ps.downtime_hrs), 1.0)
        out[ps.machine_id] = round(((ps.run_hrs + ps.changeover_hrs) / avail) * 100.0, 1)
    return out


def _late_rows(result: SolveResult) -> list[Any]:
    non_final = _final_part_ids(result.optimized.jobs)
    rows = [
        j for j in result.optimized.jobs
        if j.scheduled and j.tardiness_hrs > 0.01 and j.order_id not in non_final
    ]
    rows.sort(key=lambda j: (-j.late_penalty_cost, j.order_id))
    return rows


def _at_risk_rows(result: SolveResult) -> list[tuple[Any, float]]:
    non_final = _final_part_ids(result.optimized.jobs)
    out: list[tuple[Any, float]] = []
    for j in result.optimized.jobs:
        if not j.scheduled or j.tardiness_hrs > 0.01 or j.order_id in non_final:
            continue
        slack = j.due_hr - j.end_min / 60.0
        limit = SLACK_AT_RISK_EXPORT_HRS if j.is_export else SLACK_AT_RISK_DOMESTIC_HRS
        if slack < limit:
            out.append((j, slack))
    out.sort(key=lambda t: (t[1], t[0].order_id))
    return out


def _transitions(result: SolveResult) -> list[tuple[Any, Any]]:
    """(previous job, job) pairs on the same press with a real changeover/purge."""
    pairs: list[tuple[Any, Any]] = []
    for lst in _jobs_by_press(result).values():
        for prev, cur in zip(lst, lst[1:]):
            if cur.setup_mins > 0 or cur.purge_scrap_kg > 0:
                pairs.append((prev, cur))
    return pairs


def _clamp_pairs(
    result: SolveResult, dataset: Optional[PlantDataset]
) -> tuple[list[dict[str, Any]], bool]:
    """Unique (press, mold) pairs actually scheduled with the mold's required tonnage."""
    if dataset is None:
        return [], False
    molds = {m.mold_id: m for m in dataset.molds}
    tonnage = {p.machine_id: p.tonnage for p in result.optimized.press_summaries}
    seen: set[tuple[str, str]] = set()
    rows: list[dict[str, Any]] = []
    for j in sorted(result.optimized.jobs, key=lambda x: (x.machine_id, x.mold_id)):
        if not j.scheduled or (j.machine_id, j.mold_id) in seen:
            continue
        seen.add((j.machine_id, j.mold_id))
        m = molds.get(j.mold_id)
        if m is None or m.required_tonnage is None or j.machine_id not in tonnage:
            continue
        rows.append(
            {
                "press_id": j.machine_id,
                "tonnage": int(tonnage[j.machine_id]),
                "mold_id": j.mold_id,
                "required_tonnage": float(m.required_tonnage),
            }
        )
    return rows, True


def _base_facts(result: SolveResult) -> dict[str, Any]:
    sp = result.audit.solver_params or {}
    status = result.status
    reproducible = bool(sp.get("reproducible", status == "OPTIMAL"))
    stopped_by = str(sp.get("stopped_by") or ("proof" if status == "OPTIMAL" else "other"))
    replan_hr: Optional[float] = None
    if result.replan_warnings:
        replan_hr = next((w.replan_from_hr for w in result.replan_warnings if w.replan_from_hr is not None), None)
    if replan_hr is None and sp.get("replan_from_min"):
        try:
            replan_hr = round(float(sp["replan_from_min"]) / 60.0, 2)
        except (TypeError, ValueError):
            replan_hr = None
    facts = _empty_facts()
    facts.update(
        run_id=result.run_id,
        status=status,
        active_engine=result.active_engine,
        reproducible=reproducible,
        stopped_by=stopped_by,
        solve_time_ms=int(result.solve_time_ms),
        currency=result.currency,
        weekly_savings=round(float(result.financials.total_weekly_savings), 2),
        replan_from_hr=replan_hr,
        locks_dropped=bool(result.locks_dropped),
        plan_id=_plan_id(result.optimized.jobs),
        created_at=result.created_at,
    )
    return facts


# --------------------------------------------------------------------------------------------
# Intent builders: each returns (headline, sections, entities, fact updates)
# --------------------------------------------------------------------------------------------
def _fmt_a(j: Any, cur: str, lang: str, critical: bool) -> str:
    end_h, due_h = _n1(j.end_min / 60.0), _n1(j.due_hr)
    late_h, cost = _n1(j.tardiness_hrs), _money(j.late_penalty_cost)
    tag = _tr(lang, " [CRITICAL]", " [حرج]") if critical else ""
    if lang == "ar":
        return (
            f"الأمر {j.order_id} على المكبس {j.machine_id} يخلص س{end_h} والتسليم س{due_h}: "
            f"متأخر {late_h} ساعة، غرامة {cost} {cur}.{tag}"
        )
    return (
        f"{j.order_id} on {j.machine_id} finishes H{end_h}, due H{due_h}: "
        f"{late_h} h late, penalty {cost} {cur}.{tag}"
    )


def _label_color(color: str, lang: str) -> str:
    return COLOR_AR.get(color, color) if lang == "ar" else color


def _fmt_b(prev: Any, cur_job: Any, cur: str, lang: str) -> str:
    frm = f"{prev.order_id} ({_label_color(prev.color, lang)})"
    to = f"{cur_job.order_id} ({_label_color(cur_job.color, lang)})"
    mins, kg, cost = cur_job.setup_mins, _n1(cur_job.purge_scrap_kg), _money(cur_job.purge_cost)
    if lang == "ar":
        return (
            f"أكبر هدر: تغيير القالب/اللون على {cur_job.machine_id} من {frm} إلى {to}، "
            f"{mins} دقيقة و{kg} كجم هالك التنظيف ({cost} {cur})."
        )
    return f"Biggest leak: {cur_job.machine_id} {frm}→{to} changeover, {mins} min, {kg} kg purge ({cost} {cur})."


def _fmt_c(row: dict[str, Any], busy: Optional[float], lang: str) -> str:
    req, rating = _g(row["required_tonnage"]), _g(row["tonnage"])
    margin_v = row["tonnage"] - row["required_tonnage"]
    margin = _g(round(margin_v, 1))
    busy_s = _n1(busy) if busy is not None else "n/a"
    tight = 0 <= margin_v < 0.10 * row["tonnage"]
    if lang == "ar":
        return (
            f"القالب {row['mold_id']} يحتاج قوة غلق {req} طن؛ المكبس {row['press_id']} {rating} طن "
            f"(فرق {margin} طن). المكبس محمّل {busy_s}%."
            + (" ضيق (≥90% من القوة المقننة)." if tight else "")
        )
    return (
        f"Mold {row['mold_id']} needs {req} t; {row['press_id']} gives {rating} t "
        f"(margin {margin} t). {row['press_id']} is {busy_s}% loaded."
        + (" Tight (≥90% of rated)." if tight else "")
    )


def _unsched_bullet(oid: str, lang: str) -> str:
    parent = parent_of_rem(oid)
    if parent:
        return _tr(
            lang,
            f"{oid} (remainder of {parent}) could not be scheduled; {parent} will not be complete.",
            f"تعذّرت جدولة {oid} (باقي الأمر {parent})؛ الأمر {parent} لن يكتمل.",
        )
    return _tr(lang, f"{oid} could not be scheduled.", f"تعذّرت جدولة الأمر {oid}.")


def _unsched_parents(result: SolveResult) -> list[str]:
    """Parents (ids) that have an unscheduled remainder part: never counted as on time."""
    ids = list(result.optimized.unscheduled_order_ids) + [
        j.order_id for j in result.optimized.jobs if not j.scheduled
    ]
    return list(dict.fromkeys(parent_of_rem(i) for i in ids if parent_of_rem(i)))


def _late_risk(result: SolveResult, lang: str, facts: dict[str, Any]):
    cur = result.currency
    late = _late_rows(result)
    at_risk = _at_risk_rows(result)
    unsched = list(result.optimized.unscheduled_order_ids)
    total_pen = sum(j.late_penalty_cost for j in late)
    facts["late_orders"] = [
        {
            "order_id": j.order_id, "press_id": j.machine_id,
            "tardiness_hrs": round(j.tardiness_hrs, 2), "late_penalty": round(j.late_penalty_cost, 2),
        }
        for j in late
    ]
    sections: list[dict[str, Any]] = []
    if late:
        bullets = [
            _fmt_a(j, cur, lang, critical=(j.is_export or j.tardiness_hrs >= CRITICAL_LATE_HRS))
            for j in late[:MAX_LIST]
        ]
        if len(late) > MAX_LIST:
            bullets.append(_tr(lang, f"+{len(late) - MAX_LIST} more late orders.", f"+{len(late) - MAX_LIST} أوامر متأخرة أخرى."))
        sections.append({"title": _tr(lang, "Late orders", "الأوامر المتأخرة"), "bullets": bullets})
    if at_risk:
        bullets = []
        for j, slack in at_risk[:MAX_LIST]:
            ends, dues = _n1(j.end_min / 60.0), _n1(j.due_hr)
            if slack <= 0.05:
                en_tail, ar_tail = "no buffer.", "بدون هامش."
            else:
                en_tail, ar_tail = f"only {_n1(slack)} h of slack.", f"هامش {_n1(slack)} ساعة فقط."
            bullets.append(
                _tr(
                    lang,
                    f"{j.order_id} on {j.machine_id} finishes H{ends}, due H{dues}: {en_tail}",
                    f"الأمر {j.order_id} على المكبس {j.machine_id} يخلص س{ends} والتسليم س{dues}: {ar_tail}",
                )
            )
        sections.append({"title": _tr(lang, "At risk (tight slack)", "مهددة (هامش ضيق)"), "bullets": bullets})
    if unsched:
        sections.append(
            {
                "title": _tr(lang, "Not scheduled", "غير مجدولة"),
                "bullets": [_unsched_bullet(oid, lang) for oid in unsched[:MAX_LIST]],
            }
        )
    if late:
        headline = _tr(
            lang,
            f"{len(late)} late order(s), total penalty {_money(total_pen)} {cur}; {len(at_risk) + len(_unsched_parents(result))} more at risk.",
            f"{len(late)} أوامر متأخرة، إجمالي الغرامة {_money(total_pen)} {cur}؛ و{len(at_risk) + len(_unsched_parents(result))} أخرى مهددة.",
        )
    else:
        headline = _tr(
            lang,
            f"No late orders; {len(at_risk) + len(_unsched_parents(result))} at risk. OTIF {_n1(result.optimized.kpis.otif_pct)}%.",
            f"لا توجد أوامر متأخرة؛ {len(at_risk) + len(_unsched_parents(result))} مهددة. التسليم في الموعد {_n1(result.optimized.kpis.otif_pct)}%.",
        )
    orders = [j.order_id for j in late] + [j.order_id for j, _ in at_risk] + unsched + _unsched_parents(result)
    presses = [j.machine_id for j in late] + [j.machine_id for j, _ in at_risk]
    return headline, sections, orders, presses


def _scrap_changeover(result: SolveResult, lang: str, facts: dict[str, Any]):
    cur = result.currency
    pairs = _transitions(result)
    ranked = sorted(pairs, key=lambda p: (-p[1].purge_scrap_kg, -p[1].setup_mins, p[1].order_id))
    facts["top_purge"] = [
        {
            "order_id": c.order_id, "press_id": c.machine_id, "purge_scrap_kg": round(c.purge_scrap_kg, 1),
            "changeover_hours": round(c.setup_mins / 60.0, 2), "transition_type": c.transition_type,
        }
        for _, c in ranked[:MAX_LIST]
    ]
    hits: dict[str, int] = {}
    for lst in _jobs_by_press(result).values():
        for idx, j in enumerate(lst):
            rid = _rule_for_transition(lst[idx - 1] if idx > 0 else None, j)
            if rid:
                hits[rid] = hits.get(rid, 0) + 1
    facts["fired_rules"] = [{"rule_id": r, "hit_count": n} for r, n in sorted(hits.items())]

    sections: list[dict[str, Any]] = []
    if ranked:
        prev, top = ranked[0]
        bullets = [_fmt_b(prev, top, cur, lang)]
        for p, c in ranked[1:3]:
            bullets.append(
                _tr(
                    lang,
                    f"Next: {c.machine_id} {p.order_id}→{c.order_id}, {c.setup_mins} min, {_n1(c.purge_scrap_kg)} kg purge ({_money(c.purge_cost)} {cur}).",
                    f"التالي: {c.machine_id} من {p.order_id} إلى {c.order_id}، {c.setup_mins} دقيقة و{_n1(c.purge_scrap_kg)} كجم ({_money(c.purge_cost)} {cur}).",
                )
            )
        sections.append({"title": _tr(lang, "Top changeover leaks", "أكبر هدر في التغيير"), "bullets": bullets})
        leaks = [c for _, c in ranked if c.purge_scrap_kg >= LEAK_SINGLE_PURGE_KG or c.setup_mins >= LEAK_SINGLE_MINS]
        if leaks:
            sections.append(
                {
                    "title": _tr(lang, "Flagged transitions", "انتقالات مُنبَّهة"),
                    "bullets": [
                        _tr(
                            lang,
                            f"{c.order_id} on {c.machine_id}: {c.setup_mins} min / {_n1(c.purge_scrap_kg)} kg (limit {LEAK_SINGLE_MINS} min or {_g(LEAK_SINGLE_PURGE_KG)} kg).",
                            f"الأمر {c.order_id} على {c.machine_id}: {c.setup_mins} دقيقة / {_n1(c.purge_scrap_kg)} كجم (الحد {LEAK_SINGLE_MINS} دقيقة أو {_g(LEAK_SINGLE_PURGE_KG)} كجم).",
                        )
                        for c in leaks[:MAX_LIST]
                    ],
                }
            )
    share_bullets = []
    for ps in sorted(result.optimized.press_summaries, key=lambda p: (-p.changeover_hrs, p.machine_id)):
        denom = ps.run_hrs + ps.changeover_hrs
        share = (ps.changeover_hrs / denom * 100.0) if denom > 0 else 0.0
        if share > LEAK_CHANGEOVER_SHARE_PCT:
            share_bullets.append(
                _tr(
                    lang,
                    f"{ps.machine_id}: {_n1(ps.changeover_hrs)} h changeover, {_n1(share)}% of its busy time, {_n1(ps.purge_scrap_kg)} kg purge.",
                    f"{ps.machine_id}: {_n1(ps.changeover_hrs)} ساعة تغيير، {_n1(share)}% من وقت التشغيل، {_n1(ps.purge_scrap_kg)} كجم هدر.",
                )
            )
    if share_bullets:
        sections.append({"title": _tr(lang, "Presses spending over 15% on changeover", "مكابس تقضي أكثر من 15% في التغيير"), "bullets": share_bullets[:MAX_LIST]})
    sc = result.scorecard
    sections.append(
        {
            "title": _tr(lang, "Saved vs naive FIFO plan", "التوفير مقابل الجدولة بالدور (الأول يدخل الأول)"),
            "bullets": [
                _tr(
                    lang,
                    f"{_n1(sc.purge_scrap_kg_saved)} kg purge scrap and {_n1(sc.changeover_hours_saved)} h changeover saved per week.",
                    f"توفير {_n1(sc.purge_scrap_kg_saved)} كجم هالك التنظيف و{_n1(sc.changeover_hours_saved)} ساعة تغيير في الأسبوع.",
                )
            ],
        }
    )
    if hits:
        sections.append(
            {
                "title": _tr(lang, "Purge rules that fired", "قواعد تنظيف السلندر المنفذة"),
                "bullets": [", ".join(f"{r} x{n}" for r, n in sorted(hits.items()))],
            }
        )
    k = result.optimized.kpis
    headline = _tr(
        lang,
        f"Plan purges {_n1(k.purge_scrap_kg)} kg and spends {_n1(k.changeover_hours)} h in changeover ({_money(k.purge_scrap_cost)} {cur} purge cost).",
        f"الخطة تهدر {_n1(k.purge_scrap_kg)} كجم وتقضي {_n1(k.changeover_hours)} ساعة في التغيير (تكلفة هالك التنظيف {_money(k.purge_scrap_cost)} {cur}).",
    )
    orders = [c.order_id for _, c in ranked[:MAX_LIST]]
    presses = [c.machine_id for _, c in ranked[:MAX_LIST]]
    return headline, sections, orders, presses


def _tonnage_bottleneck(result: SolveResult, dataset: Optional[PlantDataset], config: SolverConfig, lang: str, facts: dict[str, Any]):
    busy = _press_busy_pct(result, config)
    facts["bottlenecks"] = [
        {"press_id": pid, "utilization_pct": pct} for pid, pct in sorted(busy.items(), key=lambda t: (-t[1], t[0]))
    ]
    rows, have_data = _clamp_pairs(result, dataset)
    facts["clamp"] = rows
    sections: list[dict[str, Any]] = []
    under = [r for r in rows if r["tonnage"] < r["required_tonnage"]]
    over = [r for r in rows if r["required_tonnage"] > 0 and r["tonnage"] / r["required_tonnage"] > OVERSIZED_RATIO]
    if not have_data:
        sections.append(
            {
                "title": _tr(lang, "Clamp check", "فحص قوة الغلق"),
                "bullets": [_tr(lang, "Mold tonnage data is not available for this plan.", "بيانات قوة غلق القوالب غير متاحة لهذه الخطة.")],
            }
        )
    else:
        tight = sorted(rows, key=lambda r: (r["tonnage"] - r["required_tonnage"], r["press_id"], r["mold_id"]))[:3]
        if tight:
            sections.append(
                {
                    "title": _tr(lang, "Tightest clamp margins", "أضيق هوامش قوة الغلق"),
                    "bullets": [_fmt_c(r, busy.get(r["press_id"]), lang) for r in tight],
                }
            )
        if under:
            sections.append(
                {
                    "title": _tr(lang, "Under-tonnage (hard fail)", "قوة غلق ناقصة (مخالفة)"),
                    "bullets": [
                        _tr(
                            lang,
                            f"{r['mold_id']} needs {_g(r['required_tonnage'])} t but {r['press_id']} only has {r['tonnage']} t.",
                            f"القالب {r['mold_id']} يحتاج {_g(r['required_tonnage'])} طن بينما المكبس {r['press_id']} {r['tonnage']} طن فقط.",
                        )
                        for r in under
                    ],
                }
            )
        if over:
            sections.append(
                {
                    "title": _tr(lang, "Oversized press for the mold", "مكبس أكبر من حاجة القالب"),
                    "bullets": [
                        _tr(
                            lang,
                            f"{r['mold_id']} ({_g(r['required_tonnage'])} t) runs on {r['press_id']} ({r['tonnage']} t): over {_g(OVERSIZED_RATIO)}x the need.",
                            f"القالب {r['mold_id']} ({_g(r['required_tonnage'])} طن) يعمل على {r['press_id']} ({r['tonnage']} طن): أكثر من {_g(OVERSIZED_RATIO)} ضعف الحاجة.",
                        )
                        for r in over[:MAX_LIST]
                    ],
                }
            )
    load_bullets = []
    for pid, pct in sorted(busy.items(), key=lambda t: (-t[1], t[0])):
        if pct >= BUSY_ELEVATED_PCT:
            lvl = _tr(lang, "critical", "حرج") if pct >= BUSY_CRITICAL_PCT else _tr(lang, "elevated", "مرتفع")
            load_bullets.append(_tr(lang, f"{pid} is {_n1(pct)}% loaded ({lvl}).", f"المكبس {pid} محمّل {_n1(pct)}% ({lvl})."))
    if load_bullets:
        sections.append({"title": _tr(lang, "Press load (run + changeover)", "تحميل المكابس (تشغيل + تغيير)"), "bullets": load_bullets[:MAX_LIST]})
    top_pid, top_pct = (max(busy.items(), key=lambda t: (t[1], t[0])) if busy else ("-", 0.0))
    if under:
        headline = _tr(lang, f"{len(under)} mold/press pair(s) are under-tonnage.", f"{len(under)} من أزواج القالب/المكبس بقوة غلق ناقصة.")
    else:
        headline = _tr(
            lang,
            f"No under-tonnage pairs; busiest press is {top_pid} at {_n1(top_pct)}% load.",
            f"لا توجد قوالب بقوة غلق ناقصة؛ أكثر المكابس تحميلاً {top_pid} بنسبة {_n1(top_pct)}%.",
        )
    return headline, sections, [], [r["press_id"] for r in under] + [top_pid] if busy else []


def _ceo_summary(result: SolveResult, dataset: Optional[PlantDataset], config: SolverConfig, lang: str, facts: dict[str, Any]):
    cur = result.currency
    fin = result.financials
    k = result.optimized.kpis
    sav = _money(fin.total_weekly_savings)
    late = _late_rows(result)
    # populate sibling facts so the card can cite them
    _, _, _, _ = _late_risk(result, lang, facts)
    _, _, _, _ = _scrap_changeover(result, lang, facts)
    busy = _press_busy_pct(result, config)
    facts["bottlenecks"] = [{"press_id": p, "utilization_pct": v} for p, v in sorted(busy.items(), key=lambda t: (-t[1], t[0]))]

    b1 = _tr(
        lang,
        f"Saves {sav} {cur}/week ({_money(fin.annual_projected_savings)} {cur}/year), profit lift {_n1(fin.profit_lift_pct)}%.",
        f"توفير {sav} {cur} في الأسبوع ({_money(fin.annual_projected_savings)} {cur} في السنة)، وزيادة الربح {_n1(fin.profit_lift_pct)}%.",
    )
    b2 = _tr(
        lang,
        f"OTIF {_n1(k.otif_pct)}%: {k.late_orders} late of {k.total_orders} orders.",
        f"التسليم في الموعد {_n1(k.otif_pct)}%: {k.late_orders} متأخرة من {k.total_orders} أمر.",
    )
    n_risk = len(_at_risk_rows(result)) + len(_unsched_parents(result))
    risk_note_en = f"{n_risk} order(s) at risk (no or low buffer before due); " if n_risk else ""
    risk_note_ar = f"{n_risk} أوامر مهددة (بدون هامش أو هامش ضيق قبل التسليم)؛ " if n_risk else ""
    if late:
        j = late[0]
        risk_en = f"{j.order_id} on {j.machine_id} is {_n1(j.tardiness_hrs)} h late (penalty {_money(j.late_penalty_cost)} {cur})"
        risk_ar = f"الأمر {j.order_id} على {j.machine_id} متأخر {_n1(j.tardiness_hrs)} ساعة (غرامة {_money(j.late_penalty_cost)} {cur})"
        b3 = _tr(lang, f"Top risk: {risk_en}; {n_risk} more at risk." if n_risk else f"Top risk: {risk_en}.",
                 f"أكبر خطر: {risk_ar}؛ و{n_risk} أخرى مهددة." if n_risk else f"أكبر خطر: {risk_ar}.")
    else:
        pairs = sorted(_transitions(result), key=lambda p: (-p[1].purge_scrap_kg, p[1].order_id))
        if pairs:
            prev, top = pairs[0]
            b3 = _tr(
                lang,
                f"Top risk: {risk_note_en}top leak: {top.machine_id} {prev.order_id}→{top.order_id}, {top.setup_mins} min, {_n1(top.purge_scrap_kg)} kg purge ({_money(top.purge_cost)} {cur}).",
                f"أكبر خطر: {risk_note_ar}أكبر هدر: {top.machine_id} من {prev.order_id} إلى {top.order_id}، {top.setup_mins} دقيقة و{_n1(top.purge_scrap_kg)} كجم ({_money(top.purge_cost)} {cur}).",
            )
            risk_en = f"{risk_note_en}{top.machine_id} changeover leak ({_n1(top.purge_scrap_kg)} kg)"
            risk_ar = f"{risk_note_ar}هدر تغيير {top.machine_id} ({_n1(top.purge_scrap_kg)} كجم)"
        else:
            tp, tv = (max(busy.items(), key=lambda t: (t[1], t[0])) if busy else ("-", 0.0))
            b3 = _tr(lang, f"Top risk: {risk_note_en}{tp} is the busiest press at {_n1(tv)}% load.", f"أكبر خطر: {risk_note_ar}المكبس {tp} الأكثر تحميلاً بنسبة {_n1(tv)}%.")
            risk_en, risk_ar = f"{risk_note_en}{tp} busiest at {_n1(tv)}%", f"{risk_note_ar}{tp} الأكثر تحميلاً {_n1(tv)}%"
    risk = risk_ar if lang == "ar" else risk_en
    if lang == "ar":
        summary = f"توفير {sav} {cur} في الأسبوع · التسليم في الموعد {_n1(k.otif_pct)}% · أكبر خطر: {risk}."
    else:
        summary = f"Saves {sav} {cur}/week · OTIF {_n1(k.otif_pct)}% · top risk: {risk}."
    sections = [{"title": _tr(lang, "CEO summary", "ملخص المدير التنفيذي"), "bullets": [b1, b2, b3]}]
    orders = [j.order_id for j in late[:MAX_LIST]]
    presses = [j.machine_id for j in late[:MAX_LIST]]
    return summary, sections, orders, presses


# --------------------------------------------------------------------------------------------
# Public entrypoint
# --------------------------------------------------------------------------------------------
def answer_advisor(
    result: Optional[SolveResult],
    dataset: Optional[PlantDataset],
    config: Optional[SolverConfig],
    prompt: str,
    intent: Optional[str],
    language: str,
) -> dict[str, Any]:
    """Deterministic answer envelope (see API contract). Never solves."""
    lang = "ar" if language == "ar" else "en"
    if intent in INTENTS:
        used_intent, source = str(intent), "chip"
    else:
        used_intent, source = route_intent(prompt)
    if result is None:
        return _no_plan_answer(used_intent, source, lang)

    cfg = config or result.audit.config
    if dataset is None:
        try:
            from core.seed import demo_dataset

            demo = demo_dataset()
            dataset = demo if result.dataset_name == demo.name else None
        except Exception:
            dataset = None

    facts = _base_facts(result)
    if used_intent == "late_risk":
        headline, sections, orders, presses = _late_risk(result, lang, facts)
        summary = headline
    elif used_intent == "scrap_changeover":
        headline, sections, orders, presses = _scrap_changeover(result, lang, facts)
        summary = headline
    elif used_intent == "tonnage_bottleneck":
        headline, sections, orders, presses = _tonnage_bottleneck(result, dataset, cfg, lang, facts)
        summary = headline
    else:
        used_intent = "ceo_summary"
        summary, sections, orders, presses = _ceo_summary(result, dataset, cfg, lang, facts)
        headline = summary

    cur = result.currency
    repro = facts["reproducible"]
    footer_en = (
        f"Plan {facts['plan_id']} (run {result.run_id}) · {cur} · {result.status} · "
        + ("reproducible" if repro else f"time-limited ({facts['stopped_by']}), may vary on other hardware")
    )
    footer_ar = (
        f"الخطة {facts['plan_id']} (التشغيل {result.run_id}) · {cur} · {result.status} · "
        + ("قابلة للتكرار" if repro else f"محدودة بالوقت ({facts['stopped_by']})، وقد تختلف على جهاز آخر")
    )
    lines = [headline]
    for sec in sections:
        lines.append(f"{sec['title']}:")
        lines.extend(f"- {b}" for b in sec["bullets"])
    if result.locks_dropped and result.replan_warnings:
        w = result.replan_warnings[0]
        lines.append("! " + (w.message_ar if lang == "ar" else w.message_en))
    lines.append(footer_ar if lang == "ar" else footer_en)
    answer_text = "\n".join(lines)

    def _uniq(seq: list[str]) -> list[str]:
        return list(dict.fromkeys(s for s in seq if s and s != "-"))

    return _envelope(
        has_plan=True,
        intent=used_intent,
        intent_source=source,
        language=lang,
        answer_text=answer_text,
        summary_text=summary,
        sections=sections,
        entities={"orders": _uniq(orders), "presses": _uniq(presses)},
        facts=facts,
    )


# --------------------------------------------------------------------------------------------
# Optional AI polish (re-wording only; numbers and ids must survive)
# --------------------------------------------------------------------------------------------
_TOKEN_RE = re.compile(r"\d[\d,]*(?:\.\d+)?|[A-Za-z]+(?:[-_][A-Za-z0-9]+)+")


def _protected_tokens(text: str) -> set[str]:
    return {t.rstrip(".,") for t in _TOKEN_RE.findall(text)}


def polish_preserves_facts(original: str, polished: str) -> bool:
    return all(tok in polished for tok in _protected_tokens(original))


def gateway_configured() -> bool:
    try:
        from core.neon_services import load_neon_env

        load_neon_env()
    except Exception:
        pass
    return bool(os.environ.get("NEON_AI_GATEWAY_BASE_URL", "").strip()) and bool(
        os.environ.get("NEON_AI_GATEWAY_TOKEN", "").strip()
    )


def maybe_ai_polish(text: str, prompt: str, language: str) -> tuple[Optional[str], Optional[str]]:
    """Return `(polished_text, None)` on success or `(None, error_code)`; never raises."""
    try:
        from core.neon_services import call_neon_ai_gateway_narration

        system = (
            "You are Mini-DIOS Plastics industrial engineer. Re-word the answer for a plant manager in "
            + ("Arabic" if language == "ar" else "English")
            + ". Keep every number, currency, percentage and ID exactly as given. Add nothing new."
        )
        user = f"Question: {prompt}\nDeterministic answer:\n{text}"
        ex = concurrent.futures.ThreadPoolExecutor(max_workers=1)
        try:
            fut = ex.submit(call_neon_ai_gateway_narration, system, user, "openai/gpt-4o-mini", AI_POLISH_TIMEOUT_S)
            polished = fut.result(timeout=AI_POLISH_TIMEOUT_S)
        finally:
            ex.shutdown(wait=False)
    except concurrent.futures.TimeoutError:
        return None, "timeout"
    except Exception:
        return None, "gateway_error"
    if not polished:
        return None, "gateway_unavailable"
    if not polish_preserves_facts(text, polished):
        return None, "numbers_not_preserved"
    return polished, None
