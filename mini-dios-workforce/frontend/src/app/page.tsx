"use client";

import React from "react";
import { AlertCircle, ArrowLeft, CheckCircle2, Factory, Loader2, X } from "lucide-react";
import { BrandNewProjectHub } from "@/components/BrandNewProjectHub";
import { CopilotDrawer } from "@/components/CopilotDrawer";
import { CTPQuoterModal } from "@/components/CTPQuoterModal";
import { DataStudioView } from "@/components/DataStudioView";
import { DecisionCheckpointsDrawer } from "@/components/DecisionCheckpointsDrawer";
import { DecisionLoopStrip } from "@/components/DecisionLoopStrip";
import { DIBlueprintModal } from "@/components/DIBlueprintModal";
import { ExecutiveBriefModal } from "@/components/ExecutiveBriefModal";
import { ExecutivePrintReport } from "@/components/ExecutivePrintReport";
import { FinancialsView } from "@/components/FinancialsView";
import { GuidedTour } from "@/components/GuidedTour";
import { HistoricalBacktestModal } from "@/components/HistoricalBacktestModal";
import { LoginGate } from "@/components/LoginGate";
import { PilotOnboardingWizard } from "@/components/PilotOnboardingWizard";
import { ProductionGanttView } from "@/components/ProductionGanttView";
import { QuickAddModal } from "@/components/QuickAddModal";
import { ScopeView } from "@/components/ScopeView";
import { TopBar } from "@/components/TopBar";
import { WalkthroughBanner } from "@/components/WalkthroughBanner";
import { WhatsAppDispatchModal } from "@/components/WhatsAppDispatchModal";
import { WorkforceView } from "@/components/WorkforceView";
import { COPY } from "@/lib/i18n";
import { AppProvider, isAdminAuth, useApp } from "@/lib/store";

