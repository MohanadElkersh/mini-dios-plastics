"use client";

import React, { useEffect, useState } from "react";
import {
  Boxes,
  CircleHelp,
  Cpu,
  Download,
  Factory,
  GanttChartSquare,
  GitBranch,
  Globe,
  Home,
  Layers,
  Loader2,
  LogOut,
  Moon,
  Play,
  RotateCcw,
  Settings2,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { downloadDiBlueprintArtifact } from "@/lib/api";
import { buildAttentionItems } from "@/lib/attention";
import { COPY, STATUS_LABELS } from "@/lib/i18n";
import { PLAN_HEALTH_DOT, PLAN_HEALTH_TEXT, planHealth } from "@/lib/planHealth";
import { useApp } from "@/lib/store";
import type { ViewTab } from "@/lib/types";
import { ShareMenu } from "./ShareMenu";
import { ShiftRulesPanel } from "./ShiftRulesPanel";
import { SolveModeToggle } from "./SolveModeToggle";
import { ThemeChoice, ThemeToggle } from "./ThemeToggle";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";

export function TopBar() {
  const {
    lang,
    setLang,
    currency,
    setCurrency,
    activeView,
    setActiveView,
    config,
    result,
    loading,
    validation,
    toggleRamadanMode,
    togglePeakTariffMode,
    toggleAutonomousPmMode,
    toggleContainerSyncMode,
    runSolve,
    setCopilotOpen,
    copilotOpen,
    startTour,
    auth,
    logout,
    resetHostedSandbox,
    activeEngine,
    isEngineOverride,
    diStandards,
    engineSwitching,
    adminPanelOpen,
    setAdminPanelOpen,
    switchOptimizationEngine,
    openDiBlueprintInspector,
    workspaceMode,
    projectView,
    plantSettingsOpen,
    setPlantSettingsOpen,
  } = useApp();
  const inHub = workspaceMode === "project" && projectView !== "dashboard";

  const t = COPY[lang];
  const [downloadingArtifact, setDownloadingArtifact] = useState<string | null>(null);

  const isAdmin = Boolean(
    auth.is_admin ||
      !auth.auth_enabled ||
      (auth.client_label && auth.client_label.toLowerCase() === "admin")
  );
  const isUemActive = activeEngine === "uem_di_v1";

  // Show the CP-SAT optimality gap (BestObjectiveBound vs. ObjectiveValue) only when the solve stopped at FEASIBLE
  const rawGapPct = result?.audit?.solver_params?.["optimality_gap_pct"];
  const feasibleGapPct: number | null =
    result?.status === "FEASIBLE"
      ? typeof rawGapPct === "number"
        ? rawGapPct
        : result.gap_pct ?? null
      : null;
  const gapLabel = feasibleGapPct !== null ? `${t.solveGapLabel} ${feasibleGapPct.toFixed(2)}%` : null;

  const handleDownloadBlueprint = async (fmt: "json" | "bpmn_xml" | "dmn_xml") => {
    if (downloadingArtifact) return;
    setDownloadingArtifact(fmt);
    try {
      await downloadDiBlueprintArtifact(fmt);
    } finally {
      setDownloadingArtifact(null);
    }
  };

  const planTime = (() => {
    if (!result?.created_at) return "";
    const iso = result.created_at;
    const d = new Date(/(Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`);
    if (Number.isNaN(d.getTime())) return "";
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  })();

  // Same count as the "Needs your attention" card on Today (one per kind of problem).
  const attentionItems = result ? buildAttentionItems(result, validation, lang) : [];
  const activeRiskCount = attentionItems.length;
  // One calm status that matches the worst open item on Today (never green beside a problem).
  const health = planHealth(result, attentionItems, lang);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);

  const modes = [
    {
      key: "peak",
      testId: "toggle-peak-tariff",
      label: t.peakTariff,
      on: Boolean(config.avoid_peak_tariff_hrs),
      toggle: togglePeakTariffMode,
      icon: <Zap className="h-4 w-4 text-emerald-400" />,
      onCls: "border-emerald-400/60 bg-emerald-500/20 text-emerald-200",
      pillCls: "bg-emerald-400 text-ink",
    },
    {
      key: "ramadan",
      testId: "toggle-ramadan",
      label: t.ramadanMode,
      on: Boolean(config.ramadan_shift_mode),
      toggle: toggleRamadanMode,
      icon: <Moon className="h-4 w-4 text-amber-400" />,
      onCls: "border-amber-400/60 bg-amber-500/20 text-amber-200",
      pillCls: "bg-amber-400 text-ink",
    },
    {
      key: "pm",
      testId: "toggle-auto-pm",
      label: t.autonomousPm,
      on: Boolean(config.autonomous_pm_window),
      toggle: toggleAutonomousPmMode,
      icon: <Wrench className="h-4 w-4 text-purple-400" />,
      onCls: "border-purple-400/60 bg-purple-500/20 text-purple-200",
      pillCls: "bg-purple-400 text-ink",
    },
    {
      key: "container",
      testId: "toggle-container-sync",
      label: t.containerSync,
      on: config.container_sync_enabled !== false,
      toggle: toggleContainerSyncMode,
      icon: <Boxes className="h-4 w-4 text-cyan-400" />,
      onCls: "border-cyan-400/60 bg-cyan-500/20 text-cyan-200",
      pillCls: "bg-cyan-400 text-ink",
    },
  ];
  const activeModes = modes.filter((m) => m.on);

  // The four daily tabs. Plant data lives under the plant menu; What-if lives inside Ask.
  const navItems: { id: ViewTab; label: string; icon: React.ReactNode }[] = [
    { id: "scope", label: t.navToday, icon: <Home className="h-4 w-4 shrink-0" /> },
    { id: "gantt", label: t.navSchedule, icon: <GanttChartSquare className="h-4 w-4 shrink-0" /> },
    { id: "workforce", label: t.navPeople, icon: <Users className="h-4 w-4 shrink-0" /> },
    { id: "financials", label: t.navMoney, icon: <TrendingUp className="h-4 w-4 shrink-0" /> },
  ];

  // Close the settings panel on Escape
  useEffect(() => {
    if (!plantSettingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPlantSettingsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [plantSettingsOpen, setPlantSettingsOpen]);

  const runDisabled = loading || (validation !== null && !validation.ready);
  const iconBtn =
    "inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 transition hover:border-cyan-500/50 hover:text-white lg:min-h-[34px] lg:min-w-[34px]";

  return (
    <>
      <header className="relative z-30 w-full max-w-full overflow-x-clip border-b border-slate-800/90 bg-dios-chrome/95 backdrop-blur lg:sticky lg:top-0 print:hidden">
        <div className="mx-auto flex w-full max-w-[1440px] min-w-0 flex-wrap items-center gap-2 px-3 py-2 sm:px-6 lg:gap-3 lg:py-2.5">
          {/* Brand */}
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-ink shadow-lg shadow-cyan-500/20">
              <Factory className="h-5 w-5" />
            </div>
            <h1 className="hidden text-sm font-bold tracking-tight text-white 2xl:block">Mini-DIOS</h1>
          </div>

          {/* Plant menu (switch plant, new plant, plant data, checkpoints) */}
          <div className="min-w-0 flex-1 lg:flex-none">
            <WorkspaceSwitcher />
          </div>

          {/* Desktop tabs */}
          {!inHub && (
            <nav aria-label="Workspace Views" className="hidden min-w-0 items-center gap-1 lg:flex">
              {navItems.map((tab) => {
                const active = activeView === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    data-testid={`tab-${tab.id}`}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setActiveView(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold transition ${
                      active
                        ? "bg-cyan-500/15 text-cyan-200 ring-1 ring-cyan-500/40"
                        : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                    }`}
                  >
                    {tab.icon}
                    <span>{tab.label}</span>
                    {tab.id === "scope" && activeRiskCount > 0 && (
                      <span data-testid="today-attention-count" className="rounded-full bg-amber-400/15 px-1.5 py-0.5 font-mono text-xs font-bold text-amber-200">
                        {activeRiskCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          )}

          {/* Active-mode chips (only when a mode is on) */}
          {!inHub && activeModes.length > 0 && (
            <div className="hidden min-w-0 items-center gap-1.5 xl:flex" data-testid="active-mode-chips">
              {activeModes.map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setPlantSettingsOpen(true)}
                  title={`${m.label}: ${t.stateOn}`}
                  aria-label={`${m.label}: ${t.stateOn}`}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900/80 px-2 py-0.5 text-xs font-semibold text-slate-300 hover:border-cyan-500/50"
                >
                  <span className="[&>svg]:h-3 [&>svg]:w-3">{m.icon}</span>
                  <span className="hidden max-w-[7.5rem] truncate min-[1400px]:inline">{m.label}</span>
                </button>
              ))}
            </div>
          )}

          {/* Utility cluster */}
          <div className="ms-auto flex shrink-0 items-center gap-1.5 lg:gap-2">
            {!inHub && result && (
              <span
                data-testid="plan-status-pill"
                title={`${STATUS_LABELS[lang][result.status] ?? result.status} • ${result.solve_time_ms} ms • ${result.run_id}`}
                className="hidden items-center gap-1.5 text-xs text-slate-400 2xl:inline-flex"
              >
                <span aria-hidden className={`h-2 w-2 rounded-full ${PLAN_HEALTH_DOT[health.tone]}`} />
                <span className={PLAN_HEALTH_TEXT[health.tone]}>{health.label}</span>
                {planTime && <span dir="ltr" className="font-mono">{planTime}</span>}
                {gapLabel && (
                  <span data-testid="status-pill-gap" dir="ltr" className="font-mono text-amber-300">
                    {gapLabel}
                  </span>
                )}
              </span>
            )}

            <button
              type="button"
              data-testid="toggle-lang"
              onClick={() => setLang(lang === "en" ? "ar" : "en")}
              className={`${iconBtn} gap-1.5 px-2.5 text-xs font-semibold`}
            >
              <Globe className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
              <span>{lang === "en" ? "ع" : "EN"}</span>
            </button>

            {/* On narrow phones the switch lives in Plant settings > Display, so the plant name keeps its room. */}
            <ThemeToggle className={`${iconBtn} max-sm:hidden`} />

            {!inHub && (
              <>
                <button
                  type="button"
                  data-testid="btn-open-copilot"
                  data-tour="ctp-advisor"
                  onClick={() => setCopilotOpen(true)}
                  title={t.askBtnTitle}
                  className="hidden items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-200 transition hover:bg-cyan-500/20 hover:text-white lg:inline-flex"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                  <span>{t.askBtn}</span>
                </button>
                <div className="hidden lg:block">
                  <ShareMenu />
                </div>
                <button
                  type="button"
                  data-testid="tour-replay"
                  onClick={startTour}
                  title={t.helpTourBtn}
                  aria-label={t.helpTourBtn}
                  className="hidden min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 transition hover:border-cyan-500/50 hover:text-white lg:inline-flex"
                >
                  <CircleHelp className="h-4 w-4 shrink-0 text-cyan-400" />
                </button>
              </>
            )}

            <button
              type="button"
              data-testid="btn-plant-settings"
              aria-label={t.plantSettingsBtn}
              title={t.plantSettingsBtn}
              onClick={() => setPlantSettingsOpen(true)}
              className={`${iconBtn} relative`}
            >
              <Settings2 className="h-4 w-4 text-cyan-400" />
              {!inHub && activeModes.length > 0 && (
                <span className="absolute -end-1 -top-1 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-cyan-500 px-1 font-mono text-xs font-bold text-ink">
                  {activeModes.length}
                </span>
              )}
            </button>

            {!inHub && (
              <button
                type="button"
                data-testid="btn-run-solve"
                disabled={runDisabled}
                onClick={() => void runSolve()}
                aria-label={t.runOptimize}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-ink transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-[34px] lg:px-3.5"
              >
                {loading ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <Play className="h-3.5 w-3.5 shrink-0" />}
                <span className="max-[359px]:sr-only">{loading ? t.solving : t.runOptimize}</span>
              </button>
            )}

            {auth.auth_enabled && auth.authenticated && (
              <button
                type="button"
                data-testid="btn-sign-out"
                onClick={() => void logout()}
                aria-label={t.signOutBtn}
                title={auth.client_label ? `${t.signOutBtn} (${auth.client_label})` : t.signOutBtn}
                className="hidden items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-rose-500/50 hover:text-rose-200 lg:inline-flex"
              >
                <LogOut className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden 2xl:inline">{t.signOutBtn}</span>
              </button>
            )}
          </div>
        </div>

        {config.ramadan_shift_mode && (
          <div className="border-t border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-center text-xs font-medium text-amber-200">
            {t.ramadanBanner}
          </div>
        )}
        {config.autonomous_pm_window && (
          <div className="border-t border-purple-500/30 bg-purple-500/10 px-4 py-1.5 text-center text-xs font-medium text-purple-200">
            {t.autonomousPmBanner}
          </div>
        )}
      </header>

      {/* Plant settings panel: modes, currency, session (all screen sizes) */}
      {plantSettingsOpen && (
        <div
          data-testid="plant-settings-panel"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-stretch sm:justify-end"
        >
          <div className="fixed inset-0" onClick={() => setPlantSettingsOpen(false)} />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.plantSettingsBtn}
            className="relative z-10 flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-slate-700/80 bg-dios-deep shadow-2xl sm:h-dvh sm:max-h-dvh sm:max-w-sm sm:rounded-none sm:border-s sm:border-t-0"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <h2 className="text-sm font-bold text-white">{t.plantSettingsBtn}</h2>
              <button
                type="button"
                data-testid="btn-close-plant-settings"
                aria-label={lang === "ar" ? "إغلاق" : "Close"}
                onClick={() => setPlantSettingsOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
              {!inHub && (
                <section className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t.plantSettingsModes}</h3>
                  {modes.map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      data-testid={m.testId}
                      disabled={loading}
                      onClick={() => void m.toggle()}
                      className={`flex min-h-[48px] w-full items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold transition disabled:opacity-60 ${
                        m.on ? m.onCls : "border-slate-700 bg-slate-900 text-slate-200"
                      }`}
                    >
                      <span className="inline-flex items-center gap-2.5">
                        {m.icon}
                        <span>{m.label}</span>
                      </span>
                      <span className={`rounded-md px-2 py-0.5 text-xs font-bold ${m.on ? m.pillCls : "bg-slate-800 text-slate-400"}`}>
                        {m.on ? t.stateOn : t.stateOff}
                      </span>
                    </button>
                  ))}
                </section>
              )}

              <section className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t.plantSettingsDisplay}</h3>
                <div className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-xs font-semibold">
                  {(["SAR", "EGP"] as const).map((cur) => (
                    <button
                      key={cur}
                      type="button"
                      data-testid={`currency-${cur}`}
                      onClick={() => setCurrency(cur)}
                      className={`min-h-[40px] rounded-md px-4 py-1 transition ${
                        currency === cur ? "bg-cyan-500 text-ink" : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {cur}
                    </button>
                  ))}
                </div>
                <div>
                  <ThemeChoice />
                </div>
              </section>

              {!inHub && (
                <section className="space-y-2 border-t border-slate-800 pt-4" data-testid="settings-shift-rules">
                  <ShiftRulesPanel />
                </section>
              )}

              {!inHub && (
                <section className="space-y-2 border-t border-slate-800 pt-4" data-testid="settings-how-it-works">
                  <button
                    type="button"
                    data-testid="btn-how-it-works"
                    aria-expanded={howItWorksOpen}
                    onClick={() => setHowItWorksOpen((v) => !v)}
                    className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-cyan-500/50"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Cpu className="h-4 w-4 text-cyan-400" />
                      {t.howItWorksBtn}
                    </span>
                    <span aria-hidden className="text-slate-400">{howItWorksOpen ? "−" : "+"}</span>
                  </button>
                  {howItWorksOpen && (
                    <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs leading-relaxed text-slate-300">
                      <p className="text-slate-400">{t.howItWorksIntro}</p>
                      {lang === "ar" ? (
                        <ul className="list-disc space-y-1.5 ps-4">
                          <li>تُحسب الخطة بمحرّك جدولة رياضي (Google OR-Tools CP-SAT)، لا بالذكاء الاصطناعي، فتعطي البيانات نفسها النتيجة نفسها في كل مرة.</li>
                          <li>القواعد الصارمة لا تُكسر أبداً: سعة كل مكبس وحمولته، توافق القالب مع المكبس، وقت تغيير القالب والتجفيف، صيانة القالب عند 95% من عدد الطلقات، ومواعيد التصدير.</li>
                          <li>بعد ذلك يوازن المحرّك بين التسليم في الموعد وتكلفة الكهرباء والعمالة والمخزون حسب الأولويات في إعدادات المصنع.</li>
                          {result && (
                            <li dir="auto">
                              {(STATUS_LABELS.ar[result.status] ?? result.status)} • {result.solve_time_ms} ms
                              {gapLabel ? ` • ${gapLabel}` : ""}
                            </li>
                          )}
                        </ul>
                      ) : (
                        <ul className="list-disc space-y-1.5 ps-4">
                          <li>The plan is calculated by a scheduling engine (Google OR-Tools CP-SAT), not by AI, so the same data always gives the same plan.</li>
                          <li>Hard rules are never broken: each press&apos;s capacity and tonnage, which molds fit which press, mold change and drying time, mold maintenance at 95% of shots, and export ship dates.</li>
                          <li>Within those rules it balances on-time delivery against power, labor and stock costs, using the priorities in plant settings.</li>
                          {result && (
                            <li dir="auto">
                              {(STATUS_LABELS.en[result.status] ?? result.status)} • {result.solve_time_ms} ms
                              {gapLabel ? ` • ${gapLabel}` : ""}
                            </li>
                          )}
                        </ul>
                      )}
                    </div>
                  )}
                </section>
              )}

              {!inHub && (
                <div className="space-y-2 lg:hidden">
                  <ShareMenu variant="list" onAction={() => setPlantSettingsOpen(false)} />
                  <button
                    type="button"
                    data-testid="mobile-tour-replay"
                    onClick={() => {
                      setPlantSettingsOpen(false);
                      startTour();
                    }}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-cyan-500/50 hover:text-white"
                  >
                    <CircleHelp className="h-4 w-4 text-cyan-400" />
                    <span>{t.helpTourBtn}</span>
                  </button>
                </div>
              )}

              <section className="space-y-2 border-t border-slate-800 pt-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t.plantSettingsSession}</h3>
                {result && !inHub && (
                  <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-xs text-slate-300">
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden className={`h-2 w-2 rounded-full ${PLAN_HEALTH_DOT[health.tone]}`} />
                      <span className={`font-bold ${PLAN_HEALTH_TEXT[health.tone]}`}>{health.label}</span>
                    </span>
                    <span dir="ltr" className="font-mono text-xs text-slate-400">
                      {isAdmin ? `${result.solve_time_ms} ms${gapLabel ? ` • ${gapLabel}` : ""} • ${result.run_id}` : planTime}
                    </span>
                  </div>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    data-testid="btn-admin-menu"
                    onClick={() => {
                      setPlantSettingsOpen(false);
                      setAdminPanelOpen(true);
                    }}
                    className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2.5 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500/20"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Layers className="h-4 w-4 text-cyan-400" />
                      <span>{t.adminPanelTitle}</span>
                    </span>
                    <span
                      dir="ltr"
                      className={`rounded-md px-2 py-0.5 font-mono text-xs font-bold ${
                        isUemActive ? "bg-emerald-400 text-ink" : "bg-slate-800 text-cyan-300"
                      }`}
                    >
                      {isUemActive ? "UEM+DI" : "Legacy"}
                    </span>
                  </button>
                )}
                {auth.auth_enabled && auth.authenticated && (
                  <>
                    {auth.client_label && (
                      <div
                        data-testid="hosted-client-badge"
                        className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200"
                      >
                        <UserCheck className="h-4 w-4 text-emerald-400" />
                        <span className="truncate">{auth.client_label}</span>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-testid="btn-reset-sandbox"
                        disabled={loading}
                        onClick={() => {
                          if (window.confirm(t.sandboxResetConfirm)) {
                            setPlantSettingsOpen(false);
                            void resetHostedSandbox();
                          }
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>{t.sandboxResetBtn}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="mobile-btn-sign-out"
                        onClick={() => {
                          setPlantSettingsOpen(false);
                          void logout();
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-rose-200 hover:border-rose-500/50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>{t.signOutBtn}</span>
                      </button>
                    </div>
                  </>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {/* Phone bottom bar: four tabs + Ask, one short word each */}
      <nav
        hidden={inHub}
        aria-label="Workspace Views"
        data-testid="mobile-bottom-action-bar"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-800/90 bg-dios-chrome/95 px-1.5 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] shadow-2xl backdrop-blur-md lg:hidden print:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 gap-1">
          {navItems.map((tab) => {
            const active = activeView === tab.id && !copilotOpen;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`mobile-tab-${tab.id}`}
                aria-current={active ? "page" : undefined}
                onClick={() => setActiveView(tab.id)}
                className={`relative flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-xs font-semibold transition ${
                  active ? "bg-cyan-500/15 text-cyan-200" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <span className="[&>svg]:h-5 [&>svg]:w-5">{tab.icon}</span>
                <span className="max-w-full truncate">{tab.label}</span>
                {tab.id === "scope" && activeRiskCount > 0 && (
                  <span className="absolute end-2 top-1 h-2 w-2 rounded-full bg-amber-400" />
                )}
              </button>
            );
          })}
          <button
            type="button"
            data-testid="mobile-btn-open-copilot"
            data-tour="ctp-advisor"
            onClick={() => setCopilotOpen(true)}
            title={t.askBtnTitle}
            className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-xs font-bold transition ${
              copilotOpen ? "bg-cyan-500 text-ink" : "bg-cyan-500/10 text-cyan-200"
            }`}
          >
            <Sparkles className="h-5 w-5" />
            <span className="max-w-full truncate">{t.askBtn}</span>
          </button>
        </div>
      </nav>

      {/* Admin Control & Solver Engine Switcher Modal (Strictly Admin-Gated) */}
      {isAdmin && adminPanelOpen && (
        <div
          data-testid="admin-engine-modal"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <div
            className="fixed inset-0"
            onClick={() => setAdminPanelOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border-t border-slate-700/80 bg-dios-deep shadow-2xl sm:rounded-2xl sm:border"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-500/40 bg-cyan-500/15 text-cyan-300">
                  <Layers className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-white">{t.adminPanelTitle}</h2>
                  <p className="mt-0.5 text-xs text-slate-400">{t.adminPanelSubtitle}</p>
                </div>
              </div>
              <button
                type="button"
                data-testid="btn-close-admin-modal"
                onClick={() => setAdminPanelOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 space-y-4 overflow-y-auto p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
              {/* Optimization Engine (Live Demo Switch) Card */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">{t.adminEngineCardTitle}</span>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${
                      isEngineOverride
                        ? "border-amber-500/40 bg-amber-500/15 text-amber-200"
                        : "border-slate-700 bg-slate-800 text-slate-300"
                    }`}
                  >
                    {isEngineOverride ? t.adminEngineLiveOverride : t.adminEngineServerDefault}
                  </span>
                </div>

                {/* Status Pill */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span
                    data-testid="admin-active-engine-badge"
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${
                      isUemActive
                        ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-200"
                        : "border-amber-500/45 bg-amber-500/15 text-amber-200"
                    }`}
                  >
                    <Cpu className="h-3.5 w-3.5 shrink-0" />
                    <span>{isUemActive ? t.adminEngineUemBadge : t.adminEngineLegacyBadge}</span>
                  </span>

                  {isEngineOverride && (
                    <button
                      type="button"
                      data-testid="btn-engine-reset-default"
                      disabled={engineSwitching || loading}
                      onClick={() => void switchOptimizationEngine("default")}
                      className="text-xs font-semibold text-cyan-300 underline decoration-cyan-500/50 underline-offset-4 transition hover:text-cyan-200 disabled:opacity-50"
                    >
                      {t.adminEngineResetDefault}
                    </button>
                  )}
                </div>

                {/* Bilingual Segmented Toggle Switch */}
                <div className="mt-3.5 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-1">
                  <button
                    type="button"
                    data-testid="btn-engine-legacy"
                    disabled={engineSwitching || loading}
                    onClick={() => void switchOptimizationEngine("legacy_cpsat_v1")}
                    className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition disabled:opacity-50 ${
                      !isUemActive
                        ? "bg-amber-500 text-ink shadow-md shadow-amber-500/20"
                        : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                    }`}
                  >
                    <span>{t.adminEngineOptLegacy}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="btn-engine-uem"
                    disabled={engineSwitching || loading}
                    onClick={() => void switchOptimizationEngine("uem_di_v1")}
                    className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition disabled:opacity-50 ${
                      isUemActive
                        ? "bg-emerald-400 text-ink shadow-md shadow-emerald-500/20"
                        : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                    }`}
                  >
                    <span>{t.adminEngineOptUem}</span>
                  </button>
                </div>

                {/* Tiered CP-SAT Solve Budget Toggle (Deep Optimal / Fast Demo) */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-400">{t.solveModeLabel}</span>
                  <SolveModeToggle testId="admin-solve-mode" />
                </div>

                {/* Inline Re-solving Spinner */}
                {engineSwitching && (
                  <div
                    data-testid="admin-engine-resolving-spinner"
                    className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs font-semibold text-cyan-200"
                  >
                    <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
                    <span>{t.adminEngineResolving}</span>
                  </div>
                )}

                {/* Active DI Standards Pills */}
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {diStandards.map((std) => (
                    <span
                      key={std}
                      dir="ltr"
                      className="rounded-md border border-slate-800 bg-slate-950/80 px-2 py-0.5 font-mono text-xs text-slate-400"
                    >
                      {std}
                    </span>
                  ))}
                </div>

                {/* Open Visual DI Blueprint Inspector Trigger */}
                <button
                  type="button"
                  data-testid="btn-admin-open-di-inspector"
                  onClick={() => {
                    setAdminPanelOpen(false);
                    openDiBlueprintInspector("causal");
                  }}
                  className="mt-3.5 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-cyan-500/45 bg-cyan-500/15 px-3.5 py-2 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500/25 hover:text-white"
                >
                  <GitBranch className="h-4 w-4 text-cyan-300" />
                  <span>{t.adminOpenDiInspectorBtn}</span>
                </button>
              </div>

              {/* 1-Click 5-Layer DI Standards Export Buttons */}
              <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
                <div className="mb-2.5 text-xs font-bold text-slate-200">{t.adminDiExportsLabel}</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <button
                    type="button"
                    data-testid="btn-export-di-json"
                    disabled={downloadingArtifact !== null}
                    onClick={() => void handleDownloadBlueprint("json")}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-cyan-200 transition hover:border-cyan-500/50 hover:text-white disabled:opacity-50"
                  >
                    {downloadingArtifact === "json" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5 text-cyan-400" />
                    )}
                    <span>{t.adminExportJsonBlueprint}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="btn-export-di-bpmn"
                    disabled={downloadingArtifact !== null}
                    onClick={() => void handleDownloadBlueprint("bpmn_xml")}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:border-emerald-500/50 hover:text-white disabled:opacity-50"
                  >
                    {downloadingArtifact === "bpmn_xml" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                    <span dir="ltr">{t.adminExportBpmnXml}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="btn-export-di-dmn"
                    disabled={downloadingArtifact !== null}
                    onClick={() => void handleDownloadBlueprint("dmn_xml")}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-purple-200 transition hover:border-purple-500/50 hover:text-white disabled:opacity-50"
                  >
                    {downloadingArtifact === "dmn_xml" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5 text-purple-400" />
                    )}
                    <span dir="ltr">{t.adminExportDmnXml}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
