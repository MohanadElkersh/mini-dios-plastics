"use client";

import React from "react";
import { Printer, X } from "lucide-react";
import { convertCurrency, formatMoney, formatNumber, formatPlanStamp } from "@/lib/format";
import { getReplanWarningText } from "@/components/ReplanWarningBanner";
import { computeOnTimeExportPct } from "@/components/MoneyFirstSummaryStrip";
import {
  COLOR_LABELS,
  CONSTRAINT_LABELS,
  COPY,
  WORKFORCE_CONSTRAINT_LABELS,
  constraintRowStatus,
  fillTpl,
  type ConstraintRowStatus,
} from "@/lib/i18n";
import { formatSavingsPct, headlineSavings } from "@/lib/savings";
import { uiLabel } from "@/lib/uiLabels";
import { useApp } from "@/lib/store";

export function ExecutivePrintReport() {
  const {
    lang,
    currency,
    dataset,
    config,
    result,
    backtestReport,
    printReportMode,
    setPrintReportMode,
  } = useApp();

  const t = COPY[lang];
  const isAr = lang === "ar";
  const fx = result?.fx_egp_per_sar ?? config.fx_egp_per_sar ?? 13.0;
  const fromCur = result?.currency ?? currency;
  const fmtCur = (amt: number, srcCur = fromCur) =>
    formatMoney(convertCurrency(amt, srcCur, currency, fx), currency);

  if (!result && !backtestReport) return null;

  const opt = result?.optimized;
  const sc = result?.scorecard;
  const fin = result?.financials;
  const radar = result?.risk_radar;
  const wf = result?.workforce;
  const bt = backtestReport?.actual_vs_optimized;
  const weeks = fin?.annual_operating_weeks ?? 50;
  const syncOn = config.container_sync_enabled !== false;
  const noWorkers = (dataset?.workers?.length ?? 0) === 0;
  const proofRows: { code: string; label: string; status: ConstraintRowStatus }[] = result
    ? [
        ...Object.entries(CONSTRAINT_LABELS[lang]).map(([code, label]) => ({
          code,
          label,
          status: constraintRowStatus(result.audit.constraints_verified, code),
        })),
        ...Object.entries(WORKFORCE_CONSTRAINT_LABELS[lang]).map(([code, label]) => ({
          code,
          label,
          status: constraintRowStatus(wf?.constraints_verified, code, noWorkers),
        })),
      ]
    : [];
  const verifiedN = proofRows.filter((p) => p.status === "verified").length;
  const checkedN = proofRows.filter((p) => p.status === "verified" || p.status === "violated").length;
  const statusText: Record<ConstraintRowStatus, string> = {
    verified: t.briefStatusVerified,
    violated: t.briefStatusViolated,
    unchecked: t.briefStatusNotChecked,
    na: t.briefStatusNaNoWorkers,
  };
  const sevText: Record<string, string> = {
    critical: t.briefSevHigh,
    elevated: t.briefSevMedium,
    watch: t.briefSevLow,
  };

  const audienceBadge =
    printReportMode === "brief_manager"
      ? isAr
        ? "درع القرار الهندسي — مدير المصنع والإنتاج"
        : "Plant & Production Manager — Decision Shield"
      : printReportMode === "backtest"
        ? isAr
          ? "إثبات المحاكاة التاريخية لشهر كامل (30 يوماً)"
          : "30-Day Historical Backtest ROI Proof"
        : isAr
          ? "تقرير المالك ورئيس مجلس الإدارة"
          : "Owner & Chairman Executive Brief";

  const reportContent = (
    <div
      dir={isAr ? "rtl" : "ltr"}
      data-testid="executive-print-report-sheet"
      className="exec-brief-sheet mx-auto w-full max-w-4xl bg-white p-6 text-slate-900 sm:p-8 print:max-w-none print:p-0"
      style={{
        fontFamily: isAr
          ? '"IBM Plex Sans Arabic", "Segoe UI", Tahoma, Arial, sans-serif'
          : '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      {/* Header Banner */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
            {t.appTitle}
          </div>
          <h1 className="mt-1 text-xl font-extrabold text-slate-950">
            {dataset?.name || result?.dataset_name || "Delta & Riyadh Polymer Packaging Plant"}
          </h1>
          <p className="mt-0.5 text-xs text-slate-600">{audienceBadge}</p>
        </div>
        <div className="text-end font-mono text-xs text-slate-700">
          <div className="font-bold text-slate-950">
            {isAr ? "العملة النشطة:" : "Currency:"} {currency}
          </div>
          <div>
            {isAr ? "التاريخ:" : "Date:"}{" "}
            <span dir="ltr">
              {result?.created_at
                ? formatPlanStamp(result.created_at, lang)
                : new Date().toISOString().slice(0, 10)}
            </span>
          </div>
          {result && (
            <div>
              {t.briefRunIdLabel}: {result.run_id} ({result.status})
            </div>
          )}
        </div>
      </div>

      {result && getReplanWarningText(result, lang) && (
        <div
          data-testid="print-replan-warning"
          className="mt-3 rounded-lg border border-amber-600 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"
        >
          {t.replanPrintLine}: {getReplanWarningText(result, lang)}
        </div>
      )}

      {/* Money-first KPIs (boardroom brief) */}
      {result && sc && fin && (
        <div data-testid="exec-brief-money-first" className="brief-block mt-4 break-inside-avoid">
          <div className="mb-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-700">
            {t.mfBoardBrief}
          </div>
          <div className="grid grid-cols-4 gap-2">
            <div className="rounded-lg border border-slate-300 bg-slate-50 p-2">
              <div className="text-[10px] font-semibold text-slate-600">{t.mfWeeklySavings}</div>
              <div dir="ltr" className="mt-0.5 font-mono text-sm font-extrabold text-emerald-700">
                {fmtCur(headlineSavings(result).weekly)}
              </div>
            </div>
            <div className="rounded-lg border border-slate-300 bg-slate-50 p-2">
              <div className="text-[10px] font-semibold text-slate-600">{t.mfAnnualSavings}</div>
              <div dir="ltr" className="mt-0.5 font-mono text-sm font-extrabold text-slate-950">
                {fmtCur(fin.annual_projected_savings)}
              </div>
              <div className="text-[9px] text-slate-600">
                <span dir="ltr">&times; {fin.annual_operating_weeks}</span> {t.mfOperatingWeeks} &middot; {t.mfIndicative}
              </div>
            </div>
            <div className="rounded-lg border border-slate-300 bg-slate-50 p-2">
              <div className="text-[10px] font-semibold text-slate-600">{t.mfPurgeSaved}</div>
              <div dir="ltr" className="mt-0.5 font-mono text-sm font-extrabold text-slate-950">
                {sc.purge_scrap_kg_saved.toFixed(1)} kg
              </div>
            </div>
            <div className="rounded-lg border border-slate-300 bg-slate-50 p-2">
              <div className="text-[10px] font-semibold text-slate-600">{t.mfOnTimeExport}</div>
              <div dir="ltr" className="mt-0.5 font-mono text-sm font-extrabold text-slate-950">
                {computeOnTimeExportPct(result).toFixed(0)}%
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Headline KPIs Grid */}
      {result && opt && sc && fin && (
        <div className="brief-block mt-5 break-inside-avoid">
          <h2 className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-700">
            {isAr
              ? "١. المؤشرات المالية والتشغيلية الرئيسية (مقارنةً بطريقتك الحالية)"
              : "1. Headline money and plant figures (vs. your current way)"}
          </h2>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-300 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold text-slate-600">
                {isAr ? "الوفر النقدي الأسبوعي" : "Weekly savings vs. your current way"}
              </div>
              <div dir="ltr" className="mt-1 font-mono text-base font-extrabold text-emerald-700">
                {fmtCur(headlineSavings(result).weekly)}
              </div>
              <div dir="ltr" className="text-[10px] text-slate-600">
                {formatSavingsPct(headlineSavings(result).pct)} {isAr ? "من تكلفة التشغيل" : "of operating cost"}
              </div>
            </div>

            <div className="rounded-lg border border-slate-300 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold text-slate-600">
                {fillTpl(t.briefAnnualProjected, { w: weeks })}
              </div>
              <div dir="ltr" className="mt-1 font-mono text-base font-extrabold text-slate-950">
                {fmtCur(fin.annual_projected_savings)}
              </div>
              <div className="text-[10px] text-slate-600">
                {fillTpl(t.briefCapacityFreed, { h: fin.unlocked_capacity_hours.toFixed(1) })}
              </div>
            </div>

            <div className="rounded-lg border border-slate-300 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold text-slate-600">
                {isAr ? "التسليم في الموعد / كفاءة المكابس" : "On-time delivery / Press OEE"}
              </div>
              <div dir="ltr" className="mt-1 font-mono text-base font-extrabold text-slate-950">
                {opt.kpis.otif_pct.toFixed(0)}% / {opt.kpis.oee_pct.toFixed(1)}%
              </div>
              <div className="text-[10px] text-slate-600">
                {fillTpl(t.briefOnTimeOrders, { n: opt.kpis.on_time_orders, m: opt.kpis.total_orders })}
              </div>
            </div>

            <div className="rounded-lg border border-slate-300 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold text-slate-600">
                {isAr ? "وفر هالك تنظيف الخامات" : "Purge Resin Scrap Saved"}
              </div>
              <div dir="ltr" className="mt-1 font-mono text-base font-extrabold text-slate-950">
                {sc.purge_scrap_kg_saved.toFixed(1)} kg
              </div>
              <div dir="ltr" className="text-[10px] text-slate-600">
                {fillTpl(t.briefOptVsFifo, { a: opt.kpis.purge_scrap_kg.toFixed(1), b: result.baseline.kpis.purge_scrap_kg.toFixed(1) })}
              </div>
            </div>

            <div className="rounded-lg border border-slate-300 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold text-slate-600">
                {isAr ? "إشغال المخزن والسيولة بالحاويات" : "Unfinished stock and container cash"}
              </div>
              <div dir="ltr" className="mt-1 font-mono text-base font-extrabold text-slate-950">
                {(opt.kpis.warehouse_utilization_pct ?? 0).toFixed(0)}% ({fmtCur(opt.kpis.trapped_working_capital ?? 0)})
              </div>
              <div className="text-[10px] text-slate-600">
                {syncOn ? t.briefSyncOnCaption : t.briefSyncOffCaption}
              </div>
            </div>

            <div className="rounded-lg border border-slate-300 bg-slate-50 p-3">
              <div className="text-[11px] font-semibold text-slate-600">
                {isAr ? "تغطية الورديات والامتثال" : "Workforce Shift Coverage"}
              </div>
              <div dir="ltr" className="mt-1 font-mono text-base font-extrabold text-slate-950">
                {(wf?.optimized.kpis.coverage_pct ?? 100).toFixed(1)}%
              </div>
              <div className="text-[10px] text-slate-600">
                {checkedN === 0 ? t.briefVerifiedNa : fillTpl(t.briefConstraintsSummary, { n: verifiedN, m: checkedN })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Historical Backtest ROI Block (if available) */}
      {backtestReport && bt && (
        <div className="mt-5 rounded-lg border-2 border-slate-800 bg-slate-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-900">
              {isAr
                ? `إثبات المحاكاة التاريخية لـ ${backtestReport.period_days} يوماً (${backtestReport.orders_analyzed} أمر فعلي)`
                : `30-Day Historical Backtest Proof (${backtestReport.orders_analyzed} Actual Orders Replayed)`}
            </h2>
            <span className="font-mono text-xs font-bold text-emerald-800">
              {isAr ? `فترة الاسترداد: ${bt.estimated_payback_days} أيام` : `Payback: ${bt.estimated_payback_days} Days`}
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div>
              <div className="text-slate-600">{t.backtestCashLeftTitle}</div>
              <div dir="ltr" className="font-mono text-sm font-extrabold text-slate-950">
                {fmtCur(bt.total_cash_left_on_floor_1month, backtestReport.currency)}
              </div>
            </div>
            <div>
              <div className="text-slate-600">{t.backtestAnnualizedTitle}</div>
              <div dir="ltr" className="font-mono text-sm font-extrabold text-slate-950">
                {fmtCur(bt.annualized_cash_left_on_floor, backtestReport.currency)}
              </div>
            </div>
            <div>
              <div className="text-slate-600">{t.backtestExtraOutputTitle}</div>
              <div dir="ltr" className="font-mono text-sm font-extrabold text-slate-950">
                +{formatNumber(bt.extra_sellable_tons_unlocked, 1)} t ({formatNumber(bt.changeover_hrs_freed, 1)}h)
              </div>
            </div>
            <div>
              <div className="text-slate-600">{isAr ? "وفر هالك التنظيف" : "Purge Scrap Cut"}</div>
              <div dir="ltr" className="font-mono text-sm font-extrabold text-slate-950">
                -{formatNumber(bt.purge_scrap_saved_kg, 1)} kg (-{bt.purge_scrap_cut_pct}%)
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Top Risk Radar Alerts */}
      {radar && (
        <div className="mt-5">
          <h2 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-slate-700">
            {isAr
              ? `٢. رادار المخاطر الاستباقي (المؤشر: ${radar.overall_risk_score}/100)`
              : `2. Proactive Risk Radar Alerts (Plant Risk Score: ${radar.overall_risk_score}/100)`}
          </h2>
          {radar.alerts.length === 0 ? (
            <div className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700">
              {t.riskAllClear}
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {radar.alerts.slice(0, 4).map((a) => (
                <div key={a.alert_id} className="brief-alert break-inside-avoid rounded-lg border border-slate-300 bg-white p-2.5 text-xs">
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span>{isAr ? a.title_ar : a.title_en}</span>
                    <span className="rounded border border-slate-400 px-1.5 py-0.5 font-mono text-[10px] uppercase">
                      {sevText[a.severity] ?? a.severity}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-700">
                    {isAr ? a.detail_ar : a.detail_en}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Compact Press-by-Press Schedule Summary Table */}
      {opt && (
        <div className="brief-block mt-5 break-inside-avoid">
          <h2 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-slate-700">
            {isAr
              ? "٣. ملخص جدول تشغيل المكابس والأوامر المعتمدة"
              : "3. Press-by-Press Schedule & Color Sequence Summary"}
          </h2>
          <table className="w-full border-collapse border border-slate-300 text-start text-[11px]">
            <thead className="bg-slate-100 text-slate-800">
              <tr>
                <th className="border border-slate-300 px-2 py-1.5 text-start">{uiLabel(lang, "Press")}</th>
                <th className="border border-slate-300 px-2 py-1.5 text-start">{uiLabel(lang, "Order / Customer")}</th>
                <th className="border border-slate-300 px-2 py-1.5 text-start">{uiLabel(lang, "Mold & Resin")}</th>
                <th className="border border-slate-300 px-2 py-1.5 text-end">{uiLabel(lang, "Start → End")}</th>
                <th className="border border-slate-300 px-2 py-1.5 text-end">{uiLabel(lang, "Purge (kg)")}</th>
              </tr>
            </thead>
            <tbody>
              {opt.jobs
                .filter((j) => j.scheduled)
                .slice(0, 8)
                .map((j) => (
                  <tr key={j.order_id} className="border-t border-slate-300">
                    <td className="border border-slate-300 px-2 py-1 font-mono font-bold">
                      {j.machine_id}
                    </td>
                    <td className="border border-slate-300 px-2 py-1">
                      <span className="font-mono font-bold">{j.order_id}</span> • {j.customer}
                    </td>
                    <td className="border border-slate-300 px-2 py-1">
                      {j.mold_id} • {j.resin_code} ({COLOR_LABELS[lang][j.color]})
                    </td>
                    <td dir="ltr" className="border border-slate-300 px-2 py-1 text-end font-mono">
                      H{(j.start_min / 60).toFixed(1)} → H{(j.end_min / 60).toFixed(1)}
                    </td>
                    <td dir="ltr" className="border border-slate-300 px-2 py-1 text-end font-mono">
                      {j.purge_scrap_kg.toFixed(1)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {opt.jobs.filter((j) => j.scheduled).length > 8 && (
            <div dir="ltr" className="mt-1 text-end text-[10px] text-slate-600">
              +{opt.jobs.filter((j) => j.scheduled).length - 8} {t.mfMoreRows}
            </div>
          )}
        </div>
      )}

      {/* Proof page: every hard rule the plan was checked against */}
      {result && (
        <div data-testid="print-proof" className="brief-block mt-5 break-inside-avoid">
          <h2 className="mb-2 text-xs font-extrabold uppercase tracking-wider text-slate-700">
            {isAr ? "٤. " : "4. "}
            {t.briefProofTitle}
          </h2>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-slate-800">
            {proofRows.map(({ code, label, status }) => {
              const ok = status === "verified";
              return (
                <li key={code} className="flex items-center gap-1.5">
                  <span
                    className={
                      ok ? "font-bold text-emerald-700" : status === "violated" ? "font-bold text-rose-700" : "font-bold text-slate-500"
                    }
                  >
                    {ok ? "✓" : status === "violated" ? "✗" : "–"}
                  </span>
                  <span>
                    {label} <span className="font-semibold">({statusText[status]})</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Footer Signature */}
      <div className="mt-6 flex flex-wrap items-center justify-between border-t border-slate-300 pt-3 text-[10px] text-slate-600">
        <span>{t.deterministicFooter}</span>
        {result && <span className="font-mono">SHA-256: {result.audit.schedule_sha256.slice(0, 16)}...</span>}
      </div>
    </div>
  );

  // When printReportMode is active, render an on-screen print preview modal AND keep it visible for @media print
  return (
    <>
      {/* Always mounted hidden print container so browser Cmd+P / Ctrl+P works anytime */}
      <div className="hidden print:block">{reportContent}</div>

      {/* Interactive Print Preview Modal when triggered by "Download / Print Executive PDF" button */}
      {printReportMode && (
        <div
          data-testid="executive-print-preview-modal"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/85 p-3 backdrop-blur-sm sm:p-6 print:hidden"
        >
          <div className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-950 px-4 py-3 sm:px-6">
              <div className="flex items-center gap-2 text-xs font-bold text-white">
                <Printer className="h-4 w-4 text-cyan-400" />
                <span>{t.printPdfBtn}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="btn-trigger-window-print"
                  onClick={() => window.print()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400 md:min-h-0"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>{isAr ? "طباعة / حفظ كملف PDF" : "Print / Save as PDF"}</span>
                </button>
                <button
                  type="button"
                  data-testid="btn-close-print-preview"
                  onClick={() => setPrintReportMode(null)}
                  className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white md:min-h-0 md:min-w-0 md:p-1.5"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto bg-slate-200 p-3 sm:p-6">
              {reportContent}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
