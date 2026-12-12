import type { AttentionItem } from "./attention";
import type { Lang, SolveResult } from "./types";

/**
 * One calm overall status for the plan, matched to the worst open item on Today.
 * A plan can be solved and still need someone's attention, so "solved" alone is never shown as all-good.
 */
export type PlanHealthTone = "good" | "watch" | "week" | "today" | "review";

export interface PlanHealth {
  tone: PlanHealthTone;
  label: string;
}

export function planHealth(result: SolveResult | null | undefined, items: AttentionItem[], lang: Lang): PlanHealth {
  const ar = lang === "ar";
  const solved = result ? result.status === "OPTIMAL" || result.status === "FEASIBLE" : false;
  if (!solved) return { tone: "review", label: ar ? "الخطة تحتاج مراجعة" : "Plan needs review" };
  const today = items.filter((i) => i.urgency === "today").length;
  const week = items.filter((i) => i.urgency === "week").length;
  if (today > 0) {
    return {
      tone: "today",
      label: ar
        ? today > 1
          ? `${today} أمور تحتاجك اليوم`
          : "أمر واحد يحتاجك اليوم"
        : today > 1
          ? `${today} things need you today`
          : "1 thing needs you today",
    };
  }
  if (week > 0) {
    return {
      tone: "week",
      label: ar
        ? week > 1
          ? `${week} أمور تحتاج متابعة هذا الأسبوع`
          : "أمر واحد يحتاج متابعة هذا الأسبوع"
        : week > 1
          ? `${week} things to handle this week`
          : "1 thing to handle this week",
    };
  }
  if (items.length > 0) return { tone: "watch", label: ar ? "الخطة تسير في موعدها، مع أمور للمراقبة" : "On track, a few things to watch" };
  return { tone: "good", label: ar ? "الخطة تسير في موعدها" : "Plan is on track" };
}

export const PLAN_HEALTH_TEXT: Record<PlanHealthTone, string> = {
  good: "text-emerald-300",
  watch: "text-sky-200",
  week: "text-sky-200",
  today: "text-amber-200",
  review: "text-amber-200",
};

export const PLAN_HEALTH_DOT: Record<PlanHealthTone, string> = {
  good: "bg-emerald-400",
  watch: "bg-slate-400",
  week: "bg-sky-400",
  today: "bg-amber-400",
  review: "bg-amber-400",
};
