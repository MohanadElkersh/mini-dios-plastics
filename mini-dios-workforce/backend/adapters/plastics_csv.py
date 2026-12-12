"""Plastics plant CSV import: bilingual templates, tolerant parsing, validation and dataset building.

All plastics vocabulary (resins, colors, press/mold/order columns, aliases, tonnage rules) lives here.
Stdlib `csv` only. Deterministic: no randomness, no wall clock except the documented default plan start.
"""
from __future__ import annotations

import csv
import io
import math
import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable, Optional

from adapters.plastics import CAVITY_PRESSURE_BAR, required_clamp_tons
from core.ontology import (
    MAX_HORIZON_HOURS,
    Mold,
    PlantDataset,
    PressMachine,
    ProductionOrder,
    SolverConfig,
    press_ineligibility_reason,
    validate_plant_data,
)
from core.seed import default_config, demo_dataset

MAX_CSV_BYTES = 256 * 1024
MAX_ROWS = {"presses": 30, "molds": 100, "orders": 150}
FILES = ("presses", "molds", "orders")
FILE_AR = {"presses": "المكابس", "molds": "القوالب", "orders": "أوامر التشغيل", "general": "عام"}
DEFAULT_MOLD_CLASS = "POLYOLEFIN_GENERAL"
DEFAULT_PRESS_ENERGY_KWH = 45.0
DEFAULT_PRESS_COST_SAR = 180.0
DEFAULT_LATE_PENALTY_SAR = 300.0


class CsvTooLargeError(ValueError):
    """A submitted CSV exceeds MAX_CSV_BYTES."""


# --------------------------------------------------------------------------------------------
# Column definitions: key -> (English label, Arabic label, required)
# --------------------------------------------------------------------------------------------
COLUMNS: dict[str, list[tuple[str, str, str, bool]]] = {
    "presses": [
        ("press_id", "Press ID", "رقم المكبس", True),
        ("press_name", "Press Name", "اسم المكبس", False),
        ("process_type", "Process", "نوع التشغيل", False),
        ("clamp_tonnage_t", "Clamp Force (t)", "قوة القفل (طن)", True),
        ("supports_hot_runner", "Hot Runner", "يدعم القنوات الساخنة", False),
        ("energy_kwh_per_hr", "Energy (kWh/h)", "الكهرباء (ك.و.س/ساعة)", False),
        ("operating_cost_per_hr", "Operating Cost per Hour", "تكلفة التشغيل للساعة", False),
        ("status", "Status", "الحالة", False),
    ],
    "molds": [
        ("mold_id", "Mold ID", "رقم القالب", True),
        ("mold_name", "Mold Name", "اسم القالب", False),
        ("compatible_presses", "Compatible Presses", "المكابس المناسبة", False),
        ("cavities", "Cavities", "عدد التجاويف", True),
        ("cycle_time_s", "Cycle Time (s)", "زمن الدورة (ث)", True),
        ("is_hot_runner", "Hot Runner", "قنوات ساخنة", False),
        ("required_clamp_t", "Required Clamp Force (t)", "قوة القفل المطلوبة (طن)", True),
        ("projected_area_cm2", "Projected Area per Cavity (cm²)", "المساحة المسقطة للتجويف (سم²)", False),
        ("mold_class", "Mold Class", "فئة القالب", False),
        ("changeover_min", "Mold Change (min)", "زمن تغيير القالب (دقيقة)", False),
        ("current_shots", "Current Shots", "عدد الحقنات الحالي", False),
        ("pm_interval_shots", "PM Interval (shots)", "الصيانة كل (حقنة)", False),
        ("pm_duration_h", "PM Duration (h)", "مدة الصيانة (ساعة)", False),
    ],
    "orders": [
        ("order_id", "Order No.", "رقم أمر التشغيل", True),
        ("customer", "Customer", "العميل", False),
        ("sku_name", "Item", "الصنف", False),
        ("mold_id", "Mold ID", "رقم القالب", True),
        ("resin", "Resin", "الخامة", True),
        ("color", "Color", "اللون", True),
        ("quantity_pcs", "Quantity (pcs)", "الكمية (قطعة)", True),
        ("part_weight_g", "Part Weight (g)", "وزن القطعة (غرام)", True),
        ("due_date", "Due Date", "تاريخ التسليم", True),
        ("max_regrind_pct", "Max Regrind %", "أقصى نسبة مطحون %", False),
        ("late_penalty_per_hr", "Late Penalty per Hour", "غرامة التأخير للساعة", False),
        ("is_export", "Export", "تصدير", False),
        ("container_id", "Container No.", "رقم الحاوية", False),
        ("unit_price", "Unit Price", "سعر القطعة", False),
        ("discount_pct", "Discount %", "الخصم %", False),
    ],
}

