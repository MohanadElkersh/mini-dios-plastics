import type {
  PilotWizardRequest,
  WizardChangeoverForm,
  WizardData,
  WizardMoldForm,
  WizardOrderForm,
  WizardPressForm,
} from "./types";

export const WIZARD_RESINS = ["PP", "HDPE", "LDPE", "PET", "ABS", "PVC"] as const;
export const WIZARD_COLORS = ["Natural", "White", "Yellow", "Blue", "Red", "Black"] as const;
export const WIZARD_ID_RE = /^[A-Za-z0-9_-]{1,32}$/;

function isoDate(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function nextSundayIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return isoDate(d);
}

export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return isoDate(dt);
}

export function parseIso(iso: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d);
  const chk = new Date(ms);
  if (chk.getUTCFullYear() !== y || chk.getUTCMonth() !== m - 1 || chk.getUTCDate() !== d) return null;
  return ms;
}

export function defaultWizardData(): WizardData {
  return {
    plant: {
      name: "",
      currency: "SAR",
      fx: "13",
      planStart: nextSundayIso(),
      horizon: "168",
      shiftsPerDay: "3",
      shiftHours: "8",
      weeklyOff: [],
      tariff: "0.32",
      peakStart: "13",
      peakEnd: "17",
      peakMult: "1.4",
      avoidPeak: false,
    },
    presses: [],
    molds: [],
    changeover: {
      l2dMins: "25",
      l2dKg: "4",
      d2lMins: "135",
      d2lKg: "32",
      incMins: "180",
      incKg: "48",
    },
    orders: [],
  };
}

export function emptyPress(): WizardPressForm {
  return { id: "", name: "", tonnage: "", cost: "", energy: "45", hotRunner: true, maint: [] };
}

export function emptyMold(): WizardMoldForm {
  return {
    id: "",
    name: "",
    reqTonnage: "",
    cavities: "",
    cycle: "",
    hotRunner: false,
    changeover: "90",
    compatible: [],
    resin: "PP",
    masterbatch: "",
    shots: "0",
    pmInterval: "500000",
    pmHours: "4",
  };
}

export function emptyOrder(planStart: string): WizardOrderForm {
  return {
    id: "",
    customer: "",
    moldId: "",
    resin: "PP",
    color: "Natural",
    qty: "",
    weight: "",
    dueDate: parseIso(planStart) ? addDaysIso(planStart, 5) : "",
    dueHour: "0",
    isExport: false,
    buffer: "0",
    container: "",
    price: "",
    discount: "",
    penalty: "",
  };
}

/** Sample plant from the build spec. Clearly sample values: 2 presses, 3 molds, 4 orders. */
export function sampleWizardData(): WizardData {
  const planStart = nextSundayIso();
  const due = (days: number) => addDaysIso(planStart, days);
  const base = defaultWizardData();
  return {
    plant: { ...base.plant, name: "Sample Plant", currency: "SAR", planStart, weeklyOff: [] },
    presses: [
      { id: "P-01", name: "", tonnage: "250", cost: "160", energy: "38", hotRunner: true, maint: [] },
      { id: "P-02", name: "", tonnage: "450", cost: "220", energy: "60", hotRunner: true, maint: [{ start: "120", end: "128" }] },
    ],
    molds: [
      { id: "M-CAP", name: "", reqTonnage: "150", cavities: "24", cycle: "8", hotRunner: true, changeover: "60", compatible: ["P-01", "P-02"], resin: "HDPE", masterbatch: "", shots: "120000", pmInterval: "1000000", pmHours: "4" },
      { id: "M-TUB", name: "", reqTonnage: "200", cavities: "4", cycle: "10", hotRunner: true, changeover: "90", compatible: ["P-01", "P-02"], resin: "PP", masterbatch: "", shots: "50000", pmInterval: "500000", pmHours: "4" },
      { id: "M-PAIL", name: "", reqTonnage: "320", cavities: "1", cycle: "32", hotRunner: false, changeover: "120", compatible: ["P-02"], resin: "PP", masterbatch: "", shots: "20000", pmInterval: "300000", pmHours: "6" },
    ],
    changeover: base.changeover,
    orders: [
      { id: "SO-001", customer: "", moldId: "M-CAP", resin: "HDPE", color: "Natural", qty: "150000", weight: "2.6", dueDate: due(3), dueHour: "0", isExport: false, buffer: "0", container: "", price: "0.03", discount: "", penalty: "" },
      { id: "SO-002", customer: "", moldId: "M-CAP", resin: "HDPE", color: "Blue", qty: "100000", weight: "2.6", dueDate: due(5), dueHour: "0", isExport: false, buffer: "0", container: "", price: "0.03", discount: "", penalty: "" },
      { id: "SO-003", customer: "", moldId: "M-TUB", resin: "PP", color: "Black", qty: "40000", weight: "18", dueDate: due(4), dueHour: "0", isExport: true, buffer: "0", container: "CNT-SOK-01", price: "0.12", discount: "", penalty: "500" },
      { id: "SO-004", customer: "", moldId: "M-PAIL", resin: "PP", color: "White", qty: "6000", weight: "280", dueDate: due(6), dueHour: "6", isExport: false, buffer: "0", container: "", price: "4.50", discount: "", penalty: "" },
    ],
  };
}

