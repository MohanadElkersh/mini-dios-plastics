"use client";

import React from "react";
import { AlertTriangle, X } from "lucide-react";
import { COPY } from "@/lib/i18n";
import { useApp } from "@/lib/store";
import type { SolveResult } from "@/lib/types";

/** Returns the localized text of the first replan warning, or null. */
export function getReplanWarningText(result: SolveResult | null | undefined, lang: "en" | "ar"): string | null {
  const w = result?.replan_warnings?.[0];
  if (!w) return null;
  return (lang === "ar" ? w.message_ar : w.message_en) || null;
}

/**
 * Sticky amber alert shown when a re-plan could not keep already-run jobs in place.
 * Dismissible per run_id; re-appears automatically on the next run that has a warning.
 */
export function ReplanWarningBanner({
  resultOverride,
  testId = "replan-locks-dropped-banner",
}: {
  resultOverride?: SolveResult | null;
  testId?: string;
}) {
  const { lang, result: ctxResult, dismissedReplanRuns, dismissReplanWarning } = useApp();
  const t = COPY[lang];
  const result = resultOverride ?? ctxResult;
  const text = getReplanWarningText(result, lang);
  if (!result || !text) return null;
  const dismissed = dismissedReplanRuns.includes(result.run_id);
  if (dismissed) return null;

  return (
    <div
      role="alert"
      data-testid={testId}
      className="flex min-w-0 items-start gap-2.5 rounded-xl border border-amber-500/50 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-100 shadow-lg shadow-amber-950/20 print:hidden"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
      <div className="min-w-0 flex-1">
        <div className="font-bold text-amber-200">{t.replanBannerTitle}</div>
        <p className="mt-0.5 break-words leading-relaxed">{text}</p>
      </div>
      <button
        type="button"
        data-testid={`${testId}-dismiss`}
        aria-label={t.replanDismiss}
        onClick={() => dismissReplanWarning(result.run_id)}
        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-amber-200 hover:bg-amber-500/20 hover:text-white md:min-h-[28px] md:min-w-[28px]"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
