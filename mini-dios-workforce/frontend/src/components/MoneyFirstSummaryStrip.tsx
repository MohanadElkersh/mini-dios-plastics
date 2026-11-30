"use client";

import React from "react";
import { FileText, MessageCircle } from "lucide-react";
import { convertCurrency, formatMoney, formatNumber } from "@/lib/format";
import { COPY } from "@/lib/i18n";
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
  const { lang, currency, result, setWhatsappModalOpen, triggerExecutivePdfPrint } = useApp();
  const t = COPY[lang];
  if (!result) return null;

  const money = (amt: number) =>
    formatMoney(convertCurrency(amt, result.currency, currency, result.fx_egp_per_sar), currency);

  const fin = result.financials;
  const weekly = fin?.total_weekly_savings ?? result.scorecard.cash_savings;
  const annual = fin?.annual_projected_savings;
  const weeks = fin?.annual_operating_weeks;
  const purgeKg = result.scorecard.purge_scrap_kg_saved;
  const onTime = computeOnTimeExportPct(result);

  const handlePdf = () => {
    triggerExecutivePdfPrint("brief_owner");
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
  };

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

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="mf-whatsapp-dispatch"
          onClick={() => setWhatsappModalOpen(true)}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20 sm:flex-none md:min-h-[36px]"
        >
          <MessageCircle className="h-4 w-4 shrink-0" />
          <span>{t.mfWhatsappDispatch}</span>
        </button>
        <button
          type="button"
          data-testid="mf-download-pdf"
          onClick={handlePdf}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 sm:flex-none md:min-h-[36px]"
        >
          <FileText className="h-4 w-4 shrink-0" />
          <span>{t.mfDownloadPdf}</span>
        </button>
      </div>
    </section>
  );
}
