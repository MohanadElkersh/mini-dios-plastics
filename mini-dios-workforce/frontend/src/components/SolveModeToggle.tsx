"use client";

import React from "react";
import { Gauge, Timer } from "lucide-react";
import { COPY } from "@/lib/i18n";
import { useApp } from "@/lib/store";
import type { SolveMode } from "@/lib/types";

/** Compact segmented toggle for the tiered CP-SAT solve budget (Deep Optimal 25s / Fast Demo 5s). */
export function SolveModeToggle({ testId = "solve-mode-toggle" }: { testId?: string }) {
  const { lang, solveMode, setSolveMode, loading } = useApp();
  const t = COPY[lang];

  const options: { id: SolveMode; label: string; icon: React.ReactNode }[] = [
    { id: "deep_optimal", label: t.solveModeDeep, icon: <Gauge className="h-3.5 w-3.5 shrink-0" /> },
    { id: "fast", label: t.solveModeFast, icon: <Timer className="h-3.5 w-3.5 shrink-0" /> },
  ];

  return (
    <div
      data-testid={testId}
      role="radiogroup"
      aria-label={t.solveModeLabel}
      className="inline-flex max-w-full items-center rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-[11px] font-semibold"
    >
      {options.map((opt) => {
        const active = solveMode === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            data-testid={`${testId}-${opt.id}`}
            disabled={loading}
            onClick={() => setSolveMode(opt.id)}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-md px-2.5 py-1 transition disabled:opacity-60 md:min-h-0 ${
              active ? "bg-cyan-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {opt.icon}
            <span className="whitespace-nowrap">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
