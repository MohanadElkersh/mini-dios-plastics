"use client";

import React, { useState } from "react";
import { ArrowRight, CheckCircle2, FileUp, Loader2, Rocket, WifiOff } from "lucide-react";
import { COPY } from "@/lib/i18n";
import { useApp } from "@/lib/store";
import { PlantCsvImportModal } from "./PlantCsvImportModal";

function relativeTime(ts: number, t: (typeof COPY)["en"] | (typeof COPY)["ar"]): string {
  const mins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (mins < 1) return t.relJustNow;
  if (mins < 60) return t.relMin.replace("{n}", String(mins));
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return t.relHour.replace("{n}", String(hrs));
  return t.relDay.replace("{n}", String(Math.round(hrs / 24)));
}

export function BrandNewProjectHub() {
  const {
    lang,
    wizardDraft,
    openWizard,
    discardWizardDraft,
    enterWalkthrough,
    pilotListStatus,
    retryProspectBootstrap,
    loading,
  } = useApp();
  const t = COPY[lang];
  const [csvOpen, setCsvOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const checking = pilotListStatus === "idle";
  const degraded = pilotListStatus === "unavailable";
  if (checking) {
    return (
      <div data-testid="hub-checking" className="flex min-h-[40vh] items-center justify-center print:hidden">
        <Loader2 aria-label={t.hubChecking} className="h-6 w-6 animate-spin text-cyan-400" />
      </div>
    );
  }

  const milestones = [t.wizStep1, t.wizStep2, t.wizStep3, t.wizStep4, t.wizStep5, t.wizStep6];

  return (
    <section data-testid="project-hub" className="mx-auto w-full max-w-2xl min-w-0 space-y-4 print:hidden">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-6">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950">
            <Rocket className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-white sm:text-xl">{t.hubTitle}</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">{t.hubSubtitle}</p>
          </div>
        </div>

        {degraded && (
          <div
            role="status"
            data-testid="hub-degraded"
            className="mt-4 space-y-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100"
          >
            <p className="flex items-start gap-2 font-semibold">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span className="min-w-0 break-words">{t.hubDegraded}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                data-testid="hub-retry"
                disabled={loading}
                onClick={() => void retryProspectBootstrap()}
                className="min-h-[40px] rounded-lg border border-amber-400/50 px-3 py-1.5 font-bold hover:bg-amber-500/20 disabled:opacity-50"
              >
                {t.hubRetry}
              </button>
              <button
                type="button"
                data-testid="hub-degraded-walkthrough"
                onClick={() => void enterWalkthrough()}
                className="min-h-[40px] rounded-lg border border-slate-600 px-3 py-1.5 font-semibold text-slate-200 hover:bg-slate-800"
              >
                {t.hubOpenWalkthroughShort}
              </button>
            </div>
          </div>
        )}

        {wizardDraft && (
          <div data-testid="hub-resume" className="mt-4 rounded-xl border border-cyan-500/40 bg-cyan-500/10 p-3">
            <p className="break-words text-xs font-semibold text-cyan-100">
              {t.hubResume
                .replace("{n}", String(Math.min(5, wizardDraft.step)))
                .replace("{when}", relativeTime(wizardDraft.savedAt, t))}
            </p>
            {confirmDiscard ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-rose-100">
                <span className="min-w-0 flex-1">{t.wizDiscardConfirm}</span>
                <button
                  type="button"
                  data-testid="hub-discard-yes"
                  onClick={() => {
                    discardWizardDraft();
                    setConfirmDiscard(false);
                  }}
                  className="min-h-[36px] rounded-md bg-rose-500 px-3 py-1 font-bold text-slate-950 hover:bg-rose-400"
                >
                  {t.wsDeleteYes}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDiscard(false)}
                  className="min-h-[36px] rounded-md border border-slate-600 px-3 py-1 font-semibold text-slate-300 hover:bg-slate-800"
                >
                  {t.wsCancel}
                </button>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="hub-continue"
                  onClick={openWizard}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400"
                >
                  {t.hubContinue}
                  <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
                </button>
                <button
                  type="button"
                  data-testid="hub-discard"
                  onClick={() => setConfirmDiscard(true)}
                  className="min-h-[40px] rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  {t.hubDiscard}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="mt-5">
          <h3 className="mb-2 text-xs font-bold text-slate-200">{t.hubMilestones}</h3>
          <ol className="space-y-1.5">
            {milestones.map((m, i) => (
              <li key={i} className="flex min-w-0 items-center gap-2 text-xs text-slate-300">
                <span
                  dir="ltr"
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-slate-600 font-mono text-[10px] font-bold text-slate-400"
                >
                  {i + 1}
                </span>
                <span className="min-w-0 break-words">{m}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <button
            type="button"
            data-testid="hub-start-wizard"
            onClick={openWizard}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="min-w-0 truncate">{t.hubStart}</span>
          </button>
          <button
            type="button"
            data-testid="hub-upload-csv"
            onClick={() => setCsvOpen(true)}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-slate-600 bg-slate-950 px-5 py-2.5 text-sm font-semibold text-slate-100 hover:border-cyan-500/50 disabled:opacity-50"
          >
            <FileUp className="h-4 w-4 shrink-0 text-emerald-400" />
            <span className="min-w-0 truncate">{t.hubUpload}</span>
          </button>
        </div>
        <div className="mt-3">
          <button
            type="button"
            data-testid="hub-open-walkthrough"
            onClick={() => void enterWalkthrough()}
            className="min-h-[40px] text-start text-xs font-semibold text-cyan-300 underline hover:text-cyan-100"
          >
            {t.hubExplore}
          </button>
        </div>
      </div>
      <PlantCsvImportModal open={csvOpen} onClose={() => setCsvOpen(false)} />
    </section>
  );
}