# --------------------------------------------------------------------------------------------
# Bilingual messages (EN, AR)
# --------------------------------------------------------------------------------------------
MSG: dict[str, tuple[str, str]] = {
    "CSV_MISSING_COL": ('Column "{column}" is missing from {file}.', 'العمود "{column}" غير موجود في ملف {file_ar}.'),
    "CSV_REQUIRED": ('Row {row}: "{column}" is empty.', 'سطر {row}: خانة "{column}" فارغة.'),
    "CSV_NUMBER": (
        'Row {row}: "{value}" in "{column}" is not a valid number.',
        'سطر {row}: القيمة "{value}" في "{column}" ليست رقمًا صحيحًا.',
    ),
    "CSV_RANGE": (
        "Row {row}: {column} = {value} {unit} is outside the allowed range {min}–{max}.",
        "سطر {row}: {column} = {value} {unit} خارج المدى المسموح {min}–{max}.",
    ),
    "CSV_UNUSUAL": (
        "Row {row}: {column} = {value} {unit} is unusual (typical {min}–{max}). Please confirm.",
        "سطر {row}: {column} = {value} {unit} قيمة غير معتادة (المعتاد {min}–{max}). يُرجى المراجعة.",
    ),
    "CSV_DUP_ID": (
        'Row {row}: ID "{id}" already appears in row {first_row}.',
        'سطر {row}: الرقم "{id}" مكرر (موجود في سطر {first_row}).',
    ),
    "CSV_BAD_ID": (
        'Row {row}: ID "{value}" is not valid. Use 1-32 letters, digits, "-" or "_".',
        'سطر {row}: الرقم "{value}" غير صالح. استخدم من 1 إلى 32 حرفًا أو رقمًا أو "-" أو "_".',
    ),
    "CSV_BAD_ENUM": (
        'Row {row}: "{value}" in "{column}" is not recognised. Allowed: {allowed}.',
        'سطر {row}: القيمة "{value}" في "{column}" غير معروفة. المسموح: {allowed}.',
    ),
    "CSV_BAD_BOOL": (
        'Row {row}: "{value}" in "{column}" must be TRUE/FALSE (or yes/no).',
        'سطر {row}: القيمة "{value}" في "{column}" يجب أن تكون نعم/لا (TRUE/FALSE).',
    ),
    "CSV_BAD_RESIN": (
        'Row {row}: resin "{value}" is not recognised. Allowed: PP, HDPE, LDPE, PET, ABS, PVC.',
        'سطر {row}: الخامة "{value}" غير معروفة. المسموح: PP, HDPE, LDPE, PET, ABS, PVC.',
    ),
    "CSV_BAD_COLOR": (
        'Row {row}: color "{value}" is not supported. Allowed: Natural, White, Yellow, Blue, Red, Black.',
        'سطر {row}: اللون "{value}" غير مدعوم. المسموح: طبيعي، أبيض، أصفر، أزرق، أحمر، أسود.',
    ),
    "CSV_BAD_DATE": (
        'Row {row}: date "{value}" is not readable. Use YYYY-MM-DD or DD/MM/YYYY.',
        'سطر {row}: التاريخ "{value}" غير مقروء. استخدم YYYY-MM-DD أو DD/MM/YYYY.',
    ),
    "CSV_TOO_MANY_ROWS": (
        "{file} has {count} rows; the pilot limit is {max}.",
        "يحتوي ملف {file_ar} على {count} سطرًا، والحد الأقصى للتجربة {max}.",
    ),
    "CSV_EMPTY": ("{file} has no data rows.", "ملف {file_ar} لا يحتوي على بيانات."),
    "ORDER_OVERDUE": (
        "Order {order_id}: due date {value} is before the plan start, so it is scheduled as already late.",
        "أمر {order_id}: تاريخ التسليم {value} قبل بداية الخطة، وسيُجدول كأمر متأخر.",
    ),
    "ORDER_TOO_FAR": (
        "Order {order_id}: due date {value} is more than 14 days after the plan start.",
        "أمر {order_id}: تاريخ التسليم {value} أبعد من 14 يومًا من بداية الخطة.",
    ),
    "UNKNOWN_PRESS": (
        'Mold {mold_id}: press "{press_id}" is not in the Presses file.',
        'القالب {mold_id}: المكبس "{press_id}" غير موجود في ملف المكابس.',
    ),
    "UNKNOWN_MOLD": (
        'Order {order_id}: mold "{mold_id}" is not in the Molds file.',
        'أمر {order_id}: القالب "{mold_id}" غير موجود في ملف القوالب.',
    ),
    "MOLD_PRESS_UNDER_TONNAGE": (
        "Mold {mold_id} needs {required} t but press {press_id} gives only {tonnage} t, so it will not run there.",
        "القالب {mold_id} يحتاج قوة قفل {required} طن، وقوة المكبس {press_id} {tonnage} طن فقط، لذا لن يُشغَّل عليه.",
    ),
    "MOLD_HOT_RUNNER": (
        "Mold {mold_id} is hot-runner; press {press_id} has no hot-runner controller.",
        "القالب {mold_id} يعمل بقنوات ساخنة، والمكبس {press_id} لا يدعم القنوات الساخنة.",
    ),
    "MOLD_NO_FIT": (
        "Mold {mold_id} ({required} t) fits none of its listed presses. Largest active press in the plant is {max_tonnage} t.",
        "القالب {mold_id} ({required} طن) لا يناسب أي مكبس من المكابس المحددة له. أكبر مكبس عامل في المصنع {max_tonnage} طن.",
    ),
    "ORDER_NO_PRESS": (
        "Order {order_id} cannot be scheduled: mold {mold_id} fits none of its listed active presses.",
        "تعذّرت جدولة الأمر {order_id}: القالب {mold_id} لا يناسب أي مكبس عامل من المكابس المحددة له.",
    ),
    "AUTO_COMPAT": (
        "Mold {mold_id}: no presses listed, so it was assigned to {press_list} by tonnage. Please confirm.",
        "القالب {mold_id}: لم تُحدَّد له مكابس، فرُبط بـ {press_list} حسب قوة القفل. يُرجى المراجعة.",
    ),
    "RESIN_ASSUMED": (
        "No stock file for {resin}, so default stock and price were used.",
        "لا يوجد رصيد للخامة {resin}، وتم استخدام رصيد وسعر افتراضي.",
    ),
    "RUN_TOO_LONG": (
        "Order {order_id} needs {hours} h of press time, more than the 14-day plan.",
        "أمر {order_id} يحتاج {hours} ساعة تشغيل، أكثر من مدة الخطة (14 يومًا).",
    ),
    "RESIN_ALIAS_LLDPE": ("Row {row}: LLDPE was mapped to LDPE.", "سطر {row}: تم اعتبار LLDPE كـ LDPE."),
    "PLAN_START_BAD": (
        'Plan start "{value}" is not a valid date. Use YYYY-MM-DD.',
        'تاريخ بداية الخطة "{value}" غير صالح. استخدم YYYY-MM-DD.',
    ),
    "VALIDATOR": ("{message}", "ملاحظة من فحص البيانات: {message}"),
}


