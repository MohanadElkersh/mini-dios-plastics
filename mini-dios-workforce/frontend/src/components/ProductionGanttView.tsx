"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  Layers,
  Maximize2,
  Minimize2,
  Plus,
  Recycle,
  Droplet,
  Wrench,
} from "lucide-react";
import { RemChip } from "@/components/RemChip";
import { ReplanWarningBanner } from "@/components/ReplanWarningBanner";
import { RiskRadarPanel } from "@/components/RiskRadarPanel";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { COLOR_LABELS, COPY, DAY_NAMES_I18N, fillTpl } from "@/lib/i18n";
import { planClock, pressQueues } from "@/lib/pressPlan";
import { uiLabel } from "@/lib/uiLabels";
import { useApp } from "@/lib/store";
import { chartTheme, useTheme } from "@/lib/theme";
import type { GanttBlock, PlasticColor } from "@/lib/types";

const PLASTIC_BLOCK_STYLE: Record<PlasticColor, { bg: string; text: string; border: string; swatch: string }> = {
  Natural: { bg: "bg-slate-200/90", text: "text-slate-900", border: "border-slate-300", swatch: "#e2e8f0" },
  White: { bg: "bg-white", text: "text-ink", border: "border-slate-300", swatch: "#ffffff" },
  Yellow: { bg: "bg-yellow-400", text: "text-ink", border: "border-yellow-300", swatch: "#facc15" },
  Blue: { bg: "bg-blue-500", text: "text-white", border: "border-blue-400", swatch: "#3b82f6" },
  Red: { bg: "bg-red-500", text: "text-white", border: "border-red-400", swatch: "#ef4444" },
  Black: { bg: "bg-zinc-900", text: "text-zinc-100", border: "border-zinc-500", swatch: "#18181b" },
};

