"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, X } from "lucide-react";
import { COPY } from "@/lib/i18n";
import { useApp } from "@/lib/store";
import type { ViewTab } from "@/lib/types";

export const TOUR_STORAGE_KEY = "dios_tour_v1_done";

interface TourStep {
  target: string;
  view: ViewTab;
  titleKey: "tour1Title" | "tour2Title" | "tour3Title";
  bodyKey: "tour1Body" | "tour2Body" | "tour3Body";
}

const STEPS: TourStep[] = [
  { target: "money-summary", view: "scope", titleKey: "tour1Title", bodyKey: "tour1Body" },
  { target: "gantt", view: "gantt", titleKey: "tour2Title", bodyKey: "tour2Body" },
  { target: "ctp-advisor", view: "scope", titleKey: "tour3Title", bodyKey: "tour3Body" },
];

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

function markDone() {
  try {
    window.localStorage.setItem(TOUR_STORAGE_KEY, "1");
  } catch {
    // storage unavailable (private mode) - tour just may show again
  }
}

function isDone(): boolean {
  try {
    return window.localStorage.getItem(TOUR_STORAGE_KEY) === "1";
  } catch {
    return true;
  }
}

export function GuidedTour() {
  const {
    lang,
    auth,
    authChecked,
    sessionExpired,
    result,
    tourOpen,
    startTour,
    closeTour,
    setActiveView,
    onboardingModalOpen,
    briefModalOpen,
    backtestModalOpen,
    activeQuickModal,
    checkpointsDrawerOpen,
    ctpModalOpen,
    whatsappModalOpen,
    adminPanelOpen,
    diBlueprintModalOpen,
    copilotOpen,
    workspaceMode,
  } = useApp();
  const t = COPY[lang];
  const isAr = lang === "ar";

  const [step, setStep] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [narrow, setNarrow] = useState(false);
  const [vh, setVh] = useState(800);
  const [vw, setVw] = useState(1200);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  const authed = authChecked && (!auth.auth_enabled || auth.authenticated);
  const anyModalOpen =
    onboardingModalOpen ||
    briefModalOpen ||
    backtestModalOpen ||
    !!activeQuickModal ||
    checkpointsDrawerOpen ||
    ctpModalOpen ||
    whatsappModalOpen ||
    adminPanelOpen ||
    diBlueprintModalOpen ||
    copilotOpen;
  const canShow = authed && !sessionExpired && !anyModalOpen && !!result && workspaceMode === "walkthrough";

  // Auto-start once per browser.
  useEffect(() => {
    if (!canShow || tourOpen) return;
    if (isDone()) return;
    const id = window.setTimeout(() => startTour(), 1200);
    return () => window.clearTimeout(id);
  }, [canShow, tourOpen, startTour]);

  const visible = tourOpen && canShow;
  const current = STEPS[step];

  // Reset to first step whenever the tour (re)opens.
  useEffect(() => {
    if (tourOpen) setStep(0);
  }, [tourOpen]);

  // Switch tab for the current step.
  useEffect(() => {
    if (visible) setActiveView(current.view);
  }, [visible, current.view, setActiveView]);

  const measure = useCallback(() => {
    setNarrow(window.innerWidth < 640);
    setVh(window.innerHeight);
    setVw(window.innerWidth);
    const el = document.querySelector<HTMLElement>(`[data-tour="${current.target}"]`);
    if (!el) {
      setBox(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setBox(null);
      return;
    }
    setBox({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [current.target]);

  // Scroll target into view and measure (after the tab switch renders).
  useLayoutEffect(() => {
    if (!visible) return;
    const timers: number[] = [];
    const run = () => {
      const el = document.querySelector<HTMLElement>(`[data-tour="${current.target}"]`);
      el?.scrollIntoView({ block: "center", behavior: "auto" });
      measure();
    };
    timers.push(window.setTimeout(run, 60));
    timers.push(window.setTimeout(run, 350));
    const onChange = () => measure();
    window.addEventListener("resize", onChange);
    window.addEventListener("scroll", onChange, true);
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener("resize", onChange);
      window.removeEventListener("scroll", onChange, true);
    };
  }, [visible, current.target, measure]);

  const finish = useCallback(() => {
    markDone();
    closeTour();
  }, [closeTour]);

  // Focus management + Esc.
  useEffect(() => {
    if (!visible) return;
    restoreFocusRef.current = document.activeElement as HTMLElement | null;
    const id = window.setTimeout(() => cardRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        finish();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("keydown", onKey);
      restoreFocusRef.current?.focus?.();
    };
  }, [visible, finish]);

  if (!visible) return null;

  const isLast = step === STEPS.length - 1;
  const showSpotlight = !!box && !narrow;
  const PAD = 8;
  const CARD_W = Math.min(360, vw - 24);

  let cardStyle: React.CSSProperties | undefined;
  if (showSpotlight && box) {
    const below = box.top + box.height + PAD + 200 < vh;
    const top = below ? box.top + box.height + PAD + 8 : Math.max(12, box.top - PAD - 8 - 200);
    const left = Math.min(Math.max(12, box.left), Math.max(12, vw - CARD_W - 12));
    cardStyle = { position: "fixed", top, left, width: CARD_W };
  }

  const Prev = isAr ? ArrowRight : ArrowLeft;
  const Next = isAr ? ArrowLeft : ArrowRight;

  return (
    <div data-testid="tour-root" className="fixed inset-0 z-[70] print:hidden" dir={isAr ? "rtl" : "ltr"}>
      {/* Click shield + dimming */}
      <div className={`absolute inset-0 ${showSpotlight ? "" : "bg-black/65"}`} aria-hidden="true" />
      {showSpotlight && box && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-xl ring-2 ring-cyan-400"
          style={{
            top: box.top - PAD,
            left: box.left - PAD,
            width: box.width + PAD * 2,
            height: box.height + PAD * 2,
            boxShadow: "0 0 0 9999px rgba(2, 6, 23, 0.72)",
          }}
        />
      )}

      <div
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        style={cardStyle}
        className={
          cardStyle
            ? "z-10 rounded-2xl border border-cyan-500/40 bg-[#0b1120] p-4 text-slate-200 shadow-2xl outline-none"
            : "fixed inset-x-0 bottom-0 z-10 mx-auto w-full max-w-md rounded-t-3xl border border-b-0 border-cyan-500/40 bg-[#0b1120] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] text-slate-200 shadow-2xl outline-none sm:bottom-auto sm:top-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border-b"
        }
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div dir="ltr" className="text-start font-mono text-[10px] text-slate-500">
              {step + 1} / {STEPS.length}
            </div>
            <h2 id="tour-title" className="mt-0.5 text-sm font-bold text-white">
              {t[current.titleKey]}
            </h2>
          </div>
          <button
            type="button"
            data-testid="tour-skip"
            onClick={finish}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
            <span>{t.tourSkip}</span>
          </button>
        </div>
        <p className="mt-1.5 break-words text-xs leading-relaxed text-slate-300">{t[current.bodyKey]}</p>

        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            data-testid="tour-back"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-semibold text-slate-200 hover:border-cyan-500/50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Prev className="h-3.5 w-3.5" />
            <span>{t.tourBack}</span>
          </button>
          {isLast ? (
            <button
              type="button"
              data-testid="tour-done"
              onClick={finish}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-cyan-500 px-4 text-xs font-bold text-slate-950 hover:bg-cyan-400"
            >
              <span>{t.tourDone}</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="tour-next"
              onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-cyan-500 px-4 text-xs font-bold text-slate-950 hover:bg-cyan-400"
            >
              <span>{t.tourNext}</span>
              <Next className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
