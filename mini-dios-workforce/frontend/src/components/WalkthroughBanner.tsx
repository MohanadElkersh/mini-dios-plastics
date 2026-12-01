"use client";

import React from "react";
import { Compass, Factory } from "lucide-react";
import { COPY } from "@/lib/i18n";
import { useApp } from "@/lib/store";

export function WalkthroughBanner() {
  const { lang, startNewProject, enterWalkthrough, loading } = useApp();
  const t = COPY[lang];
  return (
    <div
      data-testid="walkthrough-banner"
      className="border-b border-amber-500/30 bg-gradient-to-r from-amber-500/15 via-slate-900/80 to-slate-900/80 px-3.5 py-2.5 sm:px-6 print:hidden"
    >
      <div className="mx-auto flex w-full max-w-[1440px] min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex min-w-0 items-start gap-2 text-xs font-semibold text-amber-100">
          <Compass className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <span className="min-w-0 break-words">{t.wtBannerText}</span>
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <button
            type="button"
            data-testid="walkthrough-create-project"
            onClick={startNewProject}
            className="inline-flex min-h-[44px] min-w-0 items-center justify-center gap-2 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-cyan-400 sm:min-h-[36px]"
          >
            <Factory className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{t.wtCreateBtn}</span>
          </button>
          <button
            type="button"
            data-testid="walkthrough-reset"
            disabled={loading}
            onClick={() => void enterWalkthrough()}
            className="min-h-[36px] text-[11px] font-semibold text-slate-400 underline hover:text-white disabled:opacity-50"
          >
            {t.wtReset}
          </button>
        </div>
      </div>
    </div>
  );
}