# --------------------------------------------------------------------------------------------
# Text normalisation
# --------------------------------------------------------------------------------------------
_DIGIT_MAP = {ord(c): str(i) for i, c in enumerate("٠١٢٣٤٥٦٧٨٩")}
_DIGIT_MAP.update({ord(c): str(i) for i, c in enumerate("۰۱۲۳۴۵۶۷۸۹")})
_DIGIT_MAP[ord("٫")] = "."
_DIGIT_MAP[ord("٬")] = ","
_AR_MAP = {ord("أ"): "ا", ord("إ"): "ا", ord("آ"): "ا", ord("ى"): "ي", ord("ـ"): None}


def _digits(text: str) -> str:
    return text.translate(_DIGIT_MAP)


def _norm(text: str) -> str:
    t = unicodedata.normalize("NFKC", text or "")
    t = "".join(ch for ch in t if unicodedata.category(ch) != "Mn")  # drop tashkeel
    t = t.translate(_AR_MAP).casefold().strip()
    return re.sub(r"\s+", " ", t)


_NUM_RE = re.compile(r"^[+-]?(\d+\.?\d*|\.\d+)$")


def _parse_number(raw: str, semicolon: bool) -> Optional[float]:
    s = _digits(raw).replace(" ", "").replace(" ", "").replace("٬", ",")
    if "," in s:
        if semicolon and s.count(",") == 1 and not re.fullmatch(r"[+-]?\d{1,3},\d{3}", s):
            s = s.replace(",", ".")  # European decimal comma
        else:
            s = s.replace(",", "")
    if not _NUM_RE.match(s):
        return None
    try:
        v = float(s)
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def _fmt(v: float) -> str:
    return f"{v:g}"


RESIN_ALIASES: dict[str, str] = {}
for _code, _names in {
    "PP": ["pp", "polypropylene", "pph", "ppc", "pp copo", "بولي بروبلين", "بولي بروبيلين", "بي بي"],
    "HDPE": ["hdpe", "hd", "pe-hd", "high density", "عالي الكثافة", "بولي ايثيلين عالي الكثافة", "اتش دي"],
    "LDPE": ["ldpe", "ld", "pe-ld", "منخفض الكثافة", "بولي ايثيلين منخفض الكثافة"],
    "PET": ["pet", "pete", "polyester", "بت", "بي اي تي"],
    "ABS": ["abs", "اي بي اس"],
    "PVC": ["pvc", "بي في سي", "بولي فينيل كلوريد"],
}.items():
    for _n in _names:
        RESIN_ALIASES[_norm(_n)] = _code
LLDPE_KEY = _norm("lldpe")

COLOR_ALIASES: dict[str, str] = {}
for _code, _names in {
    "Natural": ["natural", "clear", "transparent", "طبيعي", "شفاف", "نيتشرال", "ناتشورال"],
    "White": ["white", "ابيض", "أبيض"],
    "Yellow": ["yellow", "اصفر", "أصفر"],
    "Blue": ["blue", "ازرق", "أزرق"],
    "Red": ["red", "احمر", "أحمر"],
    "Black": ["black", "اسود", "أسود"],
}.items():
    for _n in _names:
        COLOR_ALIASES[_norm(_n)] = _code

