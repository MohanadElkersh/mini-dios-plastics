"""Pilot Input Wizard: validate a hand-entered plant (5 steps) and build PlantDataset + SolverConfig.

All plastics vocabulary, ranges and bilingual (EN/AR) messages for the wizard live here.
Deterministic: no randomness; the only wall-clock use is the documented default plan start.
Pure function over plain dicts: never touches the database, never solves.
"""
from __future__ import annotations

import math
import re
from datetime import date, timedelta
from typing import Any, Optional

from adapters.plastics_csv import (
    COLOR_ALIASES,
    DEFAULT_LATE_PENALTY_SAR,
    DEFAULT_PRESS_ENERGY_KWH,
    ID_RE,
    LLDPE_KEY,
    RESIN_ALIASES,
    STATUS_ALIASES,
    _FALSE,
    _TRUE,
    _norm,
    _parse_date,
    default_plan_start,
)
from core.ontology import (
    ResinStock,
    MAX_HORIZON_HOURS,
    DowntimeWindow,
    Mold,
    PlantDataset,
    PlantPhysicsConfig,
    PressMachine,
    ProductionOrder,
    press_ineligibility_reason,
    validate_plant_data,
)
from core.seed import default_config, demo_dataset

MAX_PRESSES, MAX_MOLDS, MAX_ORDERS, MAX_MAINT = 30, 100, 150, 20
STEP_NAMES = {1: "Plant", 2: "Presses", 3: "Molds", 4: "Changeover", 5: "Orders"}
SECTION_STEP = {"plant": 1, "presses": 2, "molds": 3, "changeover": 4, "orders": 5}
ETYPE_SECTION = {"press": "presses", "mold": "molds", "resin": "molds", "order": "orders"}
DEFAULT_PEAK_START, DEFAULT_PEAK_END = 13, 17

# Adapter-defined stock rows for resins the demo stock does not carry (SAR/kg, hours, deg C).
EXTRA_RESIN_STOCK = {
    "PVC": dict(virgin_available_kg=15000.0, virgin_cost_per_kg=4.5, regrind_available_kg=800.0,
                regrind_cost_per_kg=2.5, drying_lead_time_hrs=0.0, barrel_temp_c=185),
}
_FALLBACK_STOCK = dict(virgin_available_kg=15000.0, virgin_cost_per_kg=5.5, regrind_available_kg=800.0,
                       regrind_cost_per_kg=3.0, drying_lead_time_hrs=0.0, barrel_temp_c=210)

# Arabic templates for core validator codes ({e} = entity id).
CORE_AR = {
    "RESIN_INVENTORY_DEFICIT": "مخزون الخامة {e} لا يكفي لأوامر الشغل في الخطة. زوّد الرصيد أو قلّل الكميات.",
    "PM_DEADLINE_RISK": "أمر الشغل {e} ميعاده ضيق بسبب وقت صيانة الإسطمبة المطلوب قبل التشغيل.",
    "ORDER_NO_COMPATIBLE_PRESS": "أمر الشغل {e} إسطمبته لا تركب على أي ماكينة شغالة.",
    "IMPOSSIBLE_DEADLINE": "أمر الشغل {e} لا يمكن إنهاؤه في ميعاده (تجفيف الخامة + زمن التشغيل أطول من المتاح).",
    "ORDER_UNKNOWN_RESIN": "أمر الشغل {e} يستخدم خامة غير موجودة في المخزون.",
    "ORDER_UNKNOWN_MOLD": "أمر الشغل {e} يستخدم إسطمبة غير موجودة.",
    "MOLD_PM_THRESHOLD_EXCEEDED": "الإسطمبة {e} اقتربت من حد الصيانة الدورية وستُضاف لها فترة صيانة قبل التشغيل.",
    "MOLD_UNKNOWN_PRESS": "الإسطمبة {e} مرتبطة بماكينة غير موجودة.",
    "INVALID_DOWNTIME_WINDOW": "الماكينة {e} لها فترة توقف غير صحيحة.",
    "NO_PRESSES": "لا توجد ماكينات في المصنع.",
    "NO_ACTIVE_PRESSES": "كل الماكينات متوقفة أو في الصيانة.",
    "NO_RESINS": "لا يوجد رصيد خامات.",
    "NO_ORDERS": "لا توجد أوامر شغل.",
}

# field -> (EN label, AR label)
LABELS: dict[str, tuple[str, str]] = {
    "name": ("Plant name", "اسم المصنع"),
    "currency": ("Currency", "العملة"),
    "fx_egp_per_sar": ("EGP per SAR rate", "سعر الجنيه مقابل الريال"),
    "plan_start": ("Plan start date", "تاريخ بداية الخطة"),
    "horizon_hrs": ("Plan length (hours)", "مدة الخطة (ساعة)"),
    "weekly_off_days": ("Weekly off days", "الإجازة الأسبوعية"),
    "base_tariff_per_kwh": ("Regular tariff per kWh", "سعر الكيلووات العادي"),
    "peak_start_hr": ("Peak start hour", "بداية الذروة"),
    "peak_end_hr": ("Peak end hour", "نهاية الذروة"),
    "peak_tariff_multiplier": ("Peak multiplier", "معامل الذروة"),
    "press_id": ("Press ID", "رقم الماكينة"),
    "tonnage_t": ("Clamp force (t)", "قوة القفل (طن)"),
    "hourly_cost": ("Operating cost per hour", "تكلفة التشغيل للساعة"),
    "energy_kwh_per_hr": ("Energy (kWh/h)", "الكهرباء (ك.و.س/ساعة)"),
    "status": ("Status", "الحالة"),
    "maintenance": ("Maintenance window", "نافذة الصيانة"),
    "start_hr": ("Maintenance start (h)", "بداية الصيانة (ساعة)"),
    "end_hr": ("Maintenance end (h)", "نهاية الصيانة (ساعة)"),
    "mold_id": ("Mold ID", "رقم الإسطمبة"),
    "required_tonnage_t": ("Required clamp force (t)", "قوة القفل المطلوبة (طن)"),
    "cavities": ("Cavities", "عدد العيون"),
    "cycle_time_s": ("Cycle time (s)", "زمن الدورة (ث)"),
    "changeover_min": ("Mold change (min)", "تغيير الإسطمبة (دقيقة)"),
    "compatible_presses": ("Compatible presses", "الماكينات المناسبة"),
    "default_resin": ("Default resin", "الخامة"),
    "current_shots": ("Current shots", "عدد الطلقات الحالي"),
    "pm_interval_shots": ("PM interval (shots)", "الصيانة كل (طلقة)"),
    "pm_duration_h": ("PM duration (h)", "مدة الصيانة (ساعة)"),
    "light_to_dark_purge_mins": ("Light to dark purge (min)", "تنظيف لون فاتح→غامق (دقيقة)"),
    "light_to_dark_purge_kg": ("Light to dark purge (kg)", "تنظيف لون فاتح→غامق (كجم)"),
    "dark_to_light_purge_mins": ("Dark to light purge (min)", "تنظيف غامق→فاتح (دقيقة)"),
    "dark_to_light_purge_kg": ("Dark to light purge (kg)", "تنظيف غامق→فاتح (كجم)"),
    "incompatible_resin_purge_mins": ("Resin change purge (min)", "تغيير نوع الخامة (غسيل كامل) (دقيقة)"),
    "incompatible_resin_purge_kg": ("Resin change purge (kg)", "تغيير نوع الخامة (غسيل كامل) (كجم)"),
    "order_id": ("Work order no.", "رقم أمر الشغل"),
    "resin": ("Resin", "الخامة"),
    "color": ("Color", "اللون"),
    "quantity_pcs": ("Quantity (pcs)", "الكمية (قطعة)"),
    "part_weight_g": ("Part weight (g)", "وزن القطعة (جم)"),
    "due_date": ("Due date", "ميعاد التسليم"),
    "due_hour": ("Due hour of day", "ساعة التسليم"),
    "export_buffer_hrs": ("Port cut-off buffer (h)", "هامش قبل قفل الميناء (ساعة)"),
    "customer": ("Customer", "العميل"),
    "sku_name": ("Item", "الصنف"),
    "container_id": ("Container no.", "رقم الحاوية"),
    "unit_price": ("Unit price", "سعر القطعة"),
    "discount_pct": ("Discount %", "الخصم %"),
    "late_penalty_per_hr": ("Late penalty per hour", "غرامة التأخير للساعة"),
    "is_export": ("Export", "تصدير"),
}


