"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Edit3,
  Factory,
  Flame,
  Info,
  Package,
  RefreshCw,
  Wrench,
  XCircle,
} from "lucide-react";
import { ReplanWarningBanner } from "@/components/ReplanWarningBanner";
import { buildAttentionItems, type AttentionAction, type AttentionUrgency } from "@/lib/attention";
import { convertCurrency, formatMoney } from "@/lib/format";
import { COPY, fillTpl } from "@/lib/i18n";
import { PLAN_HEALTH_DOT, PLAN_HEALTH_TEXT, planHealth } from "@/lib/planHealth";
import { planClock, pressQueues } from "@/lib/pressPlan";
import { headlineSavings } from "@/lib/savings";
import { uiLabel } from "@/lib/uiLabels";
import { useApp } from "@/lib/store";

export function ScopeView() {
  const {
    lang,
    dataset,
    validation,
    resetMoldShots,
    openQuickModal,
  } = useApp();

  const t = COPY[lang];
  const summary = validation?.summary;

  const [resetFeedback, setResetFeedback] = useState<string | null>(null);
  const [plantCheckOpen, setPlantCheckOpen] = useState(false);

  const handleResetMold = (moldId: string) => {
    resetMoldShots(moldId);
    setResetFeedback(`${moldId}: ${t.pmResetSuccess}`);
    setTimeout(() => setResetFeedback(null), 3500);
  };

  return (
    <div className="space-y-6">
      <ReplanWarningBanner />
      <PlanStatusLine />

      {/* Reset Feedback Notification */}
      {resetFeedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-4 py-2 text-xs font-semibold text-emerald-200 shadow-lg shadow-emerald-950/20">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          <span>{resetFeedback}</span>
        </div>
      )}

      {/* Side by side on wide screens so the savings line stays above the fold at 1440x900. */}
      <div className="grid min-w-0 gap-6 lg:grid-cols-2 lg:items-start">
        <NeedsAttentionCard />
        <PressNowNext />
      </div>

      <SavingsLine />

      <PressWeekSnapshot />

      {/* Folded by default: resin stock, mold counters and plant data checks. */}
      {(summary || validation) && (
        <section data-testid="plant-check" className="min-w-0 rounded-2xl border border-slate-800 bg-dios-panel">
          <button
            type="button"
            data-testid="plant-check-toggle"
            aria-expanded={plantCheckOpen}
            onClick={() => setPlantCheckOpen((v) => !v)}
            className="flex min-h-[52px] w-full items-center justify-between gap-3 px-5 py-3 text-start"
          >
            <span className="min-w-0">
              <span className="block text-sm font-bold text-white">{t.plantCheckTitle}</span>
              <span className="block text-xs text-slate-400">{t.plantCheckSub}</span>
            </span>
            <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${plantCheckOpen ? "rotate-180" : ""}`} />
          </button>
          {plantCheckOpen && (
          <div className="space-y-6 border-t border-slate-800 p-4 sm:p-5">
      {/* Middle Row: Resin Stock vs Demand + Mold Shot-Count Health */}
      {summary && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Inline-Editable Resin Inventory vs. Weekly Demand */}
          <div className="rounded-2xl border border-slate-800 bg-dios-panel p-5">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-bold text-white">{t.resinReadiness}</h3>
              </div>
              <span className="text-xs text-slate-400">{uiLabel(lang, "Virgin + Usable Regrind (kg)")}</span>
            </div>
            <div className="space-y-3.5">
              {summary.resin_balance.map((rb) => {
                const cap = rb.virgin_available_kg + rb.usable_regrind_kg;
                const pct = Math.min(100, Math.round((rb.demand_kg / Math.max(cap, 1)) * 100));
                const isDeficit = rb.deficit_kg > 0;
                const matchingResin = dataset?.resins.find((r) => r.resin_code === rb.resin_code);

                return (
                  <div key={rb.resin_code} className="space-y-1.5 rounded-xl border border-slate-800/60 bg-slate-900/40 p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-slate-800 px-2 py-0.5 font-mono font-bold text-cyan-300">
                          {rb.resin_code}
                        </span>
                        {rb.drying_lead_time_hrs > 0 && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-xs font-semibold text-amber-300">
                            <Flame className="h-3 w-3" />
                            {lang === "ar" ? "تجفيف" : "Dry"} <span dir="ltr">{rb.drying_lead_time_hrs}h • {rb.barrel_temp_c}°C</span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span dir="ltr" className="font-mono text-xs text-slate-300">
                          {rb.demand_kg.toLocaleString()} / {cap.toLocaleString()} kg ({rb.utilization_pct}%)
                        </span>
                        {matchingResin && (
                          <button
                            type="button"
                            data-testid={`btn-edit-resin-${rb.resin_code}`}
                            onClick={() => openQuickModal("resin", matchingResin)}
                            title={t.editResinInline}
                            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 transition hover:border-cyan-500 hover:text-cyan-300 md:min-h-0 md:min-w-0 md:p-1"
                          >
                            <Edit3 className="h-3.5 w-3.5 md:h-3 md:w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isDeficit
                            ? "bg-rose-500"
                            : pct > 80
                              ? "bg-amber-400"
                              : "bg-gradient-to-r from-cyan-500 to-emerald-400"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    {isDeficit && (
                      <div className="text-xs font-semibold text-rose-300">
                        {lang === "ar" ? "عجز" : "Short by"} <span dir="ltr">{rb.deficit_kg.toLocaleString()} kg</span>.{" "}
                        {lang === "ar"
                          ? "ستُعطى الأولوية لأوامر التصدير والأوامر ذات الغرامات الأعلى."
                          : "The plan runs export and high-penalty orders first."}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Inline-Editable Mold Shot-Count Maintenance Health */}
          <div className="rounded-2xl border border-slate-800 bg-dios-panel p-5">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-bold text-white">{t.moldHealthTitle}</h3>
              </div>
              <span className="text-xs text-slate-400">{lang === "ar" ? "الصيانة عند 95% من الحقنات" : "Maintenance at 95% of shots"}</span>
            </div>
            <div className="max-h-[340px] space-y-2.5 overflow-y-auto pe-1">
              {summary.mold_health.map((mh) => {
                const matchingMold = dataset?.molds.find((m) => m.mold_id === mh.mold_id);
                return (
                  <div
                    key={mh.mold_id}
                    className={`rounded-xl border px-3 py-2.5 text-xs ${
                      mh.needs_pm
                        ? "border-amber-500/50 bg-amber-500/10"
                        : "border-slate-800 bg-slate-900/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="font-mono font-bold text-white">{mh.mold_id}</span>
                        <span className="truncate text-slate-300">{mh.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 sm:gap-2">
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-xs font-bold ${
                            mh.needs_pm
                              ? "bg-amber-400 text-ink"
                              : "bg-slate-800 text-emerald-300"
                          }`}
                        >
                          <span dir="ltr">{mh.shot_utilization_pct.toFixed(1)}%</span>{" "}
                          {mh.needs_pm ? (lang === "ar" ? "• تحتاج صيانة" : "• Maintenance due") : lang === "ar" ? "سليم" : "OK"}
                        </span>

                        {/* One-click PM Reset Button */}
                        <button
                          type="button"
                          data-testid={`btn-log-pm-${mh.mold_id}`}
                          onClick={() => handleResetMold(mh.mold_id)}
                          title={t.logPmResetShots}
                          className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition md:min-h-0 md:px-2 md:py-0.5 ${
                            mh.needs_pm
                              ? "border border-amber-400 bg-amber-400/20 text-amber-200 hover:bg-amber-400/30"
                              : "border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700"
                          }`}
                        >
                          <RefreshCw className="h-3 w-3 md:h-2.5 md:w-2.5" />
                          <span>{lang === "ar" ? "تمت الصيانة" : "Maintenance done"}</span>
                        </button>

                        {/* Mold Edit Button */}
                        {matchingMold && (
                          <button
                            type="button"
                            data-testid={`btn-edit-mold-${mh.mold_id}`}
                            onClick={() => openQuickModal("mold", matchingMold)}
                            title={t.editMoldInline}
                            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg border border-slate-700 bg-slate-800 p-1.5 text-slate-300 transition hover:border-cyan-500 hover:text-cyan-300 md:min-h-0 md:min-w-0 md:p-1"
                          >
                            <Edit3 className="h-3.5 w-3.5 md:h-3 md:w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                      <span>
                        {mh.cavities} {uiLabel(lang, "cav")} • {mh.cycle_time_sec}s • {uiLabel(lang, mh.is_hot_runner ? "Hot-Runner" : "Cold-Runner")}
                      </span>
                      <span dir="ltr" className="font-mono">
                        {mh.current_shots.toLocaleString()} / {mh.maintenance_interval_shots.toLocaleString()} {uiLabel(lang, "shots")}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Pre-Solve Plant Anomaly Diagnostics */}
      {validation && (
        <div className="rounded-2xl border border-slate-800 bg-dios-panel p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h3 className="text-sm font-bold text-white">{t.diagnosticsTitle}</h3>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                  validation.ready
                    ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "border border-rose-500/40 bg-rose-500/15 text-rose-300"
                }`}
              >
                {validation.ready ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                {validation.ready ? t.readyBadge : t.blockedBadge}
              </span>
            </div>
          </div>

          {validation.issues.length === 0 ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>{t.noAnomalies}</span>
            </div>
          ) : (
            <div className="space-y-2">
              {validation.issues.map((issue, i) => (
                <div
                  key={`${issue.code}-${i}`}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-xs ${
                    issue.severity === "error"
                      ? "border-rose-500/40 bg-rose-500/10 text-rose-100"
                      : issue.severity === "warning"
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-100"
                        : "border-cyan-500/30 bg-cyan-500/10 text-cyan-100"
                  }`}
                >
                  {issue.severity === "error" ? (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                  ) : issue.severity === "warning" ? (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                  ) : (
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
                  )}
                  <div title={issue.code}>
                    {issue.entity_id && <span className="font-semibold" dir="ltr">{issue.entity_id}: </span>}
                    <span dir="auto">{issue.message}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

          </div>
          )}
        </section>
      )}
    </div>
  );
}