export function ProductionGanttView() {
  const { lang, config, result, dataset, openQuickModal, navigateToStudioSubTab } = useApp();
  const ct = chartTheme(useTheme());
  const t = COPY[lang];
  const days = DAY_NAMES_I18N[lang];
  const [planMode, setPlanMode] = useState<"optimized" | "baseline">("optimized");
  const [zoomDetailed, setZoomDetailed] = useState(false);
  const [showSequence, setShowSequence] = useState(false);
  const [hovered, setHovered] = useState<GanttBlock | null>(null);
  const [selectedBlock, setSelectedBlock] = useState<GanttBlock | null>(null);
  // Phones (below 640 px) open on a press list; the timeline stays one tap away.
  const [phoneView, setPhoneView] = useState<"cards" | "chart">("cards");

  const activeBlock = hovered ?? selectedBlock;

  const moldNeeds = (moldId?: string | null): number | null => {
    if (!moldId) return null;
    const m = dataset?.molds?.find((x) => x.mold_id === moldId);
    return typeof m?.required_tonnage === "number" ? m.required_tonnage : null;
  };
  const pressTonnage = (machineId: string): number | null => {
    const ps = result?.optimized.press_summaries.find((p) => p.machine_id === machineId);
    return typeof ps?.tonnage === "number" ? ps.tonnage : null;
  };
  const changeoverKind = (b: GanttBlock): "mold" | "purge" | null => {
    if (b.block_type !== "changeover") return null;
    const tt = b.transition_type ?? "";
    if (tt.startsWith("mold_swap") || tt.startsWith("initial_setup")) return "mold";
    if (tt === "polyolefin_resin_purge" || b.purge_scrap_kg > 0) return "purge";
    return null;
  };
  const pressDelta = (machineId: string) => {
    if (!result) return null;
    const o = result.optimized.press_summaries.find((p) => p.machine_id === machineId);
    const b = result.baseline.press_summaries.find((p) => p.machine_id === machineId);
    if (!o || !b) return null;
    return {
      hrs: b.changeover_hrs - o.changeover_hrs,
      kg: b.purge_scrap_kg - o.purge_scrap_kg,
    };
  };

  const plan = result ? (planMode === "optimized" ? result.optimized : result.baseline) : null;
  const baseHorizonMins = (config.physics?.horizon_hrs ?? 168) * 60;

  const horizonMins = useMemo(() => {
    if (!plan) return baseHorizonMins;
    const maxEnd = plan.gantt_blocks.reduce((acc, b) => Math.max(acc, b.end_min), baseHorizonMins);
    return Math.max(baseHorizonMins, Math.ceil(maxEnd / 1440) * 1440);
  }, [plan, baseHorizonMins]);

  const totalDays = Math.round(horizonMins / 1440);

  const resinChartData = useMemo(() => {
    if (!result) return [];
    const baseByCode = new Map(result.baseline.resin_usage.map((r) => [r.resin_code, r]));
    return result.optimized.resin_usage.map((r) => {
      const b = baseByCode.get(r.resin_code);
      return {
        resin: r.resin_code,
        Virgin: r.virgin_used_kg,
        Regrind: r.regrind_used_kg,
        OptScrap: r.purge_scrap_kg,
        FifoScrap: b ? b.purge_scrap_kg : 0,
      };
    });
  }, [result]);

  if (!result || !plan) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-dios-panel p-10 text-center">
        <Activity className="mx-auto mb-3 h-8 w-8 text-cyan-400" />
        <p className="text-sm text-slate-300">{t.noResultYet}</p>
      </div>
    );
  }

  return (
    <div className="w-full max-w-full min-w-0 space-y-6">
      <ReplanWarningBanner />
      {/* Order shortcuts: add or edit orders without leaving the schedule */}
      <div data-testid="schedule-order-shortcuts" className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="schedule-add-order"
          onClick={() => openQuickModal("order")}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-cyan-500/45 bg-cyan-500/15 px-3.5 py-2 text-xs font-bold text-cyan-100 transition hover:bg-cyan-500/25 md:min-h-[36px]"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>{COPY[lang].addOrderBtn}</span>
        </button>
        <button
          type="button"
          data-testid="schedule-edit-orders"
          onClick={() => navigateToStudioSubTab("orders")}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:border-cyan-500/50 hover:text-white md:min-h-[36px]"
        >
          <ClipboardList className="h-4 w-4 shrink-0 text-cyan-400" />
          <span>{COPY[lang].editOrdersBtn}</span>
        </button>
      </div>
      {/* Compact Proactive Risk Radar Strip */}
      <RiskRadarPanel compact />

      {/* Press-by-Press Production Gantt Card */}
      <div data-tour="gantt" className="dios-card w-full max-w-full min-w-0 overflow-hidden rounded-2xl p-5">
        <div data-tour="gantt-header" className="mb-4 flex min-w-0 flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white">{t.ganttTitle}</h2>
            <p className="mt-0.5 text-xs text-slate-400">{t.ganttSubtitle}</p>
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="gantt-zoom-toggle"
              onClick={() => setZoomDetailed((z) => !z)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-cyan-500/50 hover:text-white md:min-h-0"
            >
              {zoomDetailed ? <Minimize2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" /> : <Maximize2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />}
              <span>{zoomDetailed ? t.ganttZoomFit : t.ganttZoomDetailed}</span>
            </button>
            <div className="inline-flex min-h-[44px] max-w-full flex-wrap items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 p-1 text-xs font-semibold md:min-h-0">
              <button
                type="button"
                data-testid="gantt-mode-optimized"
                onClick={() => setPlanMode("optimized")}
                className={`min-h-[36px] rounded-lg px-2.5 py-1 transition sm:px-3 md:min-h-0 ${
                  planMode === "optimized" ? "bg-cyan-500 text-ink" : "text-slate-400 hover:text-white"
                }`}
              >
                {t.showOptimized} ({result.optimized.kpis.purge_scrap_kg.toFixed(0)} kg)
              </button>
              <button
                type="button"
                data-testid="gantt-mode-baseline"
                onClick={() => setPlanMode("baseline")}
                className={`min-h-[36px] rounded-lg px-2.5 py-1 transition sm:px-3 md:min-h-0 ${
                  planMode === "baseline" ? "bg-amber-500 text-ink" : "text-slate-400 hover:text-white"
                }`}
              >
                {t.showBaseline} ({result.baseline.kpis.purge_scrap_kg.toFixed(0)} kg)
              </button>
            </div>
          </div>
        </div>

        {/* Phone view switch: press list or timeline */}
        <div
          data-testid="gantt-phone-view-toggle"
          className="mb-3 inline-flex w-full items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 p-1 text-xs font-semibold sm:hidden"
        >
          {(["cards", "chart"] as const).map((v) => (
            <button
              key={v}
              type="button"
              data-testid={`gantt-phone-view-${v}`}
              aria-pressed={phoneView === v}
              onClick={() => setPhoneView(v)}
              className={`min-h-[40px] flex-1 rounded-lg px-3 transition ${
                phoneView === v ? "bg-cyan-500 text-ink" : "text-slate-300 hover:text-white"
              }`}
            >
              {v === "cards" ? t.ganttViewCards : t.ganttViewChart}
            </button>
          ))}
        </div>

        {/* Phone press list */}
        {phoneView === "cards" && (
          <ul data-testid="gantt-press-cards" className="space-y-2 sm:hidden">
            {pressQueues(plan).map(({ press, entries }) => {
              const shown = entries.slice(0, 4);
              const more = entries.length - shown.length;
              const status =
                press.status === "down"
                  ? { text: t.pressStopped, cls: "text-slate-300" }
                  : press.status === "maintenance"
                    ? { text: t.pressInMaintenance, cls: "text-amber-200" }
                    : null;
              return (
                <li key={press.machine_id} data-testid={`gantt-press-card-${press.machine_id}`} className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
                  <div className="flex min-w-0 items-baseline justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate font-semibold text-white">
                      <span dir="ltr">{press.machine_id}</span>
                      <span className="font-normal text-slate-400"> · <span dir="ltr">{press.tonnage} t</span></span>
                    </span>
                    {status && <span className={`shrink-0 text-xs font-semibold ${status.cls}`}>{status.text}</span>}
                  </div>
                  {shown.length === 0 ? (
                    <p className="mt-1.5 text-xs text-slate-400">{t.pressNoJobs}</p>
                  ) : (
                    <ol className="mt-2 space-y-1.5">
                      {shown.map(({ job, moldChange }) => (
                        <li key={`${job.order_id}-${job.start_min}`} className="min-w-0 text-xs">
                          {moldChange && (
                            <div className="mb-1 inline-flex items-center gap-1 text-amber-200">
                              <Wrench className="h-3 w-3 shrink-0" />
                              {fillTpl(t.pressMoldChangeAt, { time: planClock(job.setup_start_min, lang) })}
                            </div>
                          )}
                          <div className="flex min-w-0 items-start gap-2">
                            <span
                              aria-hidden
                              className="mt-1 h-2.5 w-2.5 shrink-0 rounded-sm border border-slate-500"
                              style={{ backgroundColor: PLASTIC_BLOCK_STYLE[job.color]?.swatch }}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-semibold text-slate-100">
                                <span dir="auto">{job.sku_name}</span>{" "}
                                <span dir="ltr" className="font-normal text-slate-400">({job.order_id})</span>
                              </div>
                              <div dir="ltr" className={`text-slate-400 ${lang === "ar" ? "text-end" : ""}`}>
                                {planClock(job.start_min, lang)} – {planClock(job.end_min, lang)} · {job.quantity_pcs.toLocaleString("en-US")} {lang === "ar" ? "قطعة" : "pcs"}
                              </div>
                            </div>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                  {more > 0 && (
                    <button
                      type="button"
                      onClick={() => setPhoneView("chart")}
                      className="mt-2 min-h-[36px] text-xs font-semibold text-cyan-300 hover:text-cyan-200"
                    >
                      {fillTpl(t.pressMoreJobs, { n: String(more) })}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {/* Visual Plastic Color & Hatch Legend */}
        <div className={`mb-4 flex-wrap items-center gap-2.5 text-xs text-slate-300 ${phoneView === "cards" ? "hidden sm:flex" : "flex"}`}>
          {(["Natural", "White", "Yellow", "Blue", "Red", "Black"] as PlasticColor[]).map((col, idx) => (
            <span
              key={col}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-1"
            >
              <span
                className="h-3 w-3 rounded-sm border border-slate-500"
                style={{ backgroundColor: PLASTIC_BLOCK_STYLE[col].swatch }}
              />
              <span>
                {idx + 1}. {COLOR_LABELS[lang][col]}
              </span>
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-slate-900/70 px-2 py-1 text-amber-200">
            <span className="hatch-changeover h-3 w-4 rounded-sm border border-amber-400" />
            <span>{lang === "ar" ? "تغيير / تنظيف" : "Changeover / Purge"}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-slate-900/70 px-2 py-1 text-rose-200">
            <span className="hatch-breakdown h-3 w-4 rounded-sm border border-rose-400" />
            <span>{uiLabel(lang, "Breakdown / maintenance")}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-purple-500/40 bg-slate-900/70 px-2 py-1 text-purple-200">
            <span className="hatch-pm h-3 w-4 rounded-sm border border-purple-400" />
            <span>{uiLabel(lang, "Mold upkeep")}</span>
          </span>
          <span
            data-testid="gantt-legend-mold-change"
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-slate-900/70 px-2 py-1 text-amber-200"
          >
            <Wrench className="h-3 w-3" />
            <span>{t.ganttMoldChange}</span>
          </span>
          <span
            data-testid="gantt-legend-color-purge"
            className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-slate-900/70 px-2 py-1 text-rose-200"
          >
            <Droplet className="h-3 w-3" />
            <span>{t.ganttColorPurge}</span>
          </span>
          {config.avoid_peak_tariff_hrs && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-amber-200">
              <span className="band-peak-tariff h-3 w-4 rounded-sm" />
              <span>{t.ganttPeakBand}</span>
            </span>
          )}
          {config.ramadan_shift_mode && (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-indigo-400/35 bg-indigo-500/10 px-2 py-1 text-indigo-200">
              <span className="band-ramadan-iftar h-3 w-4 rounded-sm" />
              <span>{t.ganttIftarBand}</span>
            </span>
          )}
        </div>

        {/* Mobile-only Scroll & Tap Hint */}
        <div
          data-testid="gantt-mobile-swipe-hint"
          className={`mb-2 items-center justify-between text-xs font-medium text-cyan-300 lg:hidden ${phoneView === "cards" ? "hidden sm:flex" : "flex"}`}
        >
          <span>{lang === "ar" ? "اضغط على أي أمر لعرض التفاصيل" : "Tap any block to inspect"}</span>
          <span>{t.ganttSwipeHint}</span>
        </div>

        {/* Horizontal Timeline Container (always LTR time axis so Sun -> Sat reads cleanly) */}
        <div dir="ltr" className={`w-full max-w-full min-w-0 overflow-x-auto touch-pan-x pb-2 ${phoneView === "cards" ? "hidden sm:block" : ""}`} data-testid="press-gantt-chart">
          <div className={zoomDetailed ? "w-full min-w-[1680px]" : "w-full min-w-[920px]"}>
            {/* Day Scale Header */}
            <div className="mb-2 flex items-center">
              <div className="sticky start-0 z-20 w-32 shrink-0 bg-dios-surface/95 pe-2 text-xs font-semibold text-slate-400 backdrop-blur-sm sm:w-44">
                {uiLabel(lang, "Press / efficiency")}
              </div>
              <div className="relative flex flex-1 border-b border-slate-800 pb-1.5 text-xs font-mono text-slate-400">
                {Array.from({ length: totalDays }).map((_, d) => (
                  <div
                    key={d}
                    style={{ width: `${100 / totalDays}%` }}
                    className="border-s border-slate-800/80 ps-1.5"
                  >
                    {days[d % 7]} <span className="text-slate-400">H{d * 24}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Press Rows */}
            <div className="space-y-2.5">
              {plan.press_summaries.map((ps) => {
                const blocks = plan.gantt_blocks.filter(
                  (b) => b.machine_id === ps.machine_id && b.block_type !== "mold_pm"
                );
                return (
                  <div
                    key={ps.machine_id}
                    data-testid={`gantt-row-${ps.machine_id}`}
                    className="flex items-center gap-2"
                  >
                    {/* Sticky Inline-Start Press Label */}
                    <div className="sticky start-0 z-20 w-32 shrink-0 rounded-xl border border-slate-800 bg-slate-900/95 px-2 py-2 shadow-md backdrop-blur-sm sm:w-44 sm:px-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-cyan-300">{ps.machine_id}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-emerald-300">
                          {ps.oee_pct.toFixed(0)}% {lang === "ar" ? "كفاءة" : "OEE"}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-400">
                        {ps.tonnage}T • {ps.jobs_count} {uiLabel(lang, "jobs")} • {ps.purge_scrap_kg.toFixed(0)} {uiLabel(lang, "kg scrap")}
                      </div>
                      {(() => {
                        const d = planMode === "optimized" ? pressDelta(ps.machine_id) : null;
                        if (!d) return null;
                        const saving = d.hrs > 0.05 || d.kg > 0.5;
                        const fmt = (v: number) => (v > 0 ? "\u2212" : v < 0 ? "+" : "") + Math.abs(v).toFixed(1);
                        return (
                          <div
                            dir="ltr"
                            data-testid={`gantt-delta-${ps.machine_id}`}
                            title={`${t.ganttChangeoverSaved} / ${t.ganttScrapSaved} ${t.ganttVsFifo}`}
                            className={`mt-1 truncate rounded px-1 py-0.5 text-xs font-semibold ${
                              saving ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {fmt(d.hrs)} h · {fmt(d.kg)} kg {t.ganttVsFifo}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Timeline Track */}
                    <div className="relative h-12 flex-1 overflow-hidden rounded-xl border border-slate-800/90 bg-slate-950/90">
                      {/* Day gridlines */}
                      {Array.from({ length: totalDays }).map((_, d) => (
                        <div
                          key={d}
                          style={{ left: `${(d / totalDays) * 100}%` }}
                          className="pointer-events-none absolute inset-y-0 border-s border-slate-800/60"
                        />
                      ))}

                      {/* Shaded Peak Tariff (13:00-17:00) & Ramadan Iftar (18:00-20:00) Overlay Bands */}
                      {config.avoid_peak_tariff_hrs &&
                        Array.from({ length: totalDays }).map((_, d) => {
                          const pStart = d * 1440 + (config.physics?.peak_start_hr ?? 13) * 60;
                          const pEnd = d * 1440 + (config.physics?.peak_end_hr ?? 17) * 60;
                          if (pStart >= horizonMins) return null;
                          return (
                            <div
                              key={`pk-${d}`}
                              style={{
                                left: `${(pStart / horizonMins) * 100}%`,
                                width: `${((Math.min(pEnd, horizonMins) - pStart) / horizonMins) * 100}%`,
                              }}
                              className="band-peak-tariff pointer-events-none absolute inset-y-0"
                            />
                          );
                        })}
                      {config.ramadan_shift_mode &&
                        Array.from({ length: totalDays }).map((_, d) => {
                          const rStart = d * 1440 + 18 * 60;
                          const rEnd = d * 1440 + 20 * 60;
                          if (rStart >= horizonMins) return null;
                          return (
                            <div
                              key={`rm-${d}`}
                              style={{
                                left: `${(rStart / horizonMins) * 100}%`,
                                width: `${((Math.min(rEnd, horizonMins) - rStart) / horizonMins) * 100}%`,
                              }}
                              className="band-ramadan-iftar pointer-events-none absolute inset-y-0"
                            />
                          );
                        })}

                      {/* Render Blocks */}
                      {blocks.map((b) => {
                        const leftPct = (b.start_min / horizonMins) * 100;
                        const widthPct = Math.max(0.6, ((b.end_min - b.start_min) / horizonMins) * 100);
                        const isSelected = selectedBlock?.block_id === b.block_id;

                        if (b.block_type === "production" && b.color) {
                          const st = PLASTIC_BLOCK_STYLE[b.color];
                          return (
                            <button
                              type="button"
                              key={b.block_id}
                              data-testid={`gantt-block-${b.block_id}`}
                              onClick={() => setSelectedBlock((prev) => (prev?.block_id === b.block_id ? null : b))}
                              onMouseEnter={() => setHovered(b)}
                              onMouseLeave={() => setHovered(null)}
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              className={`theme-fixed absolute top-1.5 bottom-1.5 flex cursor-pointer items-center overflow-hidden rounded-md border px-1.5 text-xs font-bold shadow-sm transition hover:z-20 hover:ring-2 hover:ring-cyan-400 ${st.bg} ${st.text} ${st.border} ${
                                isSelected ? "z-20 ring-2 ring-cyan-400" : ""
                              }`}
                            >
                              <span
                                data-testid={`gantt-swatch-${b.block_id}`}
                                className="me-1 inline-block h-2.5 w-2.5 shrink-0 rounded-full border border-slate-900/40"
                                style={{ backgroundColor: st.swatch }}
                              />
                              <span className="truncate">
                                {b.order_id} • {b.mold_id}
                              </span>
                              <RemChip id={b.order_id} />
                            </button>
                          );
                        }

                        const coKind = changeoverKind(b);
                        const coMins = Math.round(b.end_min - b.start_min);
                        const showLabel = widthPct > 7;
                        const hatchCls =
                          b.block_type === "changeover"
                            ? "hatch-changeover border-amber-400/80 text-amber-100 z-10"
                            : b.block_type === "mold_pm"
                              ? "hatch-pm border-purple-400/80 text-purple-100 z-10"
                              : "hatch-breakdown border-rose-400/80 text-rose-100 z-10";

                        return (
                          <button
                            type="button"
                            key={b.block_id}
                            data-testid={`gantt-block-${b.block_id}`}
                            onClick={() => setSelectedBlock((prev) => (prev?.block_id === b.block_id ? null : b))}
                            onMouseEnter={() => setHovered(b)}
                            onMouseLeave={() => setHovered(null)}
                            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                            className={`theme-fixed absolute top-1.5 bottom-1.5 flex cursor-pointer items-center justify-center overflow-hidden rounded-sm border text-xs font-bold ${hatchCls} ${
                              isSelected ? "z-20 ring-2 ring-cyan-400" : ""
                            }`}
                          >
                            {coKind === "mold" ? (
                              <span className="inline-flex items-center gap-1 truncate px-1 text-amber-50">
                                <Wrench className="h-3 w-3 shrink-0" />
                                {showLabel && (
                                  <span className="truncate">
                                    {t.ganttMoldChange} · {coMins} {t.ganttMins}
                                  </span>
                                )}
                              </span>
                            ) : coKind === "purge" ? (
                              <span className="inline-flex items-center gap-1 truncate px-1 text-rose-50">
                                <Droplet className="h-3 w-3 shrink-0" />
                                {showLabel && (
                                  <span className="truncate">
                                    {t.ganttColorPurge} · {b.purge_scrap_kg} kg
                                  </span>
                                )}
                              </span>
                            ) : (
                              widthPct > 3 && <span className="truncate px-1">{(lang === "ar"
                                  ? { production: "إنتاج", changeover: "تغيير", breakdown: "عطل", maintenance: "صيانة", mold_pm: "صيانة قالب" }
                                  : { production: "Production", changeover: "Changeover", breakdown: "Breakdown", maintenance: "Maintenance", mold_pm: "Mold upkeep" })[b.block_type] ?? b.block_type}</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {/* Dedicated Toolroom / Mold PM Row (non-overlapping with press production rows) */}
              {plan.gantt_blocks.some((b) => b.block_type === "mold_pm") && (
                <div data-testid="gantt-row-TOOLROOM" className="flex items-center gap-2 pt-1">
                  <div className="sticky start-0 z-20 w-32 shrink-0 rounded-xl border border-purple-500/40 bg-dios-panel-purple/95 px-2 py-2 shadow-md backdrop-blur-sm sm:w-44 sm:px-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-purple-300">{lang === "ar" ? "ورشة القوالب" : "Toolroom"}</span>
                      <span className="rounded bg-purple-500/20 px-1.5 py-0.5 font-mono text-xs text-purple-200">
                        {lang === "ar" ? "صيانة القوالب" : "Mold upkeep"}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-purple-200/80">
                      {planMode === "optimized" && config.autonomous_pm_window
                        ? t.autoPmModeTag
                        : t.staticPmModeTag}
                    </div>
                  </div>
                  <div className="relative h-10 flex-1 overflow-hidden rounded-xl border border-purple-500/30 bg-slate-950/90">
                    {Array.from({ length: totalDays }).map((_, d) => (
                      <div
                        key={d}
                        style={{ left: `${(d / totalDays) * 100}%` }}
                        className="pointer-events-none absolute inset-y-0 border-s border-slate-800/60"
                      />
                    ))}
                    {plan.gantt_blocks
                      .filter((b) => b.block_type === "mold_pm")
                      .map((b) => {
                        const leftPct = (b.start_min / horizonMins) * 100;
                        const widthPct = Math.max(2.5, ((b.end_min - b.start_min) / horizonMins) * 100);
                        const isSelected = selectedBlock?.block_id === b.block_id;
                        return (
                          <button
                            type="button"
                            key={b.block_id}
                            data-testid={`gantt-block-${b.block_id}`}
                            onClick={() => setSelectedBlock((prev) => (prev?.block_id === b.block_id ? null : b))}
                            onMouseEnter={() => setHovered(b)}
                            onMouseLeave={() => setHovered(null)}
                            style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                            className={`hatch-pm absolute top-1.5 bottom-1.5 flex cursor-pointer items-center justify-center overflow-hidden rounded-md border border-purple-400 px-1.5 text-xs font-bold text-purple-100 ${
                              isSelected ? "z-20 ring-2 ring-cyan-400" : ""
                            }`}
                          >
                            <span className="truncate">{b.mold_id} PM</span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Interactive Tap / Hover Inspector Card */}
        <div
          data-testid="gantt-inspect-card"
          className="mt-3 min-h-[44px] rounded-xl border border-slate-800 bg-slate-950/80 px-3.5 py-2.5 text-xs text-slate-300"
        >
          {activeBlock ? (
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-cyan-500/20 px-2 py-0.5 font-mono font-bold text-cyan-300">
                  {activeBlock.machine_id}
                </span>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-xs font-bold uppercase text-slate-300">
                  {activeBlock.block_type}
                </span>
                <span className="font-semibold text-white">{activeBlock.label}</span>
                <RemChip id={activeBlock.order_id} />
                {activeBlock.mold_id && (
                  <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 font-mono text-xs text-indigo-200">
                    {activeBlock.mold_id}
                  </span>
                )}
                {activeBlock.resin_code && (
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-200">
                    {activeBlock.resin_code} • {activeBlock.color ? COLOR_LABELS[lang][activeBlock.color] : ""}
                  </span>
                )}
                {activeBlock.block_type === "production" && activeBlock.color && (
                  <span
                    data-testid="gantt-masterbatch-chip"
                    className="inline-flex items-center gap-1.5 rounded bg-slate-800 px-1.5 py-0.5 text-xs text-slate-200"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full border border-slate-500"
                      style={{ backgroundColor: PLASTIC_BLOCK_STYLE[activeBlock.color].swatch }}
                    />
                    {t.ganttMasterbatch}: {COLOR_LABELS[lang][activeBlock.color]}
                  </span>
                )}
                {(() => {
                  if (activeBlock.block_type !== "production") return null;
                  const m = moldNeeds(activeBlock.mold_id);
                  const p = pressTonnage(activeBlock.machine_id);
                  if (m == null || p == null) return null;
                  const ok = p >= m;
                  return (
                    <span
                      data-testid="gantt-tonnage-badge"
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold ${
                        ok ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"
                      }`}
                    >
                      {t.ganttClampOk.replace("{p}", String(p)).replace("{m}", String(m))} {ok ? "\u2713" : "\u2717"}
                    </span>
                  );
                })()}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div dir="ltr" className="font-mono text-xs text-slate-300">
                  H{(activeBlock.start_min / 60).toFixed(1)} → H{(activeBlock.end_min / 60).toFixed(1)} (
                  {((activeBlock.end_min - activeBlock.start_min) / 60).toFixed(1)}h)
                  {activeBlock.purge_scrap_kg > 0 && ` • Purge: ${activeBlock.purge_scrap_kg} kg`}
                  {activeBlock.tardiness_hrs > 0 && ` • Late: +${activeBlock.tardiness_hrs}h`}
                </div>
                {selectedBlock && (
                  <button
                    type="button"
                    data-testid="gantt-clear-inspect"
                    onClick={() => setSelectedBlock(null)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-slate-300 hover:text-white"
                  >
                    {lang === "ar" ? "إغلاق" : "Clear"}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <span className="text-slate-400">{t.ganttTapHint}</span>
          )}
        </div>
      </div>

      {/* Charts Row: Resin Consumption & FIFO vs CP-SAT Purge Scrap Comparison */}
      <div className="grid w-full max-w-full min-w-0 gap-6 lg:grid-cols-2">
        <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-dios-panel p-5">
          <div className="mb-4 flex items-center gap-2">
            <Layers className="h-4 w-4 shrink-0 text-cyan-400" />
            <h3 className="truncate text-sm font-bold text-white">{t.resinChartTitle}</h3>
          </div>
          <div className="h-64 w-full min-w-0" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={resinChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke={ct.grid} />
                <XAxis dataKey="resin" stroke={ct.axis} fontSize={12} />
                <YAxis stroke={ct.axis} fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: ct.tooltipBg, border: `1px solid ${ct.tooltipBorder}`, color: ct.tooltipText, borderRadius: 10, fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar isAnimationActive={false} dataKey="Virgin" name={uiLabel(lang, "Virgin Used (kg)")} stackId="a" fill="#22d3ee" radius={[0, 0, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="Regrind" name={uiLabel(lang, "Regrind Used (kg)")} stackId="a" fill="#34d399" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-dios-panel p-5">
          <div className="mb-4 flex items-center gap-2">
            <Recycle className="h-4 w-4 shrink-0 text-emerald-400" />
            <h3 className="truncate text-sm font-bold text-white">{t.scrapCompareTitle}</h3>
          </div>
          <div className="h-64 w-full min-w-0" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={resinChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke={ct.grid} />
                <XAxis dataKey="resin" stroke={ct.axis} fontSize={12} />
                <YAxis stroke={ct.axis} fontSize={11} />
                <Tooltip
                  contentStyle={{ backgroundColor: ct.tooltipBg, border: `1px solid ${ct.tooltipBorder}`, color: ct.tooltipText, borderRadius: 10, fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar isAnimationActive={false} dataKey="FifoScrap" name={uiLabel(lang, "First-come-first-served scrap (kg)")} fill="#f59e0b" radius={[4, 4, 0, 0]} />
                <Bar isAnimationActive={false} dataKey="OptScrap" name={uiLabel(lang, "Mini-DIOS plan scrap (kg)")} fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Detailed Press Execution Sequence Table */}
      <div className="w-full max-w-full min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-dios-panel p-5">
        <button
          type="button"
          data-testid="toggle-order-sequence"
          aria-expanded={showSequence}
          onClick={() => setShowSequence((v) => !v)}
          className="flex min-h-[44px] w-full min-w-0 items-center justify-between gap-2 text-start"
        >
          <span className="flex min-w-0 items-center gap-2">
            <BarChart3 className="h-4 w-4 shrink-0 text-indigo-400" />
            <span className="truncate text-sm font-bold text-white">{t.sequenceTableTitle}</span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-cyan-300">
            <span className="hidden sm:inline">{showSequence ? t.orderSeqHide : t.orderSeqShow}</span>
            <ChevronDown className={`h-4 w-4 transition ${showSequence ? "rotate-180" : ""}`} />
          </span>
        </button>
        {showSequence && (
        <div data-testid="order-sequence-table" className="mt-3 w-full max-w-full min-w-0 overflow-x-auto touch-pan-x">
          <table className="w-full min-w-[680px] text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="sticky start-0 z-10 bg-dios-panel/95 px-2.5 py-2 text-start">{uiLabel(lang, "Press")}</th>
                <th className="px-2 py-2 text-start">{uiLabel(lang, "Order")}</th>
                <th className="px-2 py-2 text-start">{uiLabel(lang, "Mold")}</th>
                <th className="px-2 py-2 text-start">{uiLabel(lang, "Resin")}</th>
                <th className="px-2 py-2 text-start">{uiLabel(lang, "Color")}</th>
                <th className="px-2 py-2 text-start">{uiLabel(lang, "Transition")}</th>
                <th className="px-2 py-2 text-end">{uiLabel(lang, "Setup")}</th>
                <th className="px-2 py-2 text-end">{uiLabel(lang, "Purge kg")}</th>
                <th className="px-2 py-2 text-end">{uiLabel(lang, "Window (Hr)")}</th>
                <th className="px-2 py-2 text-end">{uiLabel(lang, "Status")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {plan.jobs.map((j) => {
                const st = PLASTIC_BLOCK_STYLE[j.color];
                return (
                  <tr key={j.order_id} className="hover:bg-slate-900/50">
                    <td className="sticky start-0 z-10 bg-dios-panel/95 px-2.5 py-2 font-mono font-bold text-cyan-300">
                      {j.machine_id}
                    </td>
                    <td className="px-2 py-2">
                      <div className="font-semibold text-white">
                        {j.order_id}
                        <RemChip id={j.order_id} />
                      </div>
                      <div className="text-xs text-slate-400">{j.sku_name}</div>
                    </td>
                    <td className="px-2 py-2 font-mono text-slate-300">{j.mold_id}</td>
                    <td className="px-2 py-2 font-mono text-slate-200">{j.resin_code}</td>
                    <td className="px-2 py-2">
                      <span
                        className={`inline-flex items-center gap-1.5 theme-fixed rounded-md border px-2 py-0.5 text-xs font-bold ${st.bg} ${st.text} ${st.border}`}
                      >
                        {COLOR_LABELS[lang][j.color]}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-xs text-slate-300">
                      {uiLabel(lang, j.transition_type.replaceAll("_", " "))}
                    </td>
                    <td dir="ltr" className="px-2 py-2 text-end font-mono text-amber-300">
                      {j.setup_mins}m
                    </td>
                    <td dir="ltr" className="px-2 py-2 text-end font-mono text-slate-200">
                      {j.purge_scrap_kg.toFixed(1)}
                    </td>
                    <td dir="ltr" className="px-2 py-2 text-end font-mono text-slate-400">
                      {j.scheduled ? `H${(j.start_min / 60).toFixed(1)}–H${(j.end_min / 60).toFixed(1)}` : "—"}
                    </td>
                    <td className="px-2 py-2 text-end">
                      {!j.scheduled ? (
                        <span className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-2 py-0.5 text-xs font-bold text-rose-300">
                          <AlertTriangle className="h-3 w-3" /> {uiLabel(lang, "Unscheduled")}
                        </span>
                      ) : j.tardiness_hrs > 0 ? (
                        <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                          +{j.tardiness_hrs.toFixed(1)}h {uiLabel(lang, "Late")}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-xs font-bold text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> {uiLabel(lang, "On-Time")}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        )}
      </div>
    </div>
  );
}
