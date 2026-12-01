import type { Issue, Lang, RiskAlert, RiskCategory, SolveResult, ValidationReport } from "./types";

/**
 * "Needs your attention" items for the Today screen.
 * Built only from data the plan already returns (risk radar alerts + plant data checks):
 * one item per kind of problem, most urgent first, each with exactly one action.
 */

export type AttentionUrgency = "today" | "week" | "watch";
export type AttentionAction = "people" | "schedule" | "ask" | "molds" | "plantData";

export interface AttentionItem {
  key: string;
  urgency: AttentionUrgency;
  title: string;
  detail: string;
  /** Money at risk in the result currency (0 when none). */
  exposure: number;
  action: AttentionAction;
  /** Prompt for the Ask drawer when action === "ask". */
  prompt?: string;
}

const URGENCY_RANK: Record<AttentionUrgency, number> = { today: 0, week: 1, watch: 2 };

const ALERT_URGENCY: Record<RiskAlert["severity"], AttentionUrgency> = {
  critical: "today",
  elevated: "week",
  watch: "watch",
};

const ACTION_BY_CATEGORY: Record<RiskCategory, AttentionAction> = {
  workforce_fragility: "people",
  late_export: "schedule",
  press_bottleneck: "schedule",
  mold_shot_limit: "molds",
  resin_stockout: "ask",
  warehouse_congestion: "ask",
};

function titleFor(cat: RiskCategory, n: number, ar: boolean): string {
  switch (cat) {
    case "workforce_fragility":
      return ar ? "ورديات ينقصها عمال" : "Some shifts are short of people";
    case "late_export":
      return ar
        ? n > 1
          ? `${n} أوامر بلا وقت احتياطي قبل موعد التسليم`
          : "أمر بلا وقت احتياطي قبل موعد التسليم"
        : n > 1
          ? `${n} orders have no spare time before their due time`
          : "An order has no spare time before its due time";
    case "press_bottleneck":
      return ar ? "ماكينة محمّلة فوق طاقتها" : "A press is overloaded";
    case "mold_shot_limit":
      return ar ? "قالب قرب موعد الصيانة" : "A mold is due for maintenance";
    case "resin_stockout":
      return ar ? "خامة قد تنفد هذا الأسبوع" : "A resin may run out this week";
    case "warehouse_congestion":
      return ar ? "حاوية تصدير تنتظر في المخزن" : "An export container is waiting in the warehouse";
  }
}

function listIds(ids: string[], max = 4): string {
  const shown = ids.slice(0, max).join(", ");
  return ids.length > max ? `${shown} +${ids.length - max}` : shown;
}

export function buildAttentionItems(
  result: SolveResult | null | undefined,
  validation: ValidationReport | null | undefined,
  lang: Lang
): AttentionItem[] {
  const ar = lang === "ar";
  const items: AttentionItem[] = [];

  const alerts = result?.risk_radar?.alerts ?? [];
  const byCat = new Map<RiskCategory, RiskAlert[]>();
  for (const a of alerts) {
    const list = byCat.get(a.category) ?? [];
    list.push(a);
    byCat.set(a.category, list);
  }

  for (const [cat, list] of byCat) {
    const sorted = [...list].sort(
      (a, b) =>
        URGENCY_RANK[ALERT_URGENCY[a.severity]] - URGENCY_RANK[ALERT_URGENCY[b.severity]] ||
        b.financial_exposure - a.financial_exposure
    );
    const top = sorted[0];
    const exposure = list.reduce((s, a) => s + (a.financial_exposure || 0), 0);
    const detail =
      list.length > 1 && (cat === "late_export" || cat === "press_bottleneck")
        ? listIds(sorted.map((a) => a.entity_id))
        : ar
          ? top.title_ar
          : top.title_en;
    items.push({
      key: `risk-${cat}`,
      urgency: ALERT_URGENCY[top.severity],
      title: titleFor(cat, list.length, ar),
      detail,
      exposure,
      action: ACTION_BY_CATEGORY[cat],
      prompt: ar ? top.suggested_prompt_ar : top.suggested_prompt_en,
    });
  }

  // Plant data checks that the plan itself does not already flag.
  const issues: Issue[] = (validation?.issues ?? []).filter((i) => i.severity !== "info");
  const moldIssues = issues.filter((i) => i.code.startsWith("MOLD_PM"));
  if (moldIssues.length > 0 && !byCat.has("mold_shot_limit")) {
    const ids = moldIssues.map((i) => i.entity_id).filter((x): x is string => Boolean(x));
    items.push({
      key: "check-mold-pm",
      urgency: moldIssues.some((i) => i.severity === "error") ? "today" : "week",
      title: titleFor("mold_shot_limit", ids.length, ar),
      detail: ar ? listIds(ids) : moldIssues.length === 1 ? moldIssues[0].message : listIds(ids),
      exposure: 0,
      action: "molds",
    });
  }
  const otherIssues = issues.filter((i) => !i.code.startsWith("MOLD_PM"));
  if (otherIssues.length > 0) {
    const first = otherIssues[0];
    items.push({
      key: "check-plant-data",
      urgency: otherIssues.some((i) => i.severity === "error") ? "today" : "week",
      title: ar
        ? `${otherIssues.length} ملاحظة في بيانات المصنع`
        : otherIssues.length > 1
          ? `${otherIssues.length} things to check in plant data`
          : "One thing to check in plant data",
      detail: ar ? (first.entity_id ?? first.code) : first.message,
      exposure: 0,
      action: "plantData",
    });
  }

  return items.sort(
    (a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || b.exposure - a.exposure
  );
}