const URGENCY_CHIP: Record<AttentionUrgency, string> = {
  today: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  week: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  watch: "border-slate-600 bg-slate-800/60 text-slate-300",
};

const URGENCY_DOT: Record<AttentionUrgency, string> = {
  today: "bg-amber-400",
  week: "bg-sky-400",
  watch: "bg-slate-500",
};

/** Calm replacement for the old risk-score alarm: top 3 things to act on, one action each. */
function NeedsAttentionCard() {
  const {
    lang,
    currency,
    result,
    validation,
    setActiveView,
    openCopilotWithPrompt,
    navigateToStudioSubTab,
  } = useApp();
  const t = COPY[lang];
  const [showAll, setShowAll] = useState(false);
  if (!result) return null;

  const items = buildAttentionItems(result, validation, lang);
  const visible = showAll ? items : items.slice(0, 3);
  const money = (amt: number) =>
    formatMoney(convertCurrency(amt, result.currency, currency, result.fx_egp_per_sar), currency);

  const urgencyLabel: Record<AttentionUrgency, string> = {
    today: t.attnUrgToday,
    week: t.attnUrgWeek,
    watch: t.attnUrgWatch,
  };
  const actionLabel: Record<AttentionAction, string> = {
    people: t.attnActPeople,
    schedule: t.attnActSchedule,
    ask: t.attnActAsk,
    molds: t.attnActMolds,
    plantData: t.attnActPlantData,
  };
  const runAction = (action: AttentionAction, prompt?: string) => {
    if (action === "people") setActiveView("workforce");
    else if (action === "schedule") setActiveView("gantt");
    else if (action === "molds") navigateToStudioSubTab("molds");
    else if (action === "plantData") navigateToStudioSubTab("presses");
    else openCopilotWithPrompt(prompt ?? "");
  };

  return (
    <section
      data-testid="needs-attention"
      data-tour="needs-attention"
      className="min-w-0 rounded-2xl border border-slate-800 bg-dios-panel p-4 sm:p-5"
    >
      <div className="mb-3 min-w-0">
        <h2 className="text-sm font-bold text-white">{t.needsAttentionTitle}</h2>
        <p className="text-xs text-slate-400">{t.needsAttentionSub}</p>
      </div>

      {items.length === 0 ? (
        <div
          data-testid="attn-all-clear"
          className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{t.attnAllClear}</span>
        </div>
      ) : (
        <ul className="space-y-2">
          {visible.map((item) => (
            <li
              key={item.key}
              data-testid={`attn-item-${item.key}`}
              className="flex min-w-0 flex-col gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${URGENCY_DOT[item.urgency]}`} aria-hidden="true" />
                <div className="min-w-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-[13px] font-semibold text-slate-100">{item.title}</span>
                    <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${URGENCY_CHIP[item.urgency]}`}>
                      {urgencyLabel[item.urgency]}
                    </span>
                  </div>
                  <div className="mt-0.5 break-words text-xs text-slate-400">
                    <span dir="auto">{item.detail}</span>
                    {item.exposure > 0 && (
                      <>
                        {" · "}
                        <span dir="ltr" className="font-semibold text-slate-300">
                          {money(item.exposure)}
                        </span>{" "}
                        {t.attnAtRisk}
                      </>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                data-testid={`attn-action-${item.key}`}
                onClick={() => runAction(item.action, item.prompt)}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 md:min-h-[36px]"
              >
                <span>{actionLabel[item.action]}</span>
                <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {items.length > 3 && (
        <button
          type="button"
          data-testid="attn-show-all"
          aria-expanded={showAll}
          onClick={() => setShowAll((v) => !v)}
          className="mt-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-slate-300 hover:text-white md:min-h-[32px]"
        >
          <ChevronDown className={`h-4 w-4 shrink-0 transition ${showAll ? "rotate-180" : ""}`} />
          <span>
            {showAll ? t.attnShowLess : t.attnShowAll} <span dir="ltr">({items.length})</span>
          </span>
        </button>
      )}
    </section>
  );
}

/** One row per press: how the week is split between running, changeovers and stops. */
function PressWeekSnapshot() {
  const { lang, result, config, setActiveView } = useApp();
  const t = COPY[lang];
  if (!result) return null;
  const presses = result.optimized.press_summaries ?? [];
  if (presses.length === 0) return null;
  const horizon = Math.max(1, config.physics?.horizon_hrs ?? 168);
  const pct = (h: number) => Math.max(0, Math.min(100, (h / horizon) * 100));

  return (
    <section data-testid="press-snapshot" className="min-w-0 rounded-2xl border border-slate-800 bg-dios-panel p-4 sm:p-5">
      <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Factory className="h-4 w-4 shrink-0 text-indigo-400" />
          <h2 className="text-sm font-bold text-white">{t.pressSnapTitle}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-cyan-500" />{t.pressSnapRun}</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-amber-400" />{t.pressSnapChange}</span>
          <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-slate-500" />{t.pressSnapDown}</span>
        </div>
      </div>
      <ul className="space-y-2.5">
        {presses.map((p) => {
          const loadPct = Math.round(pct(p.run_hrs + p.changeover_hrs));
          return (
            <li key={p.machine_id} data-testid={`press-snap-${p.machine_id}`}>
              <button
                type="button"
                onClick={() => setActiveView("gantt")}
                className="block w-full min-w-0 rounded-lg px-1 py-1 text-start transition hover:bg-slate-900/70"
              >
                <div className="flex min-w-0 flex-col gap-0.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span dir="ltr" className="shrink-0 font-mono font-bold text-cyan-300">{p.machine_id}</span>
                    <span dir="ltr" className="min-w-0 truncate text-slate-400">{p.name}</span>
                  </span>
                  <span className="shrink-0 text-xs text-slate-300">
                    <span dir="ltr" className="font-mono">{Math.round(p.run_hrs)}</span> {t.pressSnapHoursRun} ·{" "}
                    <span dir="ltr" className="font-mono">{p.jobs_count}</span> {t.pressSnapJobs} ·{" "}
                    <span dir="ltr" className="font-mono">{loadPct}%</span>
                  </span>
                </div>
                <div className="mt-1.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div className="h-full bg-cyan-500" style={{ width: `${pct(p.run_hrs)}%` }} />
                  <div className="h-full bg-amber-400" style={{ width: `${pct(p.changeover_hrs)}%` }} />
                  <div className="h-full bg-slate-500" style={{ width: `${pct(p.downtime_hrs)}%` }} />
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** One calm line that matches the worst open item, so a solved plan never reads as all-good while something needs people. */
function PlanStatusLine() {
  const { lang, result, validation } = useApp();
  if (!result) return null;
  const health = planHealth(result, buildAttentionItems(result, validation, lang), lang);
  return (
    <div data-testid="plan-status-line" data-tone={health.tone} className="flex min-w-0 items-center gap-2 text-sm font-semibold">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${PLAN_HEALTH_DOT[health.tone]}`} aria-hidden="true" />
      <span className={PLAN_HEALTH_TEXT[health.tone]}>{health.label}</span>
    </div>
  );
}

/** Savings as one line on Today; the full money cards live on the Savings tab. */
function SavingsLine() {
  const { lang, currency, result, setActiveView } = useApp();
  const t = COPY[lang];
  if (!result) return null;
  const weekly = headlineSavings(result).weekly;
  if (weekly <= 0) return null;
  const amt = formatMoney(convertCurrency(weekly, result.currency, currency, result.fx_egp_per_sar), currency);
  const [before, after] = t.todaySavingsLine.split("{amt}");
  return (
    <button
      type="button"
      data-testid="today-savings-line"
      data-tour="money-summary"
      onClick={() => setActiveView("financials")}
      className="flex min-h-[44px] w-full min-w-0 items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-start text-sm text-emerald-100 transition hover:bg-emerald-500/15"
    >
      <span className="min-w-0">
        {before}
        <span dir="ltr" className="font-bold text-emerald-300">{amt}</span>
        {after}
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-300">
        {t.todaySavingsOpen}
        <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
      </span>
    </button>
  );
}

/** What each press runs first and next, with the next mold change, in plant words. */
function PressNowNext() {
  const { lang, result, setActiveView } = useApp();
  const t = COPY[lang];
  if (!result) return null;
  const queues = pressQueues(result.optimized);
  if (queues.length === 0) return null;
  return (
    <section data-testid="press-now-next" className="min-w-0 rounded-2xl border border-slate-800 bg-dios-panel p-4 sm:p-5">
      <div className="mb-3 flex min-w-0 items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-white">{t.todayNowNextTitle}</h2>
        <button
          type="button"
          onClick={() => setActiveView("gantt")}
          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg px-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200 md:min-h-[32px]"
        >
          {t.pressSnapOpen}
          <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
        </button>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {queues.map(({ press, entries }) => {
          const first = entries[0];
          const next = entries[1];
          const change = entries.find((e) => e.moldChange);
          const status =
            press.status === "down"
              ? { text: t.pressStopped, cls: "text-slate-300" }
              : press.status === "maintenance"
                ? { text: t.pressInMaintenance, cls: "text-amber-200" }
                : null;
          return (
            <li key={press.machine_id} data-testid={`press-now-${press.machine_id}`} className="min-w-0 rounded-xl border border-slate-800 bg-slate-900/60 p-3">
              <div className="flex min-w-0 items-baseline justify-between gap-2 text-sm">
                <span className="min-w-0 truncate font-semibold text-white">
                  <span dir="ltr">{press.machine_id}</span>
                  <span className="font-normal text-slate-400"> · <span dir="ltr">{press.tonnage} t</span></span>
                </span>
                {status && <span className={`shrink-0 text-xs font-semibold ${status.cls}`}>{status.text}</span>}
              </div>
              {first ? (
                <div className="mt-1.5 space-y-1 text-xs text-slate-300">
                  <div className="min-w-0 truncate">
                    <span className="font-semibold text-slate-100">{t.pressFirst}:</span>{" "}
                    <span dir="auto">{first.job.sku_name}</span>{" "}
                    <span dir="ltr" className="text-slate-400">({first.job.order_id})</span>
                  </div>
                  {next && (
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-slate-100">{t.pressNext}:</span>{" "}
                      <span dir="auto">{next.job.sku_name}</span>{" "}
                      <span dir="ltr" className="text-slate-400">{planClock(next.job.start_min, lang)}</span>
                    </div>
                  )}
                  {change && (
                    <div className="text-amber-200">
                      {fillTpl(t.pressMoldChangeAt, { time: planClock(change.job.setup_start_min, lang) })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-1.5 text-xs text-slate-400">{t.pressNoJobs}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