def _lab(field: str) -> tuple[str, str]:
    return LABELS.get(field, (field, field))


def _g(v: float) -> str:
    return f"{v:g}"


class _Ctx:
    def __init__(self) -> None:
        self.issues: list[dict[str, Any]] = []

    def add(
        self,
        section: str,
        severity: str,
        code: str,
        en: str,
        ar: str,
        row_id: Optional[str] = None,
        index: Optional[int] = None,
        field: Optional[str] = None,
        step: Optional[int] = None,
    ) -> None:
        self.issues.append(
            {
                "step": step or SECTION_STEP[section],
                "section": section,
                "row_id": row_id,
                "index": index,
                "field": field,
                "code": code,
                "severity": severity,
                "message_en": en,
                "message_ar": ar,
            }
        )

    @property
    def has_error(self) -> bool:
        return any(i["severity"] == "error" for i in self.issues)

    def row_has_error(self, section: str, index: int) -> bool:
        return any(i["severity"] == "error" and i["section"] == section and i["index"] == index for i in self.issues)

    # ---- typed readers ---------------------------------------------------------------------
    def num(
        self,
        section: str,
        raw: Any,
        field: str,
        lo: float,
        hi: float,
        *,
        row_id: Optional[str] = None,
        index: Optional[int] = None,
        unit: str = "",
        integer: bool = False,
        default: Optional[float] = None,
        lo_exclusive: bool = False,
        soft: Optional[tuple[float, float]] = None,
        conv: float = 1.0,
        code_prefix: str = "",
    ) -> Optional[float]:
        """Read a number; `conv` divides the value (EGP -> SAR) before range checks."""
        en_l, ar_l = _lab(field)
        where_en = f"{row_id}: " if row_id else ""
        where_ar = f"{row_id}: " if row_id else ""
        if raw is None or (isinstance(raw, str) and not raw.strip()):
            if default is not None:
                return default
            self.add(section, "error", "FIELD_REQUIRED", f"{where_en}{en_l} is required.", f"{where_ar}{ar_l} مطلوب.", row_id, index, field)
            return None
        v: Optional[float] = None
        if isinstance(raw, bool):
            v = None
        elif isinstance(raw, (int, float)):
            v = float(raw)
        elif isinstance(raw, str):
            try:
                v = float(raw.strip().replace(",", ""))
            except ValueError:
                v = None
        if v is None or not math.isfinite(v):
            self.add(section, "error", "FIELD_NOT_NUMBER", f"{where_en}{en_l}: \"{str(raw)[:30]}\" is not a number.",
                     f"{where_ar}{ar_l}: القيمة \"{str(raw)[:30]}\" ليست رقمًا.", row_id, index, field)
            return None
        v = v / conv
        bad_range = v < lo or v > hi or (lo_exclusive and v <= lo)
        if bad_range:
            self.add(section, "error", "FIELD_RANGE",
                     f"{where_en}{en_l} = {_g(round(v, 4))} {unit} is outside the allowed range {_g(lo)} to {_g(hi)}.".replace("  ", " "),
                     f"{where_ar}{ar_l} = {_g(round(v, 4))} {unit} خارج المدى المسموح {_g(lo)} إلى {_g(hi)}.".replace("  ", " "),
                     row_id, index, field)
            return None
        if integer and abs(v - round(v)) > 1e-9:
            self.add(section, "error", "FIELD_NOT_INTEGER", f"{where_en}{en_l} must be a whole number.",
                     f"{where_ar}{ar_l} يجب أن يكون رقمًا صحيحًا.", row_id, index, field)
            return None
        if soft and (v < soft[0] or v > soft[1]):
            self.add(section, "warning", "FIELD_UNUSUAL",
                     f"{where_en}{en_l} = {_g(round(v, 4))} {unit} is unusual (typical {_g(soft[0])} to {_g(soft[1])}). Please confirm.".replace("  ", " "),
                     f"{where_ar}{ar_l} = {_g(round(v, 4))} {unit} قيمة غير معتادة (المعتاد {_g(soft[0])} إلى {_g(soft[1])}). برجاء المراجعة.".replace("  ", " "),
                     row_id, index, field)
        return float(round(v)) if integer else v

    def long_text(self, section: str, raw: Any, field: str, cap: int, row_id: Optional[str] = None, index: Optional[int] = None) -> None:
        """Flag over-long text input without echoing it."""
        if isinstance(raw, str) and len(raw.strip()) > cap:
            en_l, ar_l = _lab(field)
            who = f"{row_id}: " if row_id else ""
            self.add(section, "error", "FIELD_RANGE", f"{who}{en_l} is too long (maximum {cap} characters).",
                     f"{who}{ar_l} طويل جدًا (الحد الأقصى {cap} حرفًا).", row_id, index, field)

    def ident(self, section: str, raw: Any, field: str, seen: dict[str, int], index: int) -> Optional[str]:
        en_l, ar_l = _lab(field)
        text = "" if raw is None else str(raw).strip()
        if not text:
            self.add(section, "error", "FIELD_REQUIRED", f"Row {index + 1}: {en_l} is required.", f"سطر {index + 1}: {ar_l} مطلوب.", None, index, field)
            return None
        if not ID_RE.match(text):
            self.add(section, "error", "BAD_ID", f"{en_l} \"{text[:40]}\" is not valid. Use 1-32 letters, digits, \"-\" or \"_\".",
                     f"{ar_l} \"{text[:40]}\" غير صالح. استخدم من 1 إلى 32 حرفًا أو رقمًا أو \"-\" أو \"_\".", text[:40], index, field)
            return None
        key = text.upper()
        if key in seen:
            self.add(section, "error", "DUPLICATE_ID", f"{en_l} \"{text}\" is used more than once (rows {seen[key] + 1} and {index + 1}).",
                     f"{ar_l} \"{text}\" مكرر (سطر {seen[key] + 1} وسطر {index + 1}).", text, index, field)
            return None
        seen[key] = index
        return text

    def boolean(self, section: str, raw: Any, field: str, default: bool, row_id: Optional[str], index: int) -> Optional[bool]:
        if raw is None or (isinstance(raw, str) and not raw.strip()):
            return default
        if isinstance(raw, bool):
            return raw
        if isinstance(raw, (int, float)) and raw in (0, 1):
            return bool(raw)
        if isinstance(raw, str):
            k = _norm(raw)
            if k in _TRUE:
                return True
            if k in _FALSE:
                return False
        en_l, ar_l = _lab(field)
        self.add(section, "error", "FIELD_BAD_BOOL", f"{row_id}: {en_l} must be yes or no.", f"{row_id}: {ar_l} يجب أن يكون نعم أو لا.", row_id, index, field)
        return None