PROCESS_ALIASES = {
    **{_norm(k): "Injection" for k in ("injection", "حقن")},
    **{_norm(k): "BlowMolding" for k in ("blowmolding", "blow molding", "blow", "نفخ")},
    **{_norm(k): "Extrusion" for k in ("extrusion", "بثق")},
}
STATUS_ALIASES = {
    **{_norm(k): "active" for k in ("active", "يعمل", "تعمل", "عامل", "شغالة", "شغال", "شغاله")},
    **{_norm(k): "down" for k in ("down", "معطل", "معطلة", "متوقف", "عطلانة", "عطلان", "عطلانه", "متوقفة", "متوقفه")},
    **{_norm(k): "maintenance" for k in ("maintenance", "صيانة", "صيانه")},
}
_TRUE = {_norm(k) for k in ("true", "yes", "y", "1", "نعم", "صح")}
_FALSE = {_norm(k) for k in ("false", "no", "n", "0", "لا")}
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")


# --------------------------------------------------------------------------------------------
# Issue collection
# --------------------------------------------------------------------------------------------
@dataclass
class _Ctx:
    issues: list[dict[str, Any]] = field(default_factory=list)
    bad_rows: dict[str, set[int]] = field(default_factory=lambda: {f: set() for f in FILES})
    totals: dict[str, int] = field(default_factory=lambda: {f: 0 for f in FILES})
    semicolon: bool = False

    def add(
        self,
        severity: str,
        code: str,
        file: str,
        row: Optional[int] = None,
        column: Optional[str] = None,
        **kw: Any,
    ) -> None:
        en, ar = MSG[code]
        kw.setdefault("file", file)
        kw["file_ar"] = FILE_AR.get(file, file)
        if row is not None:
            kw["row"] = row
        if column is not None:
            kw["column"] = column
        self.issues.append(
            {
                "file": file,
                "row": row,
                "column": column,
                "code": code,
                "severity": severity,
                "message_en": en.format(**kw),
                "message_ar": ar.format(**kw),
            }
        )
        if severity == "error" and row is not None and file in self.bad_rows:
            self.bad_rows[file].add(row)


# --------------------------------------------------------------------------------------------
# CSV reading
# --------------------------------------------------------------------------------------------
# Earlier template headers (older files people already filled in) still parse.
LEGACY_AR_HEADERS: dict[str, dict[str, tuple[str, ...]]] = {
    "presses": {
        "press_id": ("رقم الماكينة",),
        "press_name": ("اسم الماكينة",),
        "supports_hot_runner": ("هوت رنر",),
    },
    "molds": {
        "mold_id": ("رقم الإسطمبة",),
        "mold_name": ("اسم الإسطمبة",),
        "compatible_presses": ("الماكينات المناسبة",),
        "cavities": ("عدد العيون",),
        "is_hot_runner": ("هوت رنر",),
        "projected_area_cm2": ("المساحة المسقطة للعين (سم²)",),
        "mold_class": ("فئة الإسطمبة",),
        "changeover_min": ("تغيير الإسطمبة (دقيقة)",),
        "current_shots": ("عدد الطلقات الحالي",),
        "pm_interval_shots": ("الصيانة كل (طلقة)",),
    },
    "orders": {
        "order_id": ("رقم أمر الشغل",),
        "mold_id": ("رقم الإسطمبة",),
        "part_weight_g": ("وزن القطعة (جم)",),
        "max_regrind_pct": ("أقصى نسبة كسر %",),
    },
}


def _header_aliases(file: str) -> dict[str, str]:
    out: dict[str, str] = {}
    legacy = LEGACY_AR_HEADERS.get(file, {})
    for key, en, ar, _req in COLUMNS[file]:
        for alias in (key, en, ar, f"{en} / {ar}"):
            out.setdefault(_norm(alias), key)
        for old_ar in legacy.get(key, ()):
            out.setdefault(_norm(old_ar), key)
            out.setdefault(_norm(f"{en} / {old_ar}"), key)
    return out


def _label(file: str, key: str) -> str:
    for k, en, ar, _ in COLUMNS[file]:
        if k == key:
            return f"{en} / {ar}"
    return key


def _read(text: str, file: str, ctx: _Ctx) -> list[tuple[int, dict[str, str]]]:
    text = (text or "").lstrip("﻿")
    first = next((ln for ln in text.splitlines() if ln.strip()), "")
    ctx.semicolon = first.count(";") > first.count(",")
    reader = csv.reader(io.StringIO(text), delimiter=";" if ctx.semicolon else ",")
    aliases = _header_aliases(file)
    header: Optional[dict[str, int]] = None
    rows: list[tuple[int, dict[str, str]]] = []
    prev_line = 0
    for cells in reader:
        row_no = prev_line + 1
        prev_line = reader.line_num
        if not any(c.strip() for c in cells):
            continue
        if header is None:
            header = {}
            for idx, cell in enumerate(cells):
                key = aliases.get(_norm(cell.lstrip("﻿")))
                if key and key not in header:
                    header[key] = idx
            continue
        rec = {}
        for key, idx in header.items():
            v = cells[idx].strip() if idx < len(cells) else ""
            if len(v) > 1 and v[0] == "'" and v[1] in "=+-@":
                v = v[1:]
            rec[key] = v
        rows.append((row_no, rec))
    if header is None:
        ctx.add("error", "CSV_EMPTY", file)
        return []
    missing = [
        k
        for k, _en, _ar, req in COLUMNS[file]
        if req and k not in header and not (k == "required_clamp_t" and "projected_area_cm2" in header)
    ]
    for k in missing:
        ctx.add("error", "CSV_MISSING_COL", file, column=_label(file, k))
    if missing:
        return []
    if not rows:
        ctx.add("error", "CSV_EMPTY", file)
        return []
    ctx.totals[file] = len(rows)
    if len(rows) > MAX_ROWS[file]:
        ctx.add("error", "CSV_TOO_MANY_ROWS", file, count=len(rows), max=MAX_ROWS[file])
        for rn, _ in rows[MAX_ROWS[file]:]:
            ctx.bad_rows[file].add(rn)
        rows = rows[: MAX_ROWS[file]]
    return rows


