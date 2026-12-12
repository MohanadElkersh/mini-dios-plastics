"use client";

import React from "react";
import { Sliders } from "lucide-react";
import { useApp } from "@/lib/store";

/**
 * Shift priorities (weights) and labor rules. They are plant settings, set once and rarely changed,
 * so they live in the plant settings panel rather than above the weekly roster on People.
 */
export function ShiftRulesPanel() {
  const { lang, config, updateWorkforceConfig } = useApp();
  const isAr = lang === "ar";
  const wfCfg = config.workforce;
  const setHasPendingEdits = (_pending: boolean) => {
    // The plan-out-of-date banner picks up the change; nothing else to track here.
  };

  const handleWeightSlider = (key: "w_labor_cost" | "w_coverage" | "w_fairness", val: number) => {
    const clamped = Math.max(0, Math.min(100, val));
    const next = { ...wfCfg, [key]: clamped };
    if (next.w_labor_cost + next.w_coverage + next.w_fairness === 0) {
      next[key] = 5;
    }
    updateWorkforceConfig({ [key]: next[key] });
  };

  return (
  <div data-testid="shift-rules-panel" className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <Sliders className="h-4 w-4 text-cyan-400" />
        <h3 className="text-sm font-bold text-white">
          {isAr ? "أولويات الورديات وقواعد العمل" : "Shift priorities and labor rules"}
        </h3>
      </div>
      <span className="text-xs text-slate-400">
        {isAr ? "تُطبَّق عند تحديث الخطة" : "Used the next time you update the plan"}
      </span>
    </div>

    {/* 3 Live Sliders */}
    <div className="grid gap-4">
      <div>
        <div className="mb-1 flex items-center justify-between text-xs">
          <span className="text-slate-300">
            {isAr ? "تكلفة العمالة والإضافي" : "Labor & Overtime Cost"}
          </span>
          <span className="font-mono font-bold text-cyan-300">{wfCfg.w_labor_cost}</span>
        </div>
        <div className="py-1.5 md:py-0">
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            data-testid="slider-wf-cost"
            value={wfCfg.w_labor_cost}
            onChange={(e) => handleWeightSlider("w_labor_cost", Number(e.target.value))}
            className="dios-slider w-full"
          />
        </div>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between text-xs">
          <span className="text-slate-300">
            {isAr ? "تغطية الورديات" : "Shift Coverage"}
          </span>
          <span className="font-mono font-bold text-emerald-300">{wfCfg.w_coverage}</span>
        </div>
        <div className="py-1.5 md:py-0">
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            data-testid="slider-wf-coverage"
            value={wfCfg.w_coverage}
            onChange={(e) => handleWeightSlider("w_coverage", Number(e.target.value))}
            className="dios-slider w-full"
          />
        </div>
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between text-xs">
          <span className="text-slate-300">
            {isAr ? "عدالة وتفضيلات العمال" : "Worker Fairness"}
          </span>
          <span className="font-mono font-bold text-amber-300">{wfCfg.w_fairness}</span>
        </div>
        <div className="py-1.5 md:py-0">
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            data-testid="slider-wf-fairness"
            value={wfCfg.w_fairness}
            onChange={(e) => handleWeightSlider("w_fairness", Number(e.target.value))}
            className="dios-slider w-full"
          />
        </div>
      </div>
    </div>

    {/* Numeric Physics Inputs */}
    <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-slate-800/80 pt-3.5">
      <label className="flex items-center gap-2 text-xs text-slate-300">
        <span>{isAr ? "مكابس لكل مشغل:" : "Presses / Operator:"}</span>
        <input
          type="number"
          min={1}
          max={4}
          data-testid="input-presses-per-operator"
          value={wfCfg.presses_per_operator}
          onChange={(e) => {
            const v = Math.max(1, Math.min(4, Math.round(Number(e.target.value) || 1)));
            updateWorkforceConfig({ presses_per_operator: v });
            setHasPendingEdits(true);
          }}
          dir="ltr"
          className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-center font-mono text-xs font-bold text-cyan-300 focus:border-cyan-500 focus:outline-none"
        />
      </label>

      <label className="flex items-center gap-2 text-xs text-slate-300">
        <span>{isAr ? "الحد الأدنى للراحة (ساعة):" : "Min Rest Hours:"}</span>
        <input
          type="number"
          min={0}
          max={16}
          data-testid="input-min-rest-hours"
          value={wfCfg.min_rest_hours}
          onChange={(e) => {
            const v = Math.max(0, Math.min(16, Math.round(Number(e.target.value) || 0)));
            updateWorkforceConfig({ min_rest_hours: v });
            setHasPendingEdits(true);
          }}
          dir="ltr"
          className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-center font-mono text-xs font-bold text-emerald-300 focus:border-emerald-500 focus:outline-none"
        />
      </label>

      <label className="flex items-center gap-2 text-xs text-slate-300">
        <span>{isAr ? "أيام راحة متتالية:" : "Min Days Off:"}</span>
        <select
          data-testid="select-min-days-off"
          value={wfCfg.min_consecutive_days_off}
          onChange={(e) => {
            updateWorkforceConfig({ min_consecutive_days_off: Number(e.target.value) });
            setHasPendingEdits(true);
          }}
          className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs font-bold text-amber-300 focus:border-amber-500 focus:outline-none"
        >
          <option value={1}>1</option>
          <option value={2}>2</option>
        </select>
      </label>
    </div>
  </div>
  );
}
