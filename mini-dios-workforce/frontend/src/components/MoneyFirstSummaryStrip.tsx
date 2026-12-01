"use client";

import React, { useState } from "react";
import { ChevronDown } from "lucide-react";
import { convertCurrency, formatMoney, formatNumber } from "@/lib/format";
import { COPY } from "@/lib/i18n";
import { formatSavingsPct, headlineSavings } from "@/lib/savings";
import { useApp } from "@/lib/store";
import type { SolveResult } from "@/lib/types";

/** On-time export share derived from optimized jobs; falls back to OTIF KPI when no export jobs exist. */
export function computeOnTimeExportPct(result: SolveResult): number {
  const jobs = result.optimized.jobs ?? [];
  const exportJobs = jobs.filter((j) => j.is_export);
  if (exportJobs.length === 0) return result.optimized.kpis.otif_pct;
  const ok = exportJobs.filter((j) => j.scheduled && j.tardiness_hrs <= 0.01).length;
  return (ok / exportJobs.length) * 100;
}

export function MoneyFirstSummaryStrip() {
  const { lang, currency, result } = useApp();
  const t = COPY[lang];
  const [showBreakdown, setShowBreakdown] = useState(false);
  if (!result) return null;

  const money = (amt: number) =>
    formatMoney(convertCurrency(amt, result.currency, currency, result.fx_egp_per_sar), currency);

  const fin = result.financials;
  const savings = headlineSavings(result);
  const weekly = savings.weekly;
  const annual = savings.annual;
  const weeks = savings.annualWeeks;
  const money2 = (amt: number) => {
    const v = convertCurrency(amt, result.currency, currency, result.fx_egp_per_sar);
    return `${currency} ${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)}`;
  };
  const sb = fin?.savings_breakdown;
  const revenueGain = fin ? fin.optimized.recognized_revenue - fin.baseline.recognized_revenue : 0;
  const breakdownRows = sb
    ? [
        { key: "labor", label: t.sbLabor, value: sb.labor_and_overtime_saved ?? 0 },
        { key: "energy", label: t.sbEnergy, value: sb.energy_and_operating_saved },
        { key: "purge", label: t.sbPurge, value: sb.purge_scrap_saved },
        { key: "resin", label: t.sbResin, value: sb.regrind_blend_savings },
        { key: "wip", label: t.sbWip, value: sb.wip_holding_saved },
        { key: "penalties", label: t.sbPenalties, value: sb.avoided_late_penalties },
        { key: "revenue", label: t.sbRevenue, value: revenueGain },
      ].filter((r) => Math.abs(r.value) >= 0.005)
    : [];
  const purgeKg = result.scorecard.purge_scrap_kg_saved;
  const onTime = computeOnTimeExportPct(result);



  const cardCls = "min-w-0 rounded-xl border border-slate-800 bg-[#0f1629] px-3.5 py-3";
  const labelCls = "text-[11px] font-medium text-slate-400";
  const numCls = "mt-1 break-words text-lg font-extrabold sm:text-xl";
  const capCls = "mt-0.5 text-[10px] text-slate-500";

  return (
    <section data-testid="money-first-strip" className="min-w-0 space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className={cardCls} data-testid="mf-weekly-savings">
          <div className={labelCls}>{t.mfWeeklySavings}</div>
          <div dir="ltr" className={`${numCls} text-emerald-300 text-start`}>
            {money(weekly)}
          </div>
          <div className={capCls}>{t.mfVsBaseline}</div>
          {currency === "EGP" && (
            <div dir="ltr" className="mt-0.5 text-start text-[10px] text-slate-500">
              1 SAR = {result.fx_egp_per_sar} EGP
            </div>
          )}
        </div>

        <div className={cardCls} data-testid="mf-annual-savings">
          <div className={labelCls}>{t.mfAnnualSavings}</div>
          <div dir="ltr" className={`${numCls} text-white text-start`}>
            {annual != null ? money(annual) : "—"}
          </div>
          <div className={capCls}>
            {weeks != null ? (
              <>
                <span dir="ltr">× {weeks}</span> {t.mfOperatingWeeks} · {t.mfIndicative}
              </>
            ) : (
              t.mfIndicative
            )}
          </div>
        </div>

        <div className={cardCls} data-testid="mf-purge-saved">
          <div className={labelCls}>{t.mfPurgeSaved}</div>
          <div dir="ltr" className={`${numCls} text-cyan-300 text-start`}>
            {formatNumber(purgeKg, 1)} kg
          </div>
          <div className={capCls}>{t.mfVsBaseline}</div>
        </div>

        <div className={cardCls} data-testid="mf-ontime-export" title={t.mfOnTimeExportTip}>
          <div className={labelCls}>{t.mfOnTimeExport}</div>
          <div dir="ltr" className={`${numCls} text-amber-200 text-start`}>
            {onTime.toFixed(0)}%
          </div>
          <div className={capCls}>{t.mfVsBaseline}</div>
        </div>
      </div>

      {fin?.savings_breakdown && (
        <div className="min-w-0">
          <button
            type="button"
            data-testid="mf-breakdown-toggle"
            aria-expanded={showBreakdown}
            onClick={() => setShowBreakdown((v) => !v)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-emerald-300 hover:text-emerald-200 md:min-h-[32px]"
          >
            <ChevronDown className={`h-4 w-4 shrink-0 transition ${showBreakdown ? "rotate-180" : ""}`} />
            <span>{showBreakdown ? t.sbHide : t.sbShow}</span>
          </button>
          {showBreakdown && (
            <div data-testid="mf-breakdown" className="mt-2 max-w-xl rounded-xl border border-slate-800 bg-[#0f1629] p-3.5">
              <div className="mb-2 text-xs font-bold text-slate-200">{t.sbTitle}</div>
              <ul className="space-y-1.5 text-xs">
                {breakdownRows.map((row) => (
                  <li key={row.key} className="flex min-w-0 items-center justify-between gap-3">
                    <span className="min-w-0 text-slate-400">{row.label}</span>
                    <span
                      dir="ltr"
                      className={`shrink-0 font-mono font-semibold ${row.value >= 0 ? "text-emerald-300" : "text-rose-300"}`}
                    >
                      {row.value >= 0 ? "+" : "\u2212"}
                      {money2(Math.abs(row.value))}
                    </span>
                  </li>
                ))}
                <li className="flex min-w-0 items-center justify-between gap-3 border-t border-slate-800 pt-2 font-bold">
                  <span className="min-w-0 text-slate-200">{t.sbTotal}</span>
                  <span dir="ltr" data-testid="mf-breakdown-total" className="shrink-0 font-mono text-emerald-300">
                    {money2(weekly)}
                  </span>
                </li>
              </ul>
              <div className="mt-2 text-[11px] text-slate-500">
                <span dir="ltr">{formatSavingsPct(savings.pct)}</span> {t.sbOfCost}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