export function num(s: string | undefined | null): number | null {
  if (s === undefined || s === null) return null;
  const t = String(s).trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function optNum(s: string): number | undefined {
  const n = num(s);
  return n === null ? undefined : n;
}

export function runHours(o: WizardOrderForm, m: WizardMoldForm | undefined): number | null {
  const qty = num(o.qty);
  const cav = num(m?.cavities);
  const cyc = num(m?.cycle);
  if (!qty || !cav || !cyc || qty <= 0 || cav <= 0 || cyc <= 0) return null;
  return (Math.ceil(qty / cav) * cyc) / 3600;
}

export function buildWizardRequest(d: WizardData): PilotWizardRequest {
  const p = d.plant;
  const c: WizardChangeoverForm = d.changeover;
  return {
    plant: {
      name: p.name.trim(),
      currency: p.currency,
      fx_egp_per_sar: num(p.fx),
      plan_start: p.planStart || undefined,
      horizon_hrs: num(p.horizon),
      shifts_per_day: num(p.shiftsPerDay),
      shift_hours: num(p.shiftHours),
      weekly_off_days: p.weeklyOff,
      base_tariff_per_kwh: num(p.tariff),
      peak_start_hr: num(p.peakStart),
      peak_end_hr: num(p.peakEnd),
      peak_tariff_multiplier: num(p.peakMult),
      avoid_peak_tariff_hrs: p.avoidPeak,
    },
    presses: d.presses.map((r) => ({
      press_id: r.id.trim(),
      name: r.name.trim() || undefined,
      tonnage_t: num(r.tonnage),
      hourly_cost: num(r.cost),
      energy_kwh_per_hr: optNum(r.energy),
      supports_hot_runner: r.hotRunner,
      status: "active",
      maintenance: r.maint.map((w) => ({ start_hr: num(w.start), end_hr: num(w.end) })),
    })),
    molds: d.molds.map((r) => ({
      mold_id: r.id.trim(),
      name: r.name.trim() || undefined,
      required_tonnage_t: num(r.reqTonnage),
      cavities: num(r.cavities),
      cycle_time_s: num(r.cycle),
      is_hot_runner: r.hotRunner,
      changeover_min: optNum(r.changeover),
      compatible_presses: r.compatible,
      default_resin: r.resin || undefined,
      masterbatch_code: r.masterbatch.trim() || undefined,
      current_shots: optNum(r.shots),
      pm_interval_shots: optNum(r.pmInterval),
      pm_duration_h: optNum(r.pmHours),
    })),
    changeover: {
      light_to_dark_purge_mins: num(c.l2dMins),
      light_to_dark_purge_kg: num(c.l2dKg),
      dark_to_light_purge_mins: num(c.d2lMins),
      dark_to_light_purge_kg: num(c.d2lKg),
      incompatible_resin_purge_mins: num(c.incMins),
      incompatible_resin_purge_kg: num(c.incKg),
    },
    orders: d.orders.map((r) => ({
      order_id: r.id.trim(),
      customer: r.customer.trim() || undefined,
      mold_id: r.moldId,
      resin: r.resin,
      color: r.color,
      quantity_pcs: num(r.qty),
      part_weight_g: num(r.weight),
      due_date: r.dueDate,
      due_hour: optNum(r.dueHour),
      is_export: r.isExport,
      export_buffer_hrs: optNum(r.buffer),
      container_id: r.container.trim() || undefined,
      unit_price: optNum(r.price),
      discount_pct: optNum(r.discount),
      late_penalty_per_hr: optNum(r.penalty),
    })),
  };
}

// --------------------------------------------------------------------------------------------
// Instant client-side checks (the server remains the authority on Review)
// --------------------------------------------------------------------------------------------
export type WizardSection = "plant" | "presses" | "molds" | "changeover" | "orders";

export interface ClientIssue {
  step: 1 | 2 | 3 | 4 | 5;
  section: WizardSection;
  row: number | null;
  field: string | null;
  severity: "error" | "warning";
  /** i18n key suffix; message is COPY[lang]["wizv" + code] with {param} placeholders. */
  code: string;
  params?: Record<string, string | number>;
}

export function validateWizardClient(d: WizardData): ClientIssue[] {
  const out: ClientIssue[] = [];
  const add = (
    step: ClientIssue["step"],
    section: WizardSection,
    row: number | null,
    field: string | null,
    severity: "error" | "warning",
    code: string,
    params?: Record<string, string | number>
  ) => out.push({ step, section, row, field, severity, code, params });

  const rangeCheck = (
    step: ClientIssue["step"],
    section: WizardSection,
    row: number | null,
    field: string,
    raw: string,
    min: number,
    max: number,
    opts?: { int?: boolean; required?: boolean; warnMin?: number; warnMax?: number; minExclusive?: boolean }
  ): number | null => {
    const required = opts?.required ?? true;
    const n = num(raw);
    if (n === null) {
      if (required || raw.trim() !== "") add(step, section, row, field, "error", "Required");
      return null;
    }
    if (opts?.int && !Number.isInteger(n)) {
      add(step, section, row, field, "error", "Int", { min, max });
      return n;
    }
    if (n < min || n > max || (opts?.minExclusive && n <= min)) {
      add(step, section, row, field, "error", "Range", { min, max });
      return n;
    }
    if ((opts?.warnMin !== undefined && n < opts.warnMin) || (opts?.warnMax !== undefined && n > opts.warnMax)) {
      add(step, section, row, field, "warning", "Unusual", { min: opts?.warnMin ?? min, max: opts?.warnMax ?? max });
    }
    return n;
  };

  const idCheck = (
    step: ClientIssue["step"],
    section: WizardSection,
    ids: string[],
    index: number
  ) => {
    const id = ids[index].trim();
    if (!id) {
      add(step, section, index, "id", "error", "Required");
    } else if (!WIZARD_ID_RE.test(id)) {
      add(step, section, index, "id", "error", "BadId");
    } else if (ids.findIndex((x) => x.trim().toLowerCase() === id.toLowerCase()) !== index) {
      add(step, section, index, "id", "error", "DupId");
    }
  };

  // ---- Step 1: plant
  const p = d.plant;
  if (!p.name.trim()) add(1, "plant", null, "name", "error", "Required");
  else if (p.name.trim().length > 60) add(1, "plant", null, "name", "error", "NameLong");
  const fx = p.currency === "EGP" ? rangeCheck(1, "plant", null, "fx", p.fx, 5, 100) : 1;
  if (!parseIso(p.planStart)) add(1, "plant", null, "planStart", "error", "BadDate");
  rangeCheck(1, "plant", null, "horizon", p.horizon, 24, 336, { int: true });
  rangeCheck(1, "plant", null, "shiftsPerDay", p.shiftsPerDay, 1, 4, { int: true });
  rangeCheck(1, "plant", null, "shiftHours", p.shiftHours, 4, 12);
  const tariff = num(p.tariff);
  if (tariff === null || tariff <= 0) add(1, "plant", null, "tariff", "error", "Required");
  else if (fx && tariff / fx > 20) add(1, "plant", null, "tariff", "error", "Range", { min: 0, max: 20 });
  else if (fx && tariff / fx > 1) add(1, "plant", null, "tariff", "warning", "TariffHigh");
  else if (fx && tariff / fx < 0.05) add(1, "plant", null, "tariff", "warning", "TariffLow");
  const ps = rangeCheck(1, "plant", null, "peakStart", p.peakStart, 0, 23, { int: true });
  const pe = rangeCheck(1, "plant", null, "peakEnd", p.peakEnd, 1, 24, { int: true });
  if (ps !== null && pe !== null && pe <= ps) add(1, "plant", null, "peakEnd", "error", "PeakOrder");
  rangeCheck(1, "plant", null, "peakMult", p.peakMult, 1, 5, { warnMax: 2.5 });

  // ---- Step 2: presses
  if (d.presses.length === 0) add(2, "presses", null, null, "error", "NoPresses");
  const pressIds = d.presses.map((r) => r.id);
  const horizon = num(p.horizon) ?? 168;
  // Weekly-off days (calendar weekday, Sun=0) become stop time on every press inside the horizon.
  const startDow = (() => {
    const ms = parseIso(p.planStart);
    return ms === null ? 0 : new Date(ms).getUTCDay();
  })();
  let offHours = 0;
  for (let k = 0; k * 24 < horizon; k++) {
    if (p.weeklyOff.includes((startDow + k) % 7)) offHours += Math.min(24, horizon - k * 24);
  }
  d.presses.forEach((r, i) => {
    idCheck(2, "presses", pressIds, i);
    rangeCheck(2, "presses", i, "tonnage", r.tonnage, 1, 4000, { warnMin: 30, warnMax: 3000 });
    const cost = num(r.cost);
    if (cost === null || cost <= 0) add(2, "presses", i, "cost", "error", "Required");
    else if (fx) {
      const sar = cost / fx;
      if (sar < 60 || sar > 600) add(2, "presses", i, "cost", "warning", "Unusual", { min: 60, max: 600 });
    }
    rangeCheck(2, "presses", i, "energy", r.energy, 0.1, 100000, { required: false, warnMin: 5, warnMax: 250 });
    let down = offHours;
    r.maint.forEach((w, j) => {
      const s = num(w.start);
      const e = num(w.end);
      if (s === null || e === null || s < 0 || e > 336 || e <= s) {
        add(2, "presses", i, `maint${j}`, "error", "MaintWindow");
      } else {
        down += e - s;
      }
    });
    if (down > 0.3 * horizon) add(2, "presses", i, "maint", "warning", "Downtime");
  });

  // ---- Step 3: molds
  if (d.molds.length === 0) add(3, "molds", null, null, "error", "NoMolds");
  const moldIds = d.molds.map((r) => r.id);
  d.molds.forEach((r, i) => {
    idCheck(3, "molds", moldIds, i);
    const req = rangeCheck(3, "molds", i, "reqTonnage", r.reqTonnage, 0.1, 4000);
    rangeCheck(3, "molds", i, "cavities", r.cavities, 1, 256, { int: true, warnMax: 128 });
    rangeCheck(3, "molds", i, "cycle", r.cycle, 1, 600, { warnMin: 3, warnMax: 180 });
    rangeCheck(3, "molds", i, "changeover", r.changeover, 15, 480, { int: true, warnMin: 20 });
    rangeCheck(3, "molds", i, "shots", r.shots, 0, 1e9, { required: false, int: true });
    rangeCheck(3, "molds", i, "pmInterval", r.pmInterval, 1, 1e9, { required: false, int: true });
    rangeCheck(3, "molds", i, "pmHours", r.pmHours, 0.1, 72, { required: false });
    const unknown = r.compatible.filter((c) => !pressIds.some((x) => x.trim() === c));
    if (unknown.length > 0) add(3, "molds", i, "compatible", "error", "UnknownPress", { ids: unknown.join(", ") });
    if (req !== null && d.presses.length > 0) {
      const cands = (r.compatible.length > 0
        ? d.presses.filter((x) => r.compatible.includes(x.id.trim()))
        : d.presses
      ).filter((x) => !r.hotRunner || x.hotRunner);
      const maxT = Math.max(0, ...cands.map((x) => num(x.tonnage) ?? 0));
      if (cands.length === 0 || req > maxT) {
        add(3, "molds", i, "reqTonnage", "error", r.hotRunner && cands.length === 0 ? "NoHotRunner" : "NoClamp", { max: maxT });
      } else {
        const under = r.compatible.filter((c) => {
          const pr = d.presses.find((x) => x.id.trim() === c);
          return pr && (num(pr.tonnage) ?? 0) < req;
        });
        if (under.length > 0) add(3, "molds", i, "compatible", "warning", "UnderTonnage", { ids: under.join(", ") });
      }
    }
    const shots = num(r.shots);
    const pmI = num(r.pmInterval);
    if (shots !== null && pmI && shots >= 0.95 * pmI) add(3, "molds", i, "shots", "warning", "PmDue");
  });

  // ---- Step 4: changeover
  const c = d.changeover;
  const l2dM = rangeCheck(4, "changeover", null, "l2dMins", c.l2dMins, 0, 240);
  const l2dK = rangeCheck(4, "changeover", null, "l2dKg", c.l2dKg, 0, 200);
  const d2lM = rangeCheck(4, "changeover", null, "d2lMins", c.d2lMins, 0, 480);
  const d2lK = rangeCheck(4, "changeover", null, "d2lKg", c.d2lKg, 0, 300);
  const incM = rangeCheck(4, "changeover", null, "incMins", c.incMins, 0, 600);
  rangeCheck(4, "changeover", null, "incKg", c.incKg, 0, 500);
  if (l2dM !== null && d2lM !== null && d2lM < l2dM) add(4, "changeover", null, "d2lMins", "error", "PurgeOrder");
  if (l2dK !== null && d2lK !== null && d2lK < l2dK) add(4, "changeover", null, "d2lKg", "error", "PurgeOrder");
  if (d2lM !== null && d2lM >= (l2dM ?? 0) && d2lM < 60) add(4, "changeover", null, "d2lMins", "warning", "D2lLow");
  if (d2lK !== null && d2lK >= (l2dK ?? 0) && d2lK < 10) add(4, "changeover", null, "d2lKg", "warning", "D2lLow");
  if (d2lM !== null && incM !== null && incM < d2lM) add(4, "changeover", null, "incMins", "warning", "IncLow");

  // ---- Step 5: orders
  if (d.orders.length === 0) add(5, "orders", null, null, "error", "NoOrders");
  const orderIds = d.orders.map((r) => r.id);
  const planMs = parseIso(p.planStart);
  d.orders.forEach((r, i) => {
    idCheck(5, "orders", orderIds, i);
    const mold = d.molds.find((m) => m.id.trim() === r.moldId && r.moldId !== "");
    if (!r.moldId || !mold) add(5, "orders", i, "moldId", "error", "UnknownMold");
    if (!(WIZARD_RESINS as readonly string[]).includes(r.resin)) add(5, "orders", i, "resin", "error", "Required");
    if (!(WIZARD_COLORS as readonly string[]).includes(r.color)) add(5, "orders", i, "color", "error", "Required");
    rangeCheck(5, "orders", i, "qty", r.qty, 1, 10000000, { int: true });
    rangeCheck(5, "orders", i, "weight", r.weight, 0.1, 5000);
    rangeCheck(5, "orders", i, "dueHour", r.dueHour, 0, 24, { required: false });
    rangeCheck(5, "orders", i, "buffer", r.buffer, 0, 72, { required: false });
    rangeCheck(5, "orders", i, "discount", r.discount, 0, 100, { required: false });
    const dueMs = parseIso(r.dueDate);
    if (dueMs === null) add(5, "orders", i, "dueDate", "error", "BadDate");
    if (r.isExport && !r.container.trim()) add(5, "orders", i, "container", "warning", "NoContainer");
    if (dueMs !== null && planMs !== null) {
      const days = Math.round((dueMs - planMs) / 86400000);
      const dueHr = days * 24 + (num(r.dueHour) ?? 24) - (r.isExport ? num(r.buffer) ?? 0 : 0);
      if (dueHr <= 0) add(5, "orders", i, "dueDate", "warning", "Overdue");
      else if (dueHr > 336) add(5, "orders", i, "dueDate", "error", "DueFar");
      else if (dueHr > horizon) add(5, "orders", i, "dueDate", "warning", "BeyondHorizon");
      const rh = runHours(r, mold);
      if (rh !== null && rh > 336) add(5, "orders", i, "qty", "error", "RunTooLong", { h: rh.toFixed(0) });
      else if (rh !== null && dueHr > 0 && rh > dueHr) {
        add(5, "orders", i, "dueDate", "warning", "Impossible", { h: rh.toFixed(1), due: dueHr });
      }
    }
  });

  return out;
}

export function stepHasErrors(issues: ClientIssue[], step: number): boolean {
  return issues.some((i) => i.step === step && i.severity === "error");
}

/** First step (1-5) that has blocking errors, or null when all five steps are clean. */
export function firstIncompleteStep(issues: ClientIssue[]): number | null {
  for (let s = 1; s <= 5; s++) if (stepHasErrors(issues, s)) return s;
  return null;
}