function DashboardShell() {
  const {
    lang,
    activeView,
    setActiveView,
    error,
    clearError,
    appliedDelta,
    clearAppliedDelta,
    checkpointToast,
    clearCheckpointToast,
    auth,
    authChecked,
    workspaceMode,
    projectView,
    optimizeFailed,
    solveBlocked,
    unsavedProject,
    optimizeError,
    retryOptimize,
    loading,
  } = useApp();
  const t = COPY[lang];
  const isAr = lang === "ar";

  if (!authChecked) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-[#060a13] px-4 text-slate-300">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950 shadow-lg shadow-cyan-500/20">
          <Factory className="h-6 w-6" />
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin text-cyan-400" />
          <span>{lang === "ar" ? "جارٍ فتح مصنعك..." : "Opening your plant..."}</span>
        </div>
      </div>
    );
  }

  if (auth.auth_enabled && !auth.authenticated) {
    return <LoginGate />;
  }

  const showDashboard = workspaceMode === "walkthrough" || projectView === "dashboard";
  // Technical "decision loop" telemetry is for admins; plant users get the plain money strip.
  const isAdmin = isAdminAuth(auth);

  return (
    <div className="flex min-h-dvh w-full max-w-full min-w-0 flex-col overflow-x-clip">
      <TopBar />
      {workspaceMode === "walkthrough" && <WalkthroughBanner />}
      {showDashboard && isAdmin && <DecisionLoopStrip />}
      <main className="mx-auto w-full max-w-[1440px] min-w-0 flex-1 px-3.5 py-4 sm:px-6 sm:py-6 print:hidden">
        {checkpointToast && (
          <div
            data-testid="global-checkpoint-toast"
            className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-100 shadow-lg shadow-emerald-950/20"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              <span>{checkpointToast}</span>
            </div>
            <button
              type="button"
              onClick={clearCheckpointToast}
              className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-emerald-200 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {error && (
          <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-xs text-rose-100">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={clearError}
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-rose-200 hover:text-white md:min-h-0 md:min-w-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {appliedDelta && (
          <div
            data-testid="dashboard-applied-delta-banner"
            className="mb-5 rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/15 via-cyan-500/10 to-slate-900/90 px-4 py-3 text-xs text-emerald-100 shadow-lg shadow-emerald-950/20"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs font-bold">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 font-sans text-xs font-bold text-emerald-200">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
                  <span>{isAr ? "طُبّق التغيير على الخطة" : "Change applied to the plan"}</span>
                </span>
                <span className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-1 text-slate-200">
                  {isAr ? "درجة الخطر" : "Risk score"}: <span className="text-slate-400">{appliedDelta.beforeRiskScore}</span> {isAr ? "←" : "→"}{" "}
                  <span className={deltaTone(appliedDelta.beforeRiskScore, appliedDelta.afterRiskScore, false)}>{appliedDelta.afterRiskScore}</span>
                </span>
                <span className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-1 text-slate-200">
                  {isAr ? "شحنات تصدير معرّضة للتأخير" : "Exports at risk"}: <span className="text-slate-400">{appliedDelta.beforeExportsAtRisk}</span> {isAr ? "←" : "→"}{" "}
                  <span className={deltaTone(appliedDelta.beforeExportsAtRisk, appliedDelta.afterExportsAtRisk, false)}>{appliedDelta.afterExportsAtRisk}</span>
                </span>
                <span className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-1 text-slate-200">
                  {isAr ? "تغطية الورديات" : "Shift coverage"}: <span className="text-slate-400">{appliedDelta.beforeCoveragePct.toFixed(1)}%</span> {isAr ? "←" : "→"}{" "}
                  <span className={deltaTone(appliedDelta.beforeCoveragePct, appliedDelta.afterCoveragePct, true)}>{appliedDelta.afterCoveragePct.toFixed(1)}%</span>
                </span>
                <span className="rounded-lg border border-slate-700/80 bg-slate-950/70 px-2.5 py-1 text-slate-200">
                  {isAr ? "ورديات ينقصها عمال" : "Short-staffed shifts"}: <span className="text-slate-400">{appliedDelta.beforeUnderstaffedSlots}</span> {isAr ? "←" : "→"}{" "}
                  <span className={deltaTone(appliedDelta.beforeUnderstaffedSlots, appliedDelta.afterUnderstaffedSlots, false)}>{appliedDelta.afterUnderstaffedSlots}</span>
                </span>
                {appliedDelta.workersAdded > 0 && (
                  <span className="rounded-lg border border-cyan-500/40 bg-cyan-500/15 px-2.5 py-1 text-cyan-200">
                    +{appliedDelta.workersAdded} {isAr ? "عمال احتياط" : "relief workers"} ({appliedDelta.beforeWorkersCount} {isAr ? "←" : "→"}{" "}
                    {appliedDelta.afterWorkersCount})
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveView("scope")}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    activeView === "scope"
                      ? "border-cyan-500/40 bg-cyan-500/20 text-cyan-200"
                      : "border-slate-700/80 bg-slate-900/80 text-slate-300 hover:border-cyan-500/40 hover:text-white"
                  }`}
                >
                  {t.navToday}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView("gantt")}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    activeView === "gantt"
                      ? "border-cyan-500/40 bg-cyan-500/20 text-cyan-200"
                      : "border-slate-700/80 bg-slate-900/80 text-slate-300 hover:border-cyan-500/40 hover:text-white"
                  }`}
                >
                  {t.navSchedule}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView("workforce")}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    activeView === "workforce"
                      ? "border-cyan-500/40 bg-cyan-500/20 text-cyan-200"
                      : "border-slate-700/80 bg-slate-900/80 text-slate-300 hover:border-cyan-500/40 hover:text-white"
                  }`}
                >
                  {t.navPeople}
                </button>
                <button
                  type="button"
                  data-testid="btn-dismiss-applied-delta"
                  onClick={clearAppliedDelta}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-white"
                  aria-label={isAr ? "إغلاق" : "Dismiss"}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {(isAr ? appliedDelta.ceilingNoteAr : appliedDelta.ceilingNoteEn) && (
              <div className="mt-2 rounded-xl border border-amber-500/35 bg-amber-500/15 px-3 py-1.5 text-xs text-amber-200">
                {isAr ? appliedDelta.ceilingNoteAr : appliedDelta.ceilingNoteEn}
              </div>
            )}
          </div>
        )}

        {workspaceMode === "project" && projectView === "hub" && <BrandNewProjectHub />}
        {workspaceMode === "project" && projectView === "wizard" && <PilotOnboardingWizard />}

        {showDashboard && workspaceMode === "project" && optimizeFailed && (
          <div
            role="status"
            data-testid="optimize-failed-banner"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-100"
          >
            <span className="min-w-0 flex-1 break-words font-semibold">
              {t.wizOptimizeFailed}
              {optimizeError ? ` ${optimizeError}` : ""}
            </span>
            <button
              type="button"
              data-testid="btn-retry-optimize"
              disabled={loading}
              onClick={() => void retryOptimize()}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-lg bg-amber-400 px-3.5 py-2 font-bold text-slate-950 hover:bg-amber-300 disabled:opacity-50 md:min-h-[36px]"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {t.wizRetryOptimize}
            </button>
          </div>
        )}

        {showDashboard && workspaceMode === "project" && solveBlocked && (
          <div
            role="status"
            data-testid="validation-blocked-banner"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-100"
          >
            <span className="min-w-0 flex-1 break-words font-semibold">{t.wizBlockedBanner}</span>
            <button
              type="button"
              data-testid="btn-open-studio-fix"
              onClick={() => setActiveView("studio")}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-lg bg-amber-400 px-3.5 py-2 font-bold text-slate-950 hover:bg-amber-300 md:min-h-[36px]"
            >
              {t.wizOpenStudio}
            </button>
          </div>
        )}

        {showDashboard && workspaceMode === "project" && unsavedProject && (
          <div
            role="status"
            data-testid="unsaved-project-notice"
            className="mb-5 rounded-xl border border-slate-600 bg-slate-800/70 px-4 py-3 text-xs font-semibold text-slate-200"
          >
            {t.wizUnsavedNotice}
          </div>
        )}

        {showDashboard && (
          <>
            <div className="w-full max-w-full min-w-0">
              {(activeView === "scope" || activeView === "console") && <ScopeView />}
              {activeView === "studio" && (
                <>
                  <button
                    type="button"
                    data-testid="btn-back-to-today"
                    onClick={() => setActiveView("scope")}
                    className="mb-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200 md:min-h-[32px]"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0 rtl:rotate-180" />
                    <span>{t.backToToday}</span>
                  </button>
                  <DataStudioView />
                </>
              )}
              {activeView === "gantt" && <ProductionGanttView />}
              {activeView === "financials" && <FinancialsView />}
              {activeView === "workforce" && <WorkforceView />}
            </div>
            <CopilotDrawer />
            <ExecutiveBriefModal />
            <HistoricalBacktestModal />
            <QuickAddModal />
            <DecisionCheckpointsDrawer />
            <CTPQuoterModal />
            <WhatsAppDispatchModal />
            <DIBlueprintModal />
            {workspaceMode === "walkthrough" && <GuidedTour />}
          </>
        )}
      </main>
      <ExecutivePrintReport />
      <footer className="border-t border-slate-800/70 px-4 pt-3 pb-24 text-center text-xs text-slate-400 lg:pb-3 print:hidden">
        {t.deterministicFooter}
      </footer>
    </div>
  );
}

/** Green when a number moved the right way, red when it got worse, grey when unchanged. */
function deltaTone(before: number, after: number, higherIsBetter: boolean): string {
  if (Math.abs(after - before) < 1e-9) return "text-slate-200";
  const better = higherIsBetter ? after > before : after < before;
  return better ? "text-emerald-300" : "text-rose-300";
}

export default function HomePage() {
  return (
    <AppProvider>
      <DashboardShell />
    </AppProvider>
  );
}