class _RowReader:
    """Typed cell access for one row; records issues and flags failure through `ok`."""

    def __init__(self, ctx: _Ctx, file: str, row: int, rec: dict[str, str]):
        self.ctx, self.file, self.row, self.rec = ctx, file, row, rec

    def raw(self, key: str) -> str:
        return self.rec.get(key, "").strip()

    def text(self, key: str, default: str = "", max_len: int = 0) -> str:
        v = self.raw(key)
        if not v:
            return default
        return v[:max_len] if max_len else v

    def required_text(self, key: str) -> Optional[str]:
        v = self.raw(key)
        if not v:
            self.ctx.add("error", "CSV_REQUIRED", self.file, self.row, _label(self.file, key))
            return None
        return v

    def num(
        self,
        key: str,
        lo: float,
        hi: float,
        unit: str = "",
        required: bool = False,
        default: Optional[float] = None,
        integer: bool = False,
        soft: Optional[tuple[float, float]] = None,
        soft_hi_only: Optional[float] = None,
        lo_exclusive: bool = False,
    ) -> Optional[float]:
        col = _label(self.file, key)
        raw = self.raw(key)
        if not raw:
            if required:
                self.ctx.add("error", "CSV_REQUIRED", self.file, self.row, col)
                return None
            return default
        v = _parse_number(raw, self.ctx.semicolon)
        if v is None or (integer and abs(v - round(v)) > 1e-9):
            self.ctx.add("error", "CSV_NUMBER", self.file, self.row, col, value=raw)
            return None
        if integer:
            v = float(round(v))
        if v < lo or v > hi or (lo_exclusive and v <= lo):
            self.ctx.add("error", "CSV_RANGE", self.file, self.row, col, value=_fmt(v), unit=unit, min=_fmt(lo), max=_fmt(hi))
            return None
        if soft and (v < soft[0] or v > soft[1]):
            self.ctx.add("warning", "CSV_UNUSUAL", self.file, self.row, col, value=_fmt(v), unit=unit, min=_fmt(soft[0]), max=_fmt(soft[1]))
        if soft_hi_only is not None and v > soft_hi_only:
            self.ctx.add("warning", "CSV_UNUSUAL", self.file, self.row, col, value=_fmt(v), unit=unit, min=_fmt(lo), max=_fmt(soft_hi_only))
        return v

    def boolean(self, key: str, default: bool) -> Optional[bool]:
        raw = self.raw(key)
        if not raw:
            return default
        n = _norm(_digits(raw))
        if n in _TRUE:
            return True
        if n in _FALSE:
            return False
        self.ctx.add("error", "CSV_BAD_BOOL", self.file, self.row, _label(self.file, key), value=raw)
        return None

    def enum(self, key: str, table: dict[str, str], default: str, allowed: str) -> Optional[str]:
        raw = self.raw(key)
        if not raw:
            return default
        v = table.get(_norm(raw))
        if v is None:
            self.ctx.add("error", "CSV_BAD_ENUM", self.file, self.row, _label(self.file, key), value=raw, allowed=allowed)
        return v

    def ident(self, key: str, seen: dict[str, int]) -> Optional[str]:
        raw = self.required_text(key)
        if raw is None:
            return None
        if not ID_RE.match(raw):
            self.ctx.add("error", "CSV_BAD_ID", self.file, self.row, _label(self.file, key), value=raw)
            return None
        up = raw.upper()
        if up in seen:
            self.ctx.add("error", "CSV_DUP_ID", self.file, self.row, _label(self.file, key), id=raw, first_row=seen[up])
            return None
        seen[up] = self.row
        return raw