def _s(v: Any, cap: int, default: str = "") -> str:
    text = "" if v is None else str(v).strip()
    return text[:cap] if text else default


def _get(obj: Any, key: str) -> Any:
    if obj is None:
        return None
    if isinstance(obj, dict):
        return obj.get(key)
    return getattr(obj, key, None)


def _merge_windows(wins: list[tuple[float, float, str]]) -> list[tuple[float, float, str]]:
    out: list[tuple[float, float, str]] = []
    for s, e, reason in sorted(wins):
        if out and s <= out[-1][1]:
            ps, pe, pr = out[-1]
            out[-1] = (ps, max(pe, e), pr if pr == reason else "Scheduled Maintenance")
        else:
            out.append((s, e, reason))
    return out


def validate_wizard(payload: Any, today: Optional[date] = None) -> dict[str, Any]:
    """Validate a wizard payload (pydantic model or dict). Returns the API response dict."""
    ctx = _Ctx()
    plant = _get(payload, "plant")
    press_rows = list(_get(payload, "presses") or [])
    mold_rows = list(_get(payload, "molds") or [])
    order_rows = list(_get(payload, "orders") or [])
    co = _get(payload, "changeover")
    config = default_config()

    # ---- Step 1: plant ---------------------------------------------------------------------
    name = _s(_get(plant, "name"), 200)
    if not name or len(name) > 60:
        ctx.add("plant", "error", "PLANT_NAME", "Plant name is required (1 to 60 characters).", "اسم المصنع مطلوب (من 1 إلى 60 حرفًا).", None, None, "name")
    ctx.long_text("plant", _get(plant, "plan_start"), "plan_start", 32)
    ctx.long_text("plant", _get(plant, "currency"), "currency", 10)
    currency = _s(_get(plant, "currency"), 10, "SAR").upper()
    if currency not in ("SAR", "EGP"):
        ctx.add("plant", "error", "BAD_CURRENCY", f"Currency \"{currency}\" is not supported. Use SAR or EGP.", f"العملة \"{currency}\" غير مدعومة. استخدم SAR أو EGP.", None, None, "currency")
        currency = "SAR"
    fx = 1.0
    if currency == "EGP":
        fx_v = ctx.num("plant", _get(plant, "fx_egp_per_sar"), "fx_egp_per_sar", 0, 1000, default=13.0, lo_exclusive=True)
        fx = fx_v if fx_v else 13.0
    fx_cfg = fx if currency == "EGP" else config.fx_egp_per_sar

    start = default_plan_start(today)
    ps_raw = _get(plant, "plan_start")
    if ps_raw not in (None, ""):
        parsed = _parse_date(str(ps_raw))
        if parsed is None:
            ctx.add("plant", "error", "PLAN_START_BAD", f"Plan start \"{str(ps_raw)[:20]}\" is not a valid date. Use YYYY-MM-DD.",
                    f"تاريخ بداية الخطة \"{str(ps_raw)[:20]}\" غير صالح. استخدم YYYY-MM-DD.", None, None, "plan_start")
        else:
            start = parsed

    horizon = ctx.num("plant", _get(plant, "horizon_hrs"), "horizon_hrs", 24, MAX_HORIZON_HOURS, unit="h", integer=True, default=168)
    horizon_i = int(horizon) if horizon else 168

    off_days: list[int] = []
    raw_off = _get(plant, "weekly_off_days")
    if raw_off not in (None, ""):
        en_l, ar_l = _lab("weekly_off_days")
        if not isinstance(raw_off, (list, tuple)):
            ctx.add("plant", "error", "FIELD_NOT_NUMBER", f"{en_l} must be a list of day numbers 0 to 6.", f"{ar_l} يجب أن تكون قائمة أيام من 0 إلى 6.", None, None, "weekly_off_days")
        else:
            for d in raw_off[:14]:
                try:
                    di = int(d) if not isinstance(d, bool) and float(d) == int(float(d)) else -1
                except (TypeError, ValueError):
                    di = -1
                if 0 <= di <= 6:
                    if di not in off_days:
                        off_days.append(di)
                else:
                    ctx.add("plant", "error", "FIELD_RANGE", f"{en_l}: \"{str(d)[:10]}\" is not a day from 0 (Sunday) to 6 (Saturday).",
                            f"{ar_l}: \"{str(d)[:10]}\" ليس يومًا من 0 (الأحد) إلى 6 (السبت).", None, None, "weekly_off_days")
            if len(off_days) >= 7:
                ctx.add("plant", "error", "ALL_DAYS_OFF", "Every day of the week is off, so nothing can be scheduled.", "كل أيام الأسبوع إجازة، فلا يمكن جدولة أي شغل.", None, None, "weekly_off_days")

    tariff = ctx.num("plant", _get(plant, "base_tariff_per_kwh"), "base_tariff_per_kwh", 0, 20, unit="SAR/kWh", default=config.energy_tariff_per_kwh, lo_exclusive=True, conv=fx)
    if tariff is not None and tariff > 1.0:
        ctx.add("plant", "warning", "TARIFF_HIGH", f"Tariff is {_g(round(tariff, 3))} SAR/kWh. If you typed it in EGP, set the currency to EGP.",
                f"السعر {_g(round(tariff, 3))} ريال/ك.و.س. لو كتبته بالجنيه غيّر العملة إلى EGP.", None, None, "base_tariff_per_kwh")
    if tariff is not None and tariff < 0.05:
        ctx.add("plant", "warning", "TARIFF_LOW", f"Tariff is only {_g(round(tariff, 4))} SAR/kWh. If it is in EGP, set the currency to EGP.",
                f"السعر {_g(round(tariff, 4))} ريال/ك.و.س فقط. لو هو بالجنيه غيّر العملة إلى EGP.", None, None, "base_tariff_per_kwh")
    peak_s = ctx.num("plant", _get(plant, "peak_start_hr"), "peak_start_hr", 0, 23, unit="h", integer=True, default=DEFAULT_PEAK_START)
    peak_e = ctx.num("plant", _get(plant, "peak_end_hr"), "peak_end_hr", 1, 24, unit="h", integer=True, default=DEFAULT_PEAK_END)
    if peak_s is not None and peak_e is not None and peak_e <= peak_s:
        ctx.add("plant", "error", "PEAK_WINDOW", "Peak end must be later than peak start.", "نهاية الذروة يجب أن تكون بعد بدايتها.", None, None, "peak_end_hr")
        peak_e = None
    mult = ctx.num("plant", _get(plant, "peak_tariff_multiplier"), "peak_tariff_multiplier", 1, 5, default=1.4)
    if mult is not None and mult > 2.5:
        ctx.add("plant", "warning", "FIELD_UNUSUAL", f"Peak multiplier {_g(mult)} is unusual (typical 1 to 2.5).", f"معامل الذروة {_g(mult)} قيمة غير معتادة (المعتاد 1 إلى 2.5).", None, None, "peak_tariff_multiplier")
    avoid_peak = bool(_get(plant, "avoid_peak_tariff_hrs")) if isinstance(_get(plant, "avoid_peak_tariff_hrs"), bool) else False

    # ---- Step 2: presses -------------------------------------------------------------------
    presses: dict[str, PressMachine] = {}
    press_total_down: dict[str, float] = {}
    seen: dict[str, int] = {}
    for i, row in enumerate(press_rows):
        pid = ctx.ident("presses", _get(row, "press_id"), "press_id", seen, i)
        rid = pid
        tonnage = ctx.num("presses", _get(row, "tonnage_t"), "tonnage_t", 1, 4000, row_id=rid, index=i, unit="t", integer=True, soft=(30, 3000))
        cost = ctx.num("presses", _get(row, "hourly_cost"), "hourly_cost", 0, 10_000_000, row_id=rid, index=i, lo_exclusive=True, conv=fx, unit="SAR")
        if cost is not None and (cost < 60 or cost > 600):
            ctx.add("presses", "warning", "FIELD_UNUSUAL", f"{rid}: cost {_g(round(cost, 2))} SAR/h is unusual (typical 60 to 600). Please confirm.",
                    f"{rid}: التكلفة {_g(round(cost, 2))} ريال/ساعة غير معتادة (المعتاد 60 إلى 600). برجاء المراجعة.", rid, i, "hourly_cost")
        energy = ctx.num("presses", _get(row, "energy_kwh_per_hr"), "energy_kwh_per_hr", 0, 100000, row_id=rid, index=i, unit="kWh/h",
                         default=DEFAULT_PRESS_ENERGY_KWH, lo_exclusive=True, soft=(5, 250))
        hot = ctx.boolean("presses", _get(row, "supports_hot_runner"), "supports_hot_runner", True, rid, i)
        st_raw = _get(row, "status")
        status = "active"
        if st_raw not in (None, ""):
            status_n = STATUS_ALIASES.get(_norm(str(st_raw)))
            if status_n is None:
                ctx.add("presses", "error", "BAD_STATUS", f"{rid}: status \"{str(st_raw)[:20]}\" is not recognised. Allowed: active, down, maintenance.",
                        f"{rid}: الحالة \"{str(st_raw)[:20]}\" غير معروفة. المسموح: active, down, maintenance.", rid, i, "status")
            else:
                status = status_n
        ctx.long_text("presses", _get(row, "name"), "name", 80, rid, i)
        wins: list[tuple[float, float, str]] = []
        maint = _get(row, "maintenance") or []
        if not isinstance(maint, (list, tuple)):
            maint = []
        for w in maint[:MAX_MAINT]:
            ws = ctx.num("presses", _get(w, "start_hr"), "start_hr", 0, MAX_HORIZON_HOURS, row_id=rid, index=i, unit="h")
            we = ctx.num("presses", _get(w, "end_hr"), "end_hr", 0, MAX_HORIZON_HOURS, row_id=rid, index=i, unit="h")
            if ws is not None and we is not None:
                if we <= ws:
                    ctx.add("presses", "error", "MAINT_WINDOW", f"{rid}: maintenance end ({_g(we)} h) must be after its start ({_g(ws)} h).",
                            f"{rid}: نهاية الصيانة ({_g(we)} ساعة) يجب أن تكون بعد بدايتها ({_g(ws)} ساعة).", rid, i, "end_hr")
                else:
                    wins.append((ws, we, "Scheduled Maintenance"))
        # weekly off days -> one window per matching day inside the horizon
        for d in range((horizon_i + 23) // 24):
            day = start + timedelta(days=d)
            if (day.weekday() + 1) % 7 in off_days:
                wins.append((float(d * 24), float(min((d + 1) * 24, horizon_i)), "Weekly Off Day"))
        merged = _merge_windows(wins)
        down = sum(max(0.0, min(e, horizon_i) - s) for s, e, _r in merged)
        if pid and horizon_i and down > 0.3 * horizon_i:
            ctx.add("presses", "warning", "HIGH_DOWNTIME", f"{rid}: {_g(round(down))} h of downtime is more than 30% of the {horizon_i} h plan.",
                    f"{rid}: {_g(round(down))} ساعة توقف أكثر من 30% من مدة الخطة ({horizon_i} ساعة).", rid, i, "maintenance")
        if ctx.row_has_error("presses", i) or None in (pid, tonnage, cost, energy, hot):
            continue
        presses[pid.upper()] = PressMachine(  # type: ignore[union-attr]
            machine_id=pid,  # type: ignore[arg-type]
            name=_s(_get(row, "name"), 80, pid),  # type: ignore[arg-type]
            tonnage=int(tonnage),  # type: ignore[arg-type]
            supports_hot_runner=bool(hot),
            hourly_energy_kwh=float(energy),  # type: ignore[arg-type]
            hourly_operating_cost=float(cost),  # type: ignore[arg-type]
            status=status,  # type: ignore[arg-type]
            downtime_windows=[DowntimeWindow(start_hr=s, end_hr=e, reason=r) for s, e, r in merged],
        )
        press_total_down[pid.upper()] = down
    if not press_rows:
        ctx.add("presses", "error", "NO_PRESSES", "Add at least one injection press.", "أضف ماكينة حقن واحدة على الأقل.")
    elif not any(p.status == "active" for p in presses.values()) and presses:
        ctx.add("presses", "error", "NO_ACTIVE_PRESSES", "At least one press must be active.", "يجب أن تكون ماكينة واحدة على الأقل شغالة.")
    active_press_rows_ok = [p for p in presses.values() if p.status == "active"]
    max_active = max((p.tonnage for p in active_press_rows_ok), default=0)

    # ---- Step 4: changeover (before molds so purge ranges are checked in order) -------------
    def cnum(field: str, hi: float, default: float, integer: bool) -> float:
        v = ctx.num("changeover", _get(co, field), field, 0, hi, unit="min" if "mins" in field else "kg", integer=integer, default=default)
        return default if v is None else v

    l2d_m = cnum("light_to_dark_purge_mins", 240, 25, True)
    l2d_k = cnum("light_to_dark_purge_kg", 200, 4.0, False)
    d2l_m = cnum("dark_to_light_purge_mins", 480, 135, True)
    d2l_k = cnum("dark_to_light_purge_kg", 300, 32.0, False)
    inc_m = cnum("incompatible_resin_purge_mins", 600, 180, True)
    inc_k = cnum("incompatible_resin_purge_kg", 500, 48.0, False)
    if d2l_m < l2d_m:
        ctx.add("changeover", "error", "PURGE_ORDER", f"Dark to light purge time ({_g(d2l_m)} min) cannot be shorter than light to dark ({_g(l2d_m)} min).",
                f"وقت التنظيف من غامق إلى فاتح ({_g(d2l_m)} دقيقة) لا يمكن أن يقل عن فاتح إلى غامق ({_g(l2d_m)} دقيقة).", None, None, "dark_to_light_purge_mins")
    if d2l_k < l2d_k:
        ctx.add("changeover", "error", "PURGE_ORDER", f"Dark to light purge waste ({_g(d2l_k)} kg) cannot be less than light to dark ({_g(l2d_k)} kg).",
                f"هالك التنظيف من غامق إلى فاتح ({_g(d2l_k)} كجم) لا يمكن أن يقل عن فاتح إلى غامق ({_g(l2d_k)} كجم).", None, None, "dark_to_light_purge_kg")
    if inc_m < d2l_m:
        ctx.add("changeover", "warning", "PURGE_INCOMPATIBLE_SHORT", f"Resin change purge ({_g(inc_m)} min) is shorter than dark to light ({_g(d2l_m)} min). Please confirm.",
                f"غسيل تغيير الخامة ({_g(inc_m)} دقيقة) أقصر من غامق إلى فاتح ({_g(d2l_m)} دقيقة). برجاء المراجعة.", None, None, "incompatible_resin_purge_mins")
    if d2l_m < 60 or d2l_k < 10:
        ctx.add("changeover", "warning", "PURGE_DARK_LIGHT_LOW", "Dark to light purge under 60 min or 10 kg is usually too low for a clean color change.",
                "تنظيف غامق إلى فاتح أقل من 60 دقيقة أو 10 كجم غالبًا لا يكفي لتغيير لون نظيف.", None, None, "dark_to_light_purge_mins")

    # ---- Step 3: molds ---------------------------------------------------------------------
    molds: dict[str, Mold] = {}
    seen = {}
    for i, row in enumerate(mold_rows):
        mid = ctx.ident("molds", _get(row, "mold_id"), "mold_id", seen, i)
        rid = mid
        req = ctx.num("molds", _get(row, "required_tonnage_t"), "required_tonnage_t", 0.1, 4000, row_id=rid, index=i, unit="t")
        cav = ctx.num("molds", _get(row, "cavities"), "cavities", 1, 256, row_id=rid, index=i, integer=True)
        if cav is not None and cav > 128:
            ctx.add("molds", "warning", "FIELD_UNUSUAL", f"{rid}: {_g(cav)} cavities is unusual (typical 1 to 128). Please confirm.",
                    f"{rid}: {_g(cav)} عين قيمة غير معتادة (المعتاد 1 إلى 128). برجاء المراجعة.", rid, i, "cavities")
        cyc = ctx.num("molds", _get(row, "cycle_time_s"), "cycle_time_s", 1, 600, row_id=rid, index=i, unit="s", soft=(3, 180))
        hot = ctx.boolean("molds", _get(row, "is_hot_runner"), "is_hot_runner", False, rid, i)
        chg = ctx.num("molds", _get(row, "changeover_min"), "changeover_min", 15, 480, row_id=rid, index=i, unit="min", integer=True, default=90)
        if chg is not None and 15 <= chg < 20:
            ctx.add("molds", "warning", "FIELD_UNUSUAL", f"{rid}: mold change of {_g(chg)} min is very short (typical 20 to 480).",
                    f"{rid}: تغيير الإسطمبة {_g(chg)} دقيقة قصير جدًا (المعتاد 20 إلى 480).", rid, i, "changeover_min")
        shots = ctx.num("molds", _get(row, "current_shots"), "current_shots", 0, 10**9, row_id=rid, index=i, integer=True, default=0)
        pm_int = ctx.num("molds", _get(row, "pm_interval_shots"), "pm_interval_shots", 1, 10**9, row_id=rid, index=i, integer=True, default=500000)
        pm_dur = ctx.num("molds", _get(row, "pm_duration_h"), "pm_duration_h", 0.1, 72, row_id=rid, index=i, unit="h", default=4)
        dr = _get(row, "default_resin")
        if dr not in (None, "") and RESIN_ALIASES.get(_norm(str(dr))) is None and _norm(str(dr)) != LLDPE_KEY:
            ctx.add("molds", "error", "BAD_RESIN", f"{rid}: resin \"{str(dr)[:20]}\" is not recognised. Allowed: PP, HDPE, LDPE, PET, ABS, PVC.",
                    f"{rid}: الخامة \"{str(dr)[:20]}\" غير معروفة. المسموح: PP, HDPE, LDPE, PET, ABS, PVC.", rid, i, "default_resin")
        ctx.long_text("molds", _get(row, "name"), "name", 80, rid, i)
        listed_raw = _get(row, "compatible_presses") or []
        listed: list[str] = []
        if isinstance(listed_raw, str):
            listed_raw = re.split(r"[|,;]", listed_raw)
        if isinstance(listed_raw, (list, tuple)):
            for t in listed_raw[:MAX_PRESSES]:
                t = _s(t, 40)
                if t and t.upper() not in {x.upper() for x in listed}:
                    listed.append(t)
        compat: list[str] = []
        for t in listed:
            p = presses.get(t.upper())
            if p is None:
                # a press that failed validation is already reported; only flag truly unknown IDs
                if t.upper() not in seen_press_ids(press_rows):
                    ctx.add("molds", "error", "UNKNOWN_PRESS", f"Mold {rid}: press \"{t}\" is not in the press list.",
                            f"إسطمبة {rid}: الماكينة \"{t}\" غير موجودة في قائمة الماكينات.", rid, i, "compatible_presses")
            else:
                compat.append(p.machine_id)
        if ctx.row_has_error("molds", i) or None in (mid, req, cav, cyc, hot, chg, shots, pm_int, pm_dur):
            continue
        mold = Mold(
            mold_id=mid,  # type: ignore[arg-type]
            name=_s(_get(row, "name"), 80, mid),  # type: ignore[arg-type]
            compatible_machines=compat,
            cavities=int(cav),  # type: ignore[arg-type]
            cycle_time_sec=float(cyc),  # type: ignore[arg-type]
            is_hot_runner=bool(hot),
            base_changeover_mins=int(chg),  # type: ignore[arg-type]
            current_shots=int(shots),  # type: ignore[arg-type]
            maintenance_interval_shots=int(pm_int),  # type: ignore[arg-type]
            pm_duration_hrs=float(pm_dur),  # type: ignore[arg-type]
            required_tonnage=float(req),  # type: ignore[arg-type]
        )
        if not listed:
            mold.compatible_machines = [p.machine_id for p in presses.values() if press_ineligibility_reason(mold, p) is None]
        else:
            for pid_c in compat:
                p = presses[pid_c.upper()]
                if p.tonnage < req:  # type: ignore[operator]
                    ctx.add("molds", "warning", "MOLD_PRESS_UNDER_TONNAGE", f"Mold {rid} needs {_g(req)} t but press {p.machine_id} gives only {p.tonnage} t, so it will not run there.",  # type: ignore[arg-type]
                            f"الإسطمبة {rid} تحتاج {_g(req)} طن قوة قفل، والماكينة {p.machine_id} قوتها {p.tonnage} طن فقط، فلن تُشغَّل عليها.", rid, i, "required_tonnage_t")  # type: ignore[arg-type]
        fits = [p for p in presses.values() if p.machine_id in mold.compatible_machines and press_ineligibility_reason(mold, p) is None]
        if presses and not fits:
            cands = [presses[c.upper()] for c in mold.compatible_machines if c.upper() in presses]
            if hot and not any(p.supports_hot_runner and p.status == "active" for p in cands):
                ctx.add("molds", "error", "MOLD_NO_HOT_RUNNER_PRESS",
                        f"Mold {rid} is hot-runner but none of its candidate active presses has a hot-runner controller.",
                        f"الإسطمبة {rid} هوت رنر ولا توجد ماكينة شغالة من المحددة لها تدعم الهوت رنر.", rid, i, "compatible_presses")
            else:
                ctx.add("molds", "error", "MOLD_NO_PRESS_FITS",
                        f"No press can clamp mold {rid}: it needs {_g(req)} t and the largest active press gives {max_active} t.",  # type: ignore[arg-type]
                        f"لا توجد ماكينة تقفل الإسطمبة {rid}: تحتاج {_g(req)} طن وأكبر ماكينة شغالة {max_active} طن.", rid, i, "required_tonnage_t")  # type: ignore[arg-type]
            continue
        if mold.shot_utilization_pct >= 95:
            ctx.add("molds", "warning", "MOLD_PM_THRESHOLD_EXCEEDED", f"Mold {rid} is at {mold.shot_utilization_pct:g}% of its maintenance interval; plan a PM soon.",
                    f"الإسطمبة {rid} وصلت {mold.shot_utilization_pct:g}% من فترة الصيانة؛ خطّط للصيانة قريبًا.", rid, i, "current_shots")
        molds[mid.upper()] = mold  # type: ignore[union-attr]
    if not mold_rows:
        ctx.add("molds", "error", "NO_MOLDS", "Add at least one mold.", "أضف إسطمبة واحدة على الأقل.")

    # ---- Step 5: orders --------------------------------------------------------------------
    orders: list[ProductionOrder] = []
    used_resins: list[str] = []
    demand_kg: dict[str, float] = {}
    seen = {}
    mold_id_set = {str(_get(m, "mold_id") or "").strip().upper() for m in mold_rows}
    for i, row in enumerate(order_rows):
        oid = ctx.ident("orders", _get(row, "order_id"), "order_id", seen, i)
        rid = oid
        ctx.long_text("orders", _get(row, "mold_id"), "mold_id", 32, rid, i)
        ctx.long_text("orders", _get(row, "customer"), "customer", 80, rid, i)
        ctx.long_text("orders", _get(row, "sku_name"), "sku_name", 80, rid, i)
        ctx.long_text("orders", _get(row, "container_id"), "container_id", 64, rid, i)
        ctx.long_text("orders", _get(row, "due_date"), "due_date", 32, rid, i)
        mold_txt = _s(_get(row, "mold_id"), 40)
        mold: Optional[Mold] = None
        if not mold_txt:
            ctx.add("orders", "error", "FIELD_REQUIRED", f"{rid}: Mold ID is required.", f"{rid}: رقم الإسطمبة مطلوب.", rid, i, "mold_id")
        else:
            mold = molds.get(mold_txt.upper())
            if mold is None and mold_txt.upper() not in mold_id_set:
                ctx.add("orders", "error", "UNKNOWN_MOLD", f"Order {rid}: mold \"{mold_txt}\" is not in the mold list.",
                        f"أمر {rid}: الإسطمبة \"{mold_txt}\" غير موجودة في قائمة الإسطمبات.", rid, i, "mold_id")
        resin: Optional[str] = None
        r_raw = _get(row, "resin")
        if r_raw in (None, ""):
            ctx.add("orders", "error", "FIELD_REQUIRED", f"{rid}: Resin is required.", f"{rid}: الخامة مطلوبة.", rid, i, "resin")
        else:
            key = _norm(str(r_raw))
            resin = "LDPE" if key == LLDPE_KEY else RESIN_ALIASES.get(key)
            if resin is None:
                ctx.add("orders", "error", "BAD_RESIN", f"{rid}: resin \"{str(r_raw)[:20]}\" is not recognised. Allowed: PP, HDPE, LDPE, PET, ABS, PVC.",
                        f"{rid}: الخامة \"{str(r_raw)[:20]}\" غير معروفة. المسموح: PP, HDPE, LDPE, PET, ABS, PVC.", rid, i, "resin")
        color: Optional[str] = None
        c_raw = _get(row, "color")
        if c_raw in (None, ""):
            ctx.add("orders", "error", "FIELD_REQUIRED", f"{rid}: Color is required.", f"{rid}: اللون مطلوب.", rid, i, "color")
        else:
            color = COLOR_ALIASES.get(_norm(str(c_raw)))
            if color is None:
                ctx.add("orders", "error", "BAD_COLOR", f"{rid}: color \"{str(c_raw)[:20]}\" is not supported. Allowed: Natural, White, Yellow, Blue, Red, Black.",
                        f"{rid}: اللون \"{str(c_raw)[:20]}\" غير مدعوم. المسموح: طبيعي، أبيض، أصفر، أزرق، أحمر، أسود.", rid, i, "color")
        qty = ctx.num("orders", _get(row, "quantity_pcs"), "quantity_pcs", 1, 10_000_000, row_id=rid, index=i, unit="pcs", integer=True)
        weight = ctx.num("orders", _get(row, "part_weight_g"), "part_weight_g", 0.1, 5000, row_id=rid, index=i, unit="g")
        export = ctx.boolean("orders", _get(row, "is_export"), "is_export", False, rid, i)
        due_hour = ctx.num("orders", _get(row, "due_hour"), "due_hour", 0, 24, row_id=rid, index=i, unit="h", default=24)
        buffer_h = ctx.num("orders", _get(row, "export_buffer_hrs"), "export_buffer_hrs", 0, 72, row_id=rid, index=i, unit="h", default=0)
        disc = ctx.num("orders", _get(row, "discount_pct"), "discount_pct", 0, 100, row_id=rid, index=i, unit="%", default=0)
        price = ctx.num("orders", _get(row, "unit_price"), "unit_price", 0, 1e9, row_id=rid, index=i, default=0, conv=fx)
        pen_raw = _get(row, "late_penalty_per_hr")
        if pen_raw in (None, ""):
            penalty: Optional[float] = DEFAULT_LATE_PENALTY_SAR
        else:
            penalty = ctx.num("orders", pen_raw, "late_penalty_per_hr", 0, 1e9, row_id=rid, index=i, conv=fx)
        container = _s(_get(row, "container_id"), 64)
        if export and not container:
            ctx.add("orders", "warning", "EXPORT_NO_CONTAINER", f"{rid}: export order has no container number, so it cannot be consolidated.",
                    f"{rid}: أمر التصدير بدون رقم حاوية، فلن يتم تجميعه.", rid, i, "container_id")

        due_hr: Optional[float] = None
        d_raw = _get(row, "due_date")
        if d_raw in (None, ""):
            ctx.add("orders", "error", "FIELD_REQUIRED", f"{rid}: Due date is required.", f"{rid}: ميعاد التسليم مطلوب.", rid, i, "due_date")
        else:
            d = _parse_date(str(d_raw))
            if d is None:
                ctx.add("orders", "error", "BAD_DATE", f"{rid}: date \"{str(d_raw)[:20]}\" is not readable. Use YYYY-MM-DD.",
                        f"{rid}: التاريخ \"{str(d_raw)[:20]}\" غير مقروء. استخدم YYYY-MM-DD.", rid, i, "due_date")
            elif due_hour is not None and buffer_h is not None:
                eff_buf = buffer_h if export else 0.0
                due_hr = float((d - start).days * 24 + due_hour - eff_buf)
                if due_hr <= 0:
                    ctx.add("orders", "warning", "ORDER_OVERDUE", f"Order {rid}: due date {d.isoformat()} is before the plan start, so it is scheduled as already late.",
                            f"أمر {rid}: تاريخ التسليم {d.isoformat()} قبل بداية الخطة، وسيُجدول كأمر متأخر.", rid, i, "due_date")
                    due_hr = 1.0
                elif due_hr > MAX_HORIZON_HOURS:
                    ctx.add("orders", "error", "ORDER_TOO_FAR", f"Order {rid}: due date {d.isoformat()} is more than {MAX_HORIZON_HOURS} h ({MAX_HORIZON_HOURS // 24} days) after the plan start.",
                            f"أمر {rid}: تاريخ التسليم {d.isoformat()} أبعد من {MAX_HORIZON_HOURS} ساعة ({MAX_HORIZON_HOURS // 24} يومًا) من بداية الخطة.", rid, i, "due_date")
                    due_hr = None
                elif due_hr > horizon_i:
                    ctx.add("orders", "warning", "DUE_BEYOND_HORIZON", f"Order {rid}: due date is after the {horizon_i} h plan, so it may be scheduled late in the plan.",
                            f"أمر {rid}: ميعاد التسليم بعد مدة الخطة ({horizon_i} ساعة).", rid, i, "due_date")
        if mold is not None and qty is not None:
            hours = math.ceil(qty / mold.cavities) * mold.cycle_time_sec / 3600.0
            if hours > MAX_HORIZON_HOURS:
                ctx.add("orders", "error", "RUN_TOO_LONG", f"Order {rid} needs {_g(round(hours, 1))} h of press time, more than {MAX_HORIZON_HOURS} h.",
                        f"أمر {rid} يحتاج {_g(round(hours, 1))} ساعة تشغيل، أكثر من {MAX_HORIZON_HOURS} ساعة.", rid, i, "quantity_pcs")
            elif due_hr is not None and hours > due_hr:
                ctx.add("orders", "warning", "IMPOSSIBLE_DEADLINE", f"Order {rid} needs {_g(round(hours, 1))} h of press time but is due in {_g(round(due_hr, 1))} h.",
                        f"أمر {rid} يحتاج {_g(round(hours, 1))} ساعة تشغيل لكن ميعاده بعد {_g(round(due_hr, 1))} ساعة.", rid, i, "quantity_pcs")
        if ctx.row_has_error("orders", i) or None in (oid, mold, resin, color, qty, weight, due_hr, export, disc, price, penalty):
            continue
        if resin not in used_resins:
            used_resins.append(resin)  # type: ignore[arg-type]
        demand_kg[resin] = demand_kg.get(resin, 0.0) + float(qty) * float(weight) / 1000.0  # type: ignore[arg-type,index]
        orders.append(
            ProductionOrder(
                order_id=oid,  # type: ignore[arg-type]
                customer=_s(_get(row, "customer"), 80, "Customer"),
                sku_name=_s(_get(row, "sku_name"), 80, oid),  # type: ignore[arg-type]
                mold_id=mold.mold_id,  # type: ignore[union-attr]
                resin_code=resin,  # type: ignore[arg-type]
                color=color,  # type: ignore[arg-type]
                quantity_pcs=int(qty),  # type: ignore[arg-type]
                part_weight_g=float(weight),  # type: ignore[arg-type]
                due_hr=due_hr,  # type: ignore[arg-type]
                late_penalty_per_hr=float(penalty),  # type: ignore[arg-type]
                is_export=bool(export),
                container_group_id=container or None,
                unit_selling_price=float(price),  # type: ignore[arg-type]
                discount_pct=float(disc),  # type: ignore[arg-type]
            )
        )
    if not order_rows:
        ctx.add("orders", "error", "NO_ORDERS", "Add at least one work order.", "أضف أمر شغل واحدًا على الأقل.")

    # ---- Counts / build --------------------------------------------------------------------
    counts = {"presses": len(press_rows), "molds": len(mold_rows), "orders": len(order_rows)}
    dataset = None
    out_config = None
    if not ctx.has_error:
        stock = {s.resin_code: s for s in demo_dataset().resins}
        resins = []
        for c in used_resins:
            row = stock[c].model_copy(deep=True) if c in stock else ResinStock(resin_code=c, **EXTRA_RESIN_STOCK.get(c, _FALLBACK_STOCK))  # type: ignore[arg-type]
            need = math.ceil(1.25 * demand_kg.get(c, 0.0) + 2 * inc_k)
            row.virgin_available_kg = float(max(row.virgin_available_kg, need))
            resins.append(row)
        if resins:
            ctx.add("molds", "info", "RESIN_STOCK_ASSUMED", "Resin stock assumed sufficient for these orders; edit it later in Plant Data.",
                    "تم افتراض أن رصيد الخامات يكفي لهذه الأوامر؛ عدّله لاحقًا من بيانات المصنع.", None, None, "resin", step=3)
        dataset = PlantDataset(name=name, presses=list(presses.values()), molds=list(molds.values()), resins=resins, orders=orders, workers=[])
        tariff_v = tariff if tariff is not None else config.energy_tariff_per_kwh
        physics = config.physics.model_copy(
            update={
                "horizon_hrs": horizon_i,
                "peak_start_hr": int(peak_s) if peak_s is not None else DEFAULT_PEAK_START,
                "peak_end_hr": int(peak_e) if peak_e is not None else DEFAULT_PEAK_END,
                "peak_tariff_multiplier": mult if mult is not None else 1.4,
                "light_to_dark_purge_mins": int(l2d_m),
                "light_to_dark_purge_kg": float(l2d_k),
                "dark_to_light_purge_mins": int(d2l_m),
                "dark_to_light_purge_kg": float(d2l_k),
                "incompatible_resin_purge_mins": int(inc_m),
                "incompatible_resin_purge_kg": float(inc_k),
                "energy_tariff_per_kwh": tariff_v,
            }
        )
        PlantPhysicsConfig.model_validate(physics.model_dump())
        out_config = config.model_copy(
            update={
                "currency": currency,
                "fx_egp_per_sar": fx_cfg,
                "energy_tariff_per_kwh": tariff_v,
                "avoid_peak_tariff_hrs": avoid_peak,
                "physics": physics,
            }
        )
        # core validator: map to wizard steps, dedupe what we already reported
        have = {(i["code"], i["row_id"]) for i in ctx.issues}
        skip = {"MOLD_UNKNOWN_PRESS", "ORDER_NO_COMPATIBLE_PRESS", "DUPLICATE_PRESS_ID", "DUPLICATE_MOLD_ID", "DUPLICATE_RESIN_CODE", "DUPLICATE_ORDER_ID", "ORDER_UNKNOWN_MOLD"}
        for iss in validate_plant_data(dataset, out_config).issues:
            if iss.code in skip or (iss.code, iss.entity_id) in have:
                continue
            section = ETYPE_SECTION.get(iss.entity_type, "plant")
            ar = CORE_AR.get(iss.code, "ملاحظة من فحص البيانات على {e}: راجع هذا البند.").format(e=iss.entity_id or "")
            ctx.add(section, iss.severity, iss.code, iss.message, ar, iss.entity_id, None, None)
        if ctx.has_error:
            dataset = out_config = None

    errors = [i for i in ctx.issues if i["severity"] == "error"]
    warnings = [i for i in ctx.issues if i["severity"] != "error"]
    return {
        "ok": not errors,
        "errors": errors,
        "warnings": warnings,
        "counts": counts,
        "plan_start": start.isoformat(),
        "dataset": dataset.model_dump(mode="json") if dataset is not None and not errors else None,
        "config": out_config.model_dump(mode="json") if out_config is not None and not errors else None,
    }


def seen_press_ids(press_rows: list[Any]) -> set[str]:
    return {str(_get(p, "press_id") or "").strip().upper() for p in press_rows}
