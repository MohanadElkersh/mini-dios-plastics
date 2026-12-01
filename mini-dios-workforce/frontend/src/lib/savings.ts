import type { SolveResult } from "./types";

/**
 * Single source for the headline "savings vs. first-come-first-served" figure.
 *
 * The headline is the P&L `total_weekly_savings` (operating-cost savings incl. labour
 * & overtime, plus any extra recognized revenue). `scorecard.cash_savings` is only the
 * production-cost subset (no labour), so it must never be shown as the headline.
 */
export interface HeadlineSavings {
  weekly: number;
  annual: number | null;
  annualWeeks: number | null;
  /** Savings as a share of the first-come-first-served weekly operating cost. Positive = saving. */
  pct: number;
}

export function headlineSavings(result: SolveResult): HeadlineSavings {
  const fin = result.financials;
  if (fin) {
    const baseCost = fin.baseline?.total_operating_cost ?? 0;
    return {
      weekly: fin.total_weekly_savings,
      annual: fin.annual_projected_savings ?? null,
      annualWeeks: fin.annual_operating_weeks ?? null,
      pct: baseCost > 1e-6 ? (fin.total_weekly_savings / baseCost) * 100 : 0,
    };
  }
  return {
    weekly: result.scorecard.cash_savings,
    annual: null,
    annualWeeks: null,
    pct: result.scorecard.cash_savings_pct,
  };
}

/** "+1.9%" for a saving, "−1.9%" for a loss. One sign rule everywhere. */
export function formatSavingsPct(pct: number): string {
  const sign = pct >= 0 ? "+" : "−";
  return `${sign}${Math.abs(pct).toFixed(1)}%`;
}