def _parse_date(raw: str) -> Optional[date]:
    s = _digits(raw).strip()
    s = re.split(r"[ T]", s)[0] if re.match(r"^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}[ T]", s) else s
    try:
        m = re.fullmatch(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", s)
        if m:
            return date(int(m[1]), int(m[2]), int(m[3]))
        m = re.fullmatch(r"(\d{1,2})([/.-])(\d{1,2})\2(\d{4})", s)
        if m:  # day first, never month first
            return date(int(m[4]), int(m[3]), int(m[1]))
        if re.fullmatch(r"\d{5}(\.\d+)?", s):
            serial = float(s)
            if 20000 <= serial <= 80000:
                return date(1899, 12, 30) + timedelta(days=int(serial))
    except ValueError:
        return None
    return None


def default_plan_start(today: Optional[date] = None) -> date:
    """Next Sunday on or after today (UTC)."""
    d = today or datetime.now(timezone.utc).date()
    return d + timedelta(days=(6 - d.weekday()) % 7)


def check_sizes(**csvs: str) -> None:
    for name, text in csvs.items():
        if len((text or "").encode("utf-8")) > MAX_CSV_BYTES:
            raise CsvTooLargeError(f"{name} exceeds {MAX_CSV_BYTES // 1024} KB")


# --------------------------------------------------------------------------------------------
# Templates
# --------------------------------------------------------------------------------------------
def _safe_cell(v: str) -> str:
    return "'" + v if v[:1] in ("=", "+", "-", "@") else v


def build_template_csv(kind: str, plan_start: Optional[date] = None) -> bytes:
    """UTF-8 BOM CSV: bilingual header row plus one realistic example row."""
    if kind not in COLUMNS:
        raise KeyError(kind)
    # Day 5 keeps the example inside the default 168 h weekly horizon (no beyond-horizon note).
    due = (plan_start or default_plan_start()) + timedelta(days=5)
    examples = {
        "presses": ["P-07", "Haitian MA3200 320T", "Injection", "320", "TRUE", "52", "210", "active"],
        "molds": ["M-01", "28mm Water Cap 24-cav", "P-07", "24", "9", "TRUE", "150", "", "CLOSURE", "90", "98000", "500000", "5"],
        "orders": [
            "SO-2611-044", "Juhayna Foods", "28mm Water Cap Natural", "M-01", "HDPE", "Natural",
            "210000", "2.6", due.isoformat(), "0", "380", "TRUE", "CNT-SOKHNA-03", "0.030", "0",
        ],
    }
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\r\n")
    w.writerow([_safe_cell(f"{en} / {ar}") for _k, en, ar, _r in COLUMNS[kind]])
    w.writerow([_safe_cell(c) for c in examples[kind]])
    return b"\xef\xbb\xbf" + buf.getvalue().encode("utf-8")


# --------------------------------------------------------------------------------------------
# Import pipeline
# --------------------------------------------------------------------------------------------
@dataclass
class ImportResult:
    report: dict[str, Any]
    dataset: Optional[PlantDataset]
    config: SolverConfig


def build_import(
    presses_csv: str,
    molds_csv: str,
    orders_csv: str,
    plan_start: Optional[str] = None,
    currency: str = "SAR",
    dataset_name: str = "Imported Plant",
    today: Optional[date] = None,
) -> ImportResult:
    check_sizes(presses_csv=presses_csv, molds_csv=molds_csv, orders_csv=orders_csv)
    ctx = _Ctx()
    config = default_config().model_copy(update={"currency": currency})
    fx = config.fx_egp_per_sar if currency == "EGP" else 1.0

    start = default_plan_start(today)
    if plan_start:
        parsed = _parse_date(plan_start)
        if parsed is None:
            ctx.add("error", "PLAN_START_BAD", "general", value=plan_start)
        else:
            start = parsed

    # ---- Presses -------------------------------------------------------------------------
    presses: dict[str, PressMachine] = {}
    seen: dict[str, int] = {}
    for row, rec in _read(presses_csv, "presses", ctx):
        r = _RowReader(ctx, "presses", row, rec)
        pid = r.ident("press_id", seen)
        tonnage = r.num("clamp_tonnage_t", 1, 4000, "t", required=True, integer=True, soft=(30, 3000))
        ptype = r.enum("process_type", PROCESS_ALIASES, "Injection", "Injection, BlowMolding, Extrusion")
        hot = r.boolean("supports_hot_runner", True)
        energy = r.num("energy_kwh_per_hr", 0, 100000, "kWh/h", default=DEFAULT_PRESS_ENERGY_KWH, soft=(5, 250), lo_exclusive=True)
        cost = r.num("operating_cost_per_hr", 0, 10_000_000, "", default=None, lo_exclusive=True)
        status = r.enum("status", STATUS_ALIASES, "active", "active, down, maintenance")
        if row in ctx.bad_rows["presses"] or None in (pid, tonnage, ptype, hot, energy, status):
            continue
        presses[pid.upper()] = PressMachine(
            machine_id=pid,
            name=r.text("press_name", pid, 80),
            process_type=ptype,  # type: ignore[arg-type]
            tonnage=int(tonnage),
            supports_hot_runner=hot,
            hourly_energy_kwh=energy,
            hourly_operating_cost=(cost / fx) if cost is not None else DEFAULT_PRESS_COST_SAR,
            status=status,  # type: ignore[arg-type]
        )

    # ---- Molds ---------------------------------------------------------------------------
    molds: dict[str, Mold] = {}
    seen = {}
    classes = ", ".join(CAVITY_PRESSURE_BAR)
    for row, rec in _read(molds_csv, "molds", ctx):
        r = _RowReader(ctx, "molds", row, rec)
        mid = r.ident("mold_id", seen)
        cav = r.num("cavities", 1, 256, "", required=True, integer=True, soft_hi_only=128)
        cycle = r.num("cycle_time_s", 1, 600, "s", required=True, soft=(3, 180))
        hot = r.boolean("is_hot_runner", False)
        mclass = r.enum("mold_class", {k.lower(): k for k in CAVITY_PRESSURE_BAR}, DEFAULT_MOLD_CLASS, classes)
        area = r.num("projected_area_cm2", 0.1, 20000, "cm²")
        req_raw = r.raw("required_clamp_t")
        req: Optional[float] = None
        if req_raw or area is None:
            req = r.num("required_clamp_t", 0.1, 4000, "t", required=True)
        elif cav is not None and mclass is not None:
            req = float(math.ceil(required_clamp_tons(area, int(cav), mclass) - 1e-9))
            if req > 4000:
                ctx.add("error", "CSV_RANGE", "molds", row, _label("molds", "required_clamp_t"), value=_fmt(req), unit="t", min="0.1", max="4000")
                req = None
        chg = r.num("changeover_min", 15, 480, "min", default=90, integer=True)
        shots = r.num("current_shots", 0, 10**9, "", default=0, integer=True)
        pm_int = r.num("pm_interval_shots", 1, 10**9, "", default=500000, integer=True)
        pm_dur = r.num("pm_duration_h", 0.1, 72, "h", default=4)
        listed = [t.strip() for t in re.split(r"[|]", rec.get("compatible_presses", "")) if t.strip()]
        if row in ctx.bad_rows["molds"] or None in (mid, cav, cycle, hot, mclass, req, chg, shots, pm_int, pm_dur):
            continue
        compat: list[str] = []
        for pid_txt in listed:
            p = presses.get(pid_txt.upper())
            if p is None:
                ctx.add("error", "UNKNOWN_PRESS", "molds", row, _label("molds", "compatible_presses"), mold_id=mid, press_id=pid_txt)
            elif p.machine_id not in compat:
                compat.append(p.machine_id)
        if row in ctx.bad_rows["molds"]:
            continue
        mold = Mold(
            mold_id=mid,
            name=r.text("mold_name", mid, 80),
            compatible_machines=compat,
            cavities=int(cav),
            cycle_time_sec=cycle,
            is_hot_runner=hot,
            base_changeover_mins=int(chg),
            current_shots=int(shots),
            maintenance_interval_shots=int(pm_int),
            pm_duration_hrs=pm_dur,
            required_tonnage=req,
        )
        if not listed:
            auto = [p.machine_id for p in presses.values() if press_ineligibility_reason(mold, p) is None]
            mold.compatible_machines = auto
            if auto:
                ctx.add("warning", "AUTO_COMPAT", "molds", row, _label("molds", "compatible_presses"), mold_id=mid, press_list=", ".join(auto))
        else:
            for pid_c in compat:
                p = presses[pid_c.upper()]
                if p.process_type == "Injection" and p.tonnage < req:
                    ctx.add("warning", "MOLD_PRESS_UNDER_TONNAGE", "molds", row, _label("molds", "required_clamp_t"),
                            mold_id=mid, required=_fmt(req), press_id=p.machine_id, tonnage=p.tonnage)
                if hot and not p.supports_hot_runner:
                    ctx.add("warning", "MOLD_HOT_RUNNER", "molds", row, _label("molds", "is_hot_runner"), mold_id=mid, press_id=p.machine_id)
        fits = [p for p in presses.values() if p.machine_id in mold.compatible_machines and press_ineligibility_reason(mold, p) is None]
        if presses and not fits:
            active = [p.tonnage for p in presses.values() if p.status == "active"]
            ctx.add("warning", "MOLD_NO_FIT", "molds", row, _label("molds", "required_clamp_t"),
                    mold_id=mid, required=_fmt(req), max_tonnage=max(active) if active else 0)
        molds[mid.upper()] = mold

    # ---- Orders --------------------------------------------------------------------------
    orders: list[ProductionOrder] = []
    seen = {}
    used_resins: list[str] = []
    for row, rec in _read(orders_csv, "orders", ctx):
        r = _RowReader(ctx, "orders", row, rec)
        oid = r.ident("order_id", seen)
        mold_txt = r.required_text("mold_id")
        resin_raw = r.required_text("resin")
        color_raw = r.required_text("color")
        qty = r.num("quantity_pcs", 1, 10_000_000, "pcs", required=True, integer=True)
        weight = r.num("part_weight_g", 0.1, 5000, "g", required=True)
        regrind = r.num("max_regrind_pct", 0, 50, "%", default=0)
        penalty = r.num("late_penalty_per_hr", 0, 1e9, "", default=None)
        export = r.boolean("is_export", False)
        price = r.num("unit_price", 0, 1e9, "", default=0)
        disc = r.num("discount_pct", 0, 100, "%", default=0)
        label = oid or f"row {row}"

        resin: Optional[str] = None
        if resin_raw is not None:
            key = _norm(resin_raw)
            resin = RESIN_ALIASES.get(key)
            if key == LLDPE_KEY:
                resin = "LDPE"
                ctx.add("warning", "RESIN_ALIAS_LLDPE", "orders", row, _label("orders", "resin"))
            elif resin is None:
                ctx.add("error", "CSV_BAD_RESIN", "orders", row, _label("orders", "resin"), value=resin_raw)
        color: Optional[str] = None
        if color_raw is not None:
            color = COLOR_ALIASES.get(_norm(color_raw))
            if color is None:
                ctx.add("error", "CSV_BAD_COLOR", "orders", row, _label("orders", "color"), value=color_raw)

        due_hr: Optional[float] = None
        due_raw = r.required_text("due_date")
        if due_raw is not None:
            d = _parse_date(due_raw)
            if d is None:
                ctx.add("error", "CSV_BAD_DATE", "orders", row, _label("orders", "due_date"), value=due_raw)
            else:
                due_hr = float((d - start).days * 24 + 24)
                if due_hr <= 0:
                    due_hr = 1.0
                    ctx.add("warning", "ORDER_OVERDUE", "orders", row, _label("orders", "due_date"), order_id=label, value=d.isoformat())
                elif due_hr > MAX_HORIZON_HOURS:
                    ctx.add("error", "ORDER_TOO_FAR", "orders", row, _label("orders", "due_date"), order_id=label, value=d.isoformat())
                    due_hr = None

        mold: Optional[Mold] = None
        if mold_txt is not None:
            mold = molds.get(mold_txt.upper())
            if mold is None:
                ctx.add("error", "UNKNOWN_MOLD", "orders", row, _label("orders", "mold_id"), order_id=label, mold_id=mold_txt)
            else:
                if not any(
                    p.machine_id in mold.compatible_machines and press_ineligibility_reason(mold, p) is None
                    for p in presses.values()
                ):
                    ctx.add("error", "ORDER_NO_PRESS", "orders", row, _label("orders", "mold_id"), order_id=label, mold_id=mold.mold_id)
                elif qty is not None:
                    hours = math.ceil(qty / mold.cavities) * mold.cycle_time_sec / 3600.0
                    if hours > MAX_HORIZON_HOURS:
                        ctx.add("warning", "RUN_TOO_LONG", "orders", row, _label("orders", "quantity_pcs"), order_id=label, hours=_fmt(round(hours, 1)))

        if row in ctx.bad_rows["orders"] or None in (oid, mold, resin, color, qty, weight, due_hr, regrind, export, price, disc):
            continue
        if resin not in used_resins:
            used_resins.append(resin)
        orders.append(
            ProductionOrder(
                order_id=oid,
                customer=r.text("customer", "Customer", 80),
                sku_name=r.text("sku_name", oid, 80),
                mold_id=mold.mold_id,
                resin_code=resin,  # type: ignore[arg-type]
                color=color,  # type: ignore[arg-type]
                quantity_pcs=int(qty),
                part_weight_g=weight,
                max_regrind_pct=regrind,
                due_hr=due_hr,
                late_penalty_per_hr=(penalty / fx) if penalty is not None else DEFAULT_LATE_PENALTY_SAR,
                is_export=export,
                container_group_id=r.text("container_id", "", 64) or None,
                unit_selling_price=price / fx,
                discount_pct=disc,
            )
        )

    # ---- Resin stock (no resin file: demo defaults for the codes used) ---------------------
    stock = {s.resin_code: s for s in demo_dataset().resins}
    resins = []
    for code in used_resins:
        s = stock.get(code)
        if s is not None:
            resins.append(s.model_copy(deep=True))
            ctx.add("info", "RESIN_ASSUMED", "general", resin=code)
    dataset = PlantDataset(
        name=dataset_name,
        presses=list(presses.values()),
        molds=list(molds.values()),
        resins=resins,
        orders=orders,
        workers=[],
    )

    # ---- Existing plant validator (dedupe codes we already report with row context) -------
    skip = {"MOLD_UNKNOWN_PRESS", "ORDER_NO_COMPATIBLE_PRESS", "DUPLICATE_PRESS_ID", "DUPLICATE_MOLD_ID", "DUPLICATE_RESIN_CODE"}
    etype_file = {"press": "presses", "mold": "molds", "order": "orders"}
    already_error = any(i["severity"] == "error" for i in ctx.issues)
    for iss in validate_plant_data(dataset, config).issues:
        if iss.code in skip:
            continue
        if already_error and iss.code in {"NO_PRESSES", "NO_ORDERS", "NO_RESINS", "NO_ACTIVE_PRESSES"}:
            continue  # consequence of rows already rejected above
        en, ar = MSG["VALIDATOR"]
        ctx.issues.append(
            {
                "file": etype_file.get(iss.entity_type, "general"),
                "row": None,
                "column": None,
                "code": iss.code,
                "severity": iss.severity,
                "message_en": iss.message,
                "message_ar": ar.format(message=iss.message),
            }
        )

    errors = [i for i in ctx.issues if i["severity"] == "error"]
    warnings = [i for i in ctx.issues if i["severity"] != "error"]
    counts = {
        f: {"total": ctx.totals[f], "valid": max(0, ctx.totals[f] - len(ctx.bad_rows[f]))} for f in FILES
    }
    ok = not errors
    return ImportResult(
        report={"ok": ok, "counts": counts, "errors": errors, "warnings": warnings, "plan_start": start.isoformat()},
        dataset=dataset if ok else None,
        config=config,
    )
