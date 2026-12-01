"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileUp,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { SessionExpiredError, validatePilotWizardApi } from "@/lib/api";
import { COPY, DAY_NAMES_I18N } from "@/lib/i18n";
import {
  type ClientIssue,
  buildWizardRequest,
  emptyMold,
  emptyOrder,
  emptyPress,
  num,
  runHours,
  sampleWizardData,
  stepHasErrors,
  validateWizardClient,
  WIZARD_COLORS,
  WIZARD_RESINS,
} from "@/lib/pilotWizard";
import { useApp } from "@/lib/store";
import type {
  PilotWizardIssue,
  PilotWizardResponse,
  WizardData,
  WizardMoldForm,
  WizardOrderForm,
  WizardPressForm,
} from "@/lib/types";
import { PlantCsvImportModal } from "./PlantCsvImportModal";

type Copy = (typeof COPY)["en"] | (typeof COPY)["ar"];
const REVIEW_STEP = 6;

function useSlowFlag(active: boolean, ms = 8000): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!active) {
      setSlow(false);
      return;
    }
    const id = window.setTimeout(() => setSlow(true), ms);
    return () => window.clearTimeout(id);
  }, [active, ms]);
  return slow;
}

function fillParams(tpl: string, params?: Record<string, string | number>): string {
  if (!params) return tpl;
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ""));
}

function stepName(t: Copy, step: number): string {
  return [t.wizStep1, t.wizStep2, t.wizStep3, t.wizStep4, t.wizStep5, t.wizStep6][step - 1] ?? "";
}

// --------------------------------------------------------------------------------------------
// Small presentational helpers
// --------------------------------------------------------------------------------------------
const inputCls =
  "mt-1 w-full min-w-0 rounded-lg border bg-slate-950 px-2.5 py-2 text-xs font-normal text-slate-100 placeholder:text-slate-600 focus:outline-none";

function FieldShell(props: {
  label: string;
  issues: ClientIssue[];
  t: Copy;
  hint?: string;
  children: (cls: string) => React.ReactNode;
}) {
  const err = props.issues.find((i) => i.severity === "error");
  const warn = props.issues.find((i) => i.severity === "warning");
  const shown = err ?? warn;
  const border = err
    ? "border-rose-500/70 focus:border-rose-400"
    : warn
    ? "border-amber-500/60 focus:border-amber-400"
    : "border-slate-700 focus:border-cyan-500/60";
  const dict = props.t as unknown as Record<string, string>;
  return (
    <label className="block min-w-0 text-[11px] font-semibold text-slate-400">
      <span className="block break-words">{props.label}</span>
      {props.children(`${inputCls} ${border}`)}
      {props.hint && !shown && <span className="mt-0.5 block text-[10px] font-normal text-slate-500">{props.hint}</span>}
      {shown && (
        <span
          role={err ? "alert" : undefined}
          className={`mt-0.5 block break-words text-[10px] font-medium ${err ? "text-rose-300" : "text-amber-300"}`}
        >
          {fillParams(dict["wizv" + shown.code] ?? shown.code, shown.params)}
        </span>
      )}
    </label>
  );
}

function TextField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  issues: ClientIssue[];
  t: Copy;
  type?: "text" | "number" | "date";
  ltr?: boolean;
  hint?: string;
  maxLength?: number;
  placeholder?: string;
  testId?: string;
}) {
  return (
    <FieldShell label={props.label} issues={props.issues} t={props.t} hint={props.hint}>
      {(cls) => (
        <input
          type={props.type ?? "text"}
          inputMode={props.type === "number" ? "decimal" : undefined}
          step={props.type === "number" ? "any" : undefined}
          dir={props.ltr || props.type === "number" || props.type === "date" ? "ltr" : undefined}
          data-testid={props.testId}
          maxLength={props.maxLength}
          value={props.value}
          placeholder={props.placeholder}
          onChange={(e) => props.onChange(e.target.value)}
          className={`${cls} ${props.ltr || props.type === "number" || props.type === "date" ? "text-start" : ""}`}
        />
      )}
    </FieldShell>
  );
}

function SelectField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  issues: ClientIssue[];
  t: Copy;
  testId?: string;
}) {
  return (
    <FieldShell label={props.label} issues={props.issues} t={props.t}>
      {(cls) => (
        <select
          data-testid={props.testId}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          className={cls}
        >
          {props.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </FieldShell>
  );
}

function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void; testId?: string }) {
  return (
    <label className="flex min-h-[40px] min-w-0 cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-300">
      <input
        type="checkbox"
        data-testid={props.testId}
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
        className="h-4 w-4 shrink-0 accent-cyan-500"
      />
      <span className="min-w-0 break-words">{props.label}</span>
    </label>
  );
}

function RowCard(props: {
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  onDelete: () => void;
  errorCount: number;
  warnCount: number;
  t: Copy;
  testId: string;
  children: React.ReactNode;
}) {
  const { t } = props;
  return (
    <div
      data-testid={props.testId}
      className={`min-w-0 rounded-xl border bg-slate-950/60 ${
        props.errorCount > 0 ? "border-rose-500/40" : props.warnCount > 0 ? "border-amber-500/40" : "border-slate-800"
      }`}
    >
      <div className="flex min-w-0 items-center gap-1 px-2.5 py-1.5">
        <button
          type="button"
          onClick={props.onToggle}
          aria-expanded={props.open}
          className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 text-start"
        >
          <span className="min-w-0 flex-1">
            <span dir="auto" className="block truncate text-xs font-bold text-slate-100">
              {props.title}
            </span>
            {props.summary && (
              <span dir="ltr" className="block truncate text-start font-mono text-[10px] text-slate-500">
                {props.summary}
              </span>
            )}
          </span>
          {props.errorCount > 0 && (
            <span className="shrink-0 rounded-full bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-300">
              {props.errorCount}
            </span>
          )}
          {props.errorCount === 0 && props.warnCount > 0 && (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          )}
          {props.open ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-slate-500" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
          )}
        </button>
        <button
          type="button"
          aria-label={t.wizDeleteRow}
          title={t.wizDeleteRow}
          onClick={props.onDelete}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-rose-300 md:h-8 md:w-8"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      {props.open && <div className="border-t border-slate-800 px-2.5 py-2.5">{props.children}</div>}
    </div>
  );
}

// --------------------------------------------------------------------------------------------
// Wizard
// --------------------------------------------------------------------------------------------
export function PilotOnboardingWizard() {
  const {
    lang,
    wizardDraft,
    updateWizardDraft,
    discardWizardDraft,
    closeWizard,
    completeWizard,
    wizardPhase,
    enterWalkthrough,
    wizardDraftSaveFailed,
  } = useApp();
  const t = COPY[lang];

  const draft = wizardDraft;
  const data: WizardData | null = draft?.data ?? null;
  const step = draft?.step ?? 1;
  const maxStep = draft?.maxStep ?? 1;

  const [csvOpen, setCsvOpen] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmSample, setConfirmSample] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({});
  const initRowsRef = useRef(false);

  const issues = useMemo(() => (data ? validateWizardClient(data) : []), [data]);

  // Open rows that already have blocking errors when a restored draft is first shown.
  useEffect(() => {
    if (initRowsRef.current || !data) return;
    initRowsRef.current = true;
    const next: Record<string, boolean> = {};
    for (const i of issues) if (i.severity === "error" && i.row !== null) next[`${i.section}:${i.row}`] = true;
    setOpenRows(next);
  }, [data, issues]);

  const update = useCallback(
    (fn: (d: WizardData) => WizardData) => {
      updateWizardDraft((d) => ({ ...d, data: fn(d.data) }));
    },
    [updateWizardDraft]
  );

  const setStep = useCallback(
    (n: number) => {
      updateWizardDraft((d) => ({ ...d, step: n, maxStep: Math.max(d.maxStep, n) }));
      setShowErrors(false);
      setConfirmDiscard(false);
      if (typeof window !== "undefined") window.scrollTo({ top: 0 });
    },
    [updateWizardDraft]
  );

  const firstBadStep = useMemo(() => {
    for (let s = 1; s <= 5; s++) if (stepHasErrors(issues, s)) return s;
    return null;
  }, [issues]);

  const canGoTo = (n: number): boolean =>
    n === step || n < step || (n <= maxStep && n <= (firstBadStep ?? REVIEW_STEP));

  const next = () => {
    if (stepHasErrors(issues, step)) {
      setShowErrors(true);
      // Reveal rows with errors on this step.
      setOpenRows((prev) => {
        const n = { ...prev };
        for (const i of issues) if (i.step === step && i.severity === "error" && i.row !== null) n[`${i.section}:${i.row}`] = true;
        return n;
      });
      return;
    }
    setStep(Math.min(REVIEW_STEP, step + 1));
  };

  const issuesFor = (section: string, row: number | null, field: string): ClientIssue[] =>
    issues.filter((i) => i.section === section && i.row === row && i.field === field);
  const rowCounts = (section: string, row: number) => ({
    errors: issues.filter((i) => i.section === section && i.row === row && i.severity === "error").length,
    warns: issues.filter((i) => i.section === section && i.row === row && i.severity === "warning").length,
  });
  const sectionIssues = (section: string): ClientIssue[] =>
    issues.filter((i) => i.section === section && i.row === null && i.field === null);

  const toggleRow = (key: string) => setOpenRows((p) => ({ ...p, [key]: !p[key] }));
  const removeRowKeys = (section: string, index: number) =>
    setOpenRows((prev) => {
      const n: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(prev)) {
        const [sec, idxStr] = k.split(":");
        const idx = Number(idxStr);
        if (sec !== section) n[k] = v;
        else if (idx < index) n[k] = v;
        else if (idx > index) n[`${sec}:${idx - 1}`] = v;
      }
      return n;
    });

  if (!data) return null;

  const cur = data.plant.currency;
  const busy = wizardPhase !== "idle";
  const sectionErrorNote = (section: string) => {
    const list = sectionIssues(section).filter((i) => i.severity === "error");
    if (list.length === 0 || !showErrors) return null;
    return (
      <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
        {fillParams((t as unknown as Record<string, string>)["wizv" + list[0].code] ?? list[0].code, list[0].params)}
      </p>
    );
  };

  // ---- Step bodies -------------------------------------------------------------------------
  const csvShortcut = (
    <button
      type="button"
      data-testid="wizard-csv-shortcut"
      onClick={() => setCsvOpen(true)}
      className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-[11px] font-semibold text-emerald-200 hover:border-emerald-500/50 sm:w-auto"
    >
      <FileUp className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
      <span className="min-w-0 truncate">{t.wizCsvShortcut}</span>
    </button>
  );

  const renderPlant = () => {
    const p = data.plant;
    const setP = (patch: Partial<WizardData["plant"]>) => update((d) => ({ ...d, plant: { ...d.plant, ...patch } }));
    return (
      <div className="space-y-3">
        <TextField
          t={t}
          label={t.wizPlantName}
          value={p.name}
          maxLength={60}
          onChange={(v) => setP({ name: v })}
          issues={issuesFor("plant", null, "name")}
          placeholder={t.wizPlantNamePh}
          testId="wiz-plant-name"
        />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="min-w-0">
            <span className="block text-[11px] font-semibold text-slate-400">{t.wizCurrency}</span>
            <div className="mt-1 inline-flex min-h-[40px] items-center rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs font-semibold">
              {(["SAR", "EGP"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  data-testid={`wiz-currency-${c}`}
                  onClick={() => {
                    const patch: Partial<WizardData["plant"]> = { currency: c };
                    // Swap only the untouched default tariff so a typed value is never overwritten.
                    if (c === "EGP" && p.tariff.trim() === "0.32") patch.tariff = "2.0";
                    if (c === "SAR" && p.tariff.trim() === "2.0") patch.tariff = "0.32";
                    setP(patch);
                  }}
                  className={`min-h-[34px] rounded-md px-3 py-1 ${
                    p.currency === c ? "bg-cyan-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
          {p.currency === "EGP" && (
            <TextField
              t={t}
              type="number"
              label={t.wizFx}
              value={p.fx}
              onChange={(v) => setP({ fx: v })}
              issues={issuesFor("plant", null, "fx")}
            />
          )}
          <TextField
            t={t}
            type="date"
            label={t.wizPlanStart}
            value={p.planStart}
            onChange={(v) => setP({ planStart: v })}
            issues={issuesFor("plant", null, "planStart")}
            testId="wiz-plan-start"
          />
          <TextField
            t={t}
            type="number"
            label={t.wizHorizon}
            value={p.horizon}
            onChange={(v) => setP({ horizon: v })}
            issues={issuesFor("plant", null, "horizon")}
            hint="24 - 336"
            testId="wiz-horizon"
          />
          <TextField
            t={t}
            type="number"
            label={t.wizShiftsPerDay}
            value={p.shiftsPerDay}
            onChange={(v) => setP({ shiftsPerDay: v })}
            issues={issuesFor("plant", null, "shiftsPerDay")}
          />
          <TextField
            t={t}
            type="number"
            label={t.wizShiftHours}
            value={p.shiftHours}
            onChange={(v) => setP({ shiftHours: v })}
            issues={issuesFor("plant", null, "shiftHours")}
          />
        </div>
        <p className="text-[10px] text-slate-500">{t.wizShiftNote}</p>

        <div>
          <span className="block text-[11px] font-semibold text-slate-400">{t.wizWeeklyOff}</span>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {Array.from({ length: 7 }, (_, i) => {
              const on = p.weeklyOff.includes(i);
              return (
                <button
                  key={i}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setP({ weeklyOff: on ? p.weeklyOff.filter((x) => x !== i) : [...p.weeklyOff, i].sort((a, b) => a - b) })
                  }
                  className={`min-h-[36px] rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                    on
                      ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                      : "border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {DAY_NAMES_I18N[lang][i]}
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-[10px] text-slate-500">{t.wizWeeklyOffNote}</p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <TextField
            t={t}
            type="number"
            label={`${t.wizTariff} (${cur})`}
            value={p.tariff}
            onChange={(v) => setP({ tariff: v })}
            issues={issuesFor("plant", null, "tariff")}
            testId="wiz-tariff"
          />
          <TextField
            t={t}
            type="number"
            label={t.wizPeakMult}
            value={p.peakMult}
            onChange={(v) => setP({ peakMult: v })}
            issues={issuesFor("plant", null, "peakMult")}
          />
          <TextField
            t={t}
            type="number"
            label={t.wizPeakStart}
            value={p.peakStart}
            onChange={(v) => setP({ peakStart: v })}
            issues={issuesFor("plant", null, "peakStart")}
            hint="0 - 23"
          />
          <TextField
            t={t}
            type="number"
            label={t.wizPeakEnd}
            value={p.peakEnd}
            onChange={(v) => setP({ peakEnd: v })}
            issues={issuesFor("plant", null, "peakEnd")}
            hint="1 - 24"
          />
        </div>
        <Toggle label={t.wizAvoidPeak} checked={p.avoidPeak} onChange={(v) => setP({ avoidPeak: v })} />
      </div>
    );
  };

  const setPress = (i: number, patch: Partial<WizardPressForm>) =>
    update((d) => ({ ...d, presses: d.presses.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));

  const renderPresses = () => (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">{csvShortcut}</div>
      {sectionErrorNote("presses")}
      {data.presses.length === 0 && <p className="text-[11px] text-slate-500">{t.wizNoPressesYet}</p>}
      {data.presses.map((r, i) => {
        const c = rowCounts("presses", i);
        return (
          <RowCard
            key={i}
            t={t}
            testId={`wiz-press-${i}`}
            title={r.id.trim() || t.wizNewPress}
            summary={[r.tonnage && `${r.tonnage} t`, r.cost && `${r.cost} ${cur}/h`].filter(Boolean).join(" | ")}
            open={!!openRows[`presses:${i}`]}
            onToggle={() => toggleRow(`presses:${i}`)}
            onDelete={() => {
              update((d) => ({ ...d, presses: d.presses.filter((_, k) => k !== i) }));
              removeRowKeys("presses", i);
            }}
            errorCount={c.errors}
            warnCount={c.warns}
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <TextField t={t} ltr label={t.wizPressId} value={r.id} maxLength={32} onChange={(v) => setPress(i, { id: v })} issues={issuesFor("presses", i, "id")} testId={`wiz-press-id-${i}`} />
              <TextField t={t} label={t.wizName} value={r.name} maxLength={60} onChange={(v) => setPress(i, { name: v })} issues={[]} />
              <TextField t={t} type="number" label={t.wizTonnage} value={r.tonnage} onChange={(v) => setPress(i, { tonnage: v })} issues={issuesFor("presses", i, "tonnage")} testId={`wiz-press-tonnage-${i}`} />
              <TextField t={t} type="number" label={`${t.wizHourlyCost} (${cur})`} value={r.cost} onChange={(v) => setPress(i, { cost: v })} issues={issuesFor("presses", i, "cost")} testId={`wiz-press-cost-${i}`} />
              <TextField t={t} type="number" label={t.wizEnergy} value={r.energy} onChange={(v) => setPress(i, { energy: v })} issues={issuesFor("presses", i, "energy")} />
              <div className="flex items-end">
                <Toggle label={t.wizHotRunnerPress} checked={r.hotRunner} onChange={(v) => setPress(i, { hotRunner: v })} />
              </div>
            </div>
            <div className="mt-2.5">
              <span className="block text-[11px] font-semibold text-slate-400">{t.wizMaintenance}</span>
              {r.maint.map((w, j) => (
                <div key={j} className="mt-1.5 flex min-w-0 items-start gap-1.5">
                  <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5">
                    <TextField
                      t={t}
                      type="number"
                      label={t.wizMaintStart}
                      value={w.start}
                      onChange={(v) => setPress(i, { maint: r.maint.map((x, k) => (k === j ? { ...x, start: v } : x)) })}
                      issues={issuesFor("presses", i, `maint${j}`)}
                    />
                    <TextField
                      t={t}
                      type="number"
                      label={t.wizMaintEnd}
                      value={w.end}
                      onChange={(v) => setPress(i, { maint: r.maint.map((x, k) => (k === j ? { ...x, end: v } : x)) })}
                      issues={[]}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={t.wizDeleteRow}
                    onClick={() => setPress(i, { maint: r.maint.filter((_, k) => k !== j) })}
                    className="mt-5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-rose-300"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setPress(i, { maint: [...r.maint, { start: "", end: "" }] })}
                className="mt-1.5 inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:text-white"
              >
                <Plus className="h-3 w-3" />
                {t.wizAddMaint}
              </button>
              {issuesFor("presses", i, "maint").map((x, k) => (
                <p key={k} className="mt-1 text-[10px] text-amber-300">
                  {fillParams((t as unknown as Record<string, string>)["wizv" + x.code], x.params)}
                </p>
              ))}
            </div>
          </RowCard>
        );
      })}
      <button
        type="button"
        data-testid="wiz-add-press"
        onClick={() => {
          update((d) => ({ ...d, presses: [...d.presses, emptyPress()] }));
          setOpenRows((p) => ({ ...p, [`presses:${data.presses.length}`]: true }));
        }}
        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-cyan-500/50 bg-cyan-500/5 px-3 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-500/10"
      >
        <Plus className="h-4 w-4" />
        {t.wizAddPress}
      </button>
    </div>
  );

  const setMold = (i: number, patch: Partial<WizardMoldForm>) =>
    update((d) => ({ ...d, molds: d.molds.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));

  const renderMolds = () => {
    const pressIds = data.presses.map((p) => p.id.trim()).filter(Boolean);
    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">{csvShortcut}</div>
        {sectionErrorNote("molds")}
        {data.molds.length === 0 && <p className="text-[11px] text-slate-500">{t.wizNoMoldsYet}</p>}
        {data.molds.map((r, i) => {
          const c = rowCounts("molds", i);
          return (
            <RowCard
              key={i}
              t={t}
              testId={`wiz-mold-${i}`}
              title={r.id.trim() || t.wizNewMold}
              summary={[r.reqTonnage && `${r.reqTonnage} t`, r.cavities && `${r.cavities} cav`, r.cycle && `${r.cycle} s`]
                .filter(Boolean)
                .join(" | ")}
              open={!!openRows[`molds:${i}`]}
              onToggle={() => toggleRow(`molds:${i}`)}
              onDelete={() => {
                update((d) => ({ ...d, molds: d.molds.filter((_, k) => k !== i) }));
                removeRowKeys("molds", i);
              }}
              errorCount={c.errors}
              warnCount={c.warns}
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <TextField t={t} ltr label={t.wizMoldId} value={r.id} maxLength={32} onChange={(v) => setMold(i, { id: v })} issues={issuesFor("molds", i, "id")} testId={`wiz-mold-id-${i}`} />
                <TextField t={t} label={t.wizName} value={r.name} maxLength={60} onChange={(v) => setMold(i, { name: v })} issues={[]} />
                <TextField t={t} type="number" label={t.wizReqTonnage} value={r.reqTonnage} onChange={(v) => setMold(i, { reqTonnage: v })} issues={issuesFor("molds", i, "reqTonnage")} testId={`wiz-mold-tonnage-${i}`} />
                <TextField t={t} type="number" label={t.wizCavities} value={r.cavities} onChange={(v) => setMold(i, { cavities: v })} issues={issuesFor("molds", i, "cavities")} testId={`wiz-mold-cav-${i}`} />
                <TextField t={t} type="number" label={t.wizCycle} value={r.cycle} onChange={(v) => setMold(i, { cycle: v })} issues={issuesFor("molds", i, "cycle")} testId={`wiz-mold-cycle-${i}`} />
                <TextField t={t} type="number" label={t.wizMoldChangeover} value={r.changeover} onChange={(v) => setMold(i, { changeover: v })} issues={issuesFor("molds", i, "changeover")} />
                <SelectField
                  t={t}
                  label={t.wizDefaultResin}
                  value={r.resin}
                  onChange={(v) => setMold(i, { resin: v })}
                  options={WIZARD_RESINS.map((x) => ({ value: x, label: x }))}
                  issues={[]}
                />
                <TextField t={t} ltr label={t.wizMasterbatch} value={r.masterbatch} maxLength={32} onChange={(v) => setMold(i, { masterbatch: v })} issues={[]} />
                <TextField t={t} type="number" label={t.wizShots} value={r.shots} onChange={(v) => setMold(i, { shots: v })} issues={issuesFor("molds", i, "shots")} />
                <TextField t={t} type="number" label={t.wizPmInterval} value={r.pmInterval} onChange={(v) => setMold(i, { pmInterval: v })} issues={issuesFor("molds", i, "pmInterval")} />
                <TextField t={t} type="number" label={t.wizPmHours} value={r.pmHours} onChange={(v) => setMold(i, { pmHours: v })} issues={issuesFor("molds", i, "pmHours")} />
                <div className="flex items-end">
                  <Toggle label={t.wizHotRunnerMold} checked={r.hotRunner} onChange={(v) => setMold(i, { hotRunner: v })} />
                </div>
              </div>
              <div className="mt-2.5">
                <span className="block text-[11px] font-semibold text-slate-400">{t.wizCompatible}</span>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {pressIds.length === 0 && <span className="text-[10px] text-slate-500">{t.wizNoPressesYet}</span>}
                  {pressIds.map((pid) => {
                    const on = r.compatible.includes(pid);
                    return (
                      <button
                        key={pid}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          setMold(i, { compatible: on ? r.compatible.filter((x) => x !== pid) : [...r.compatible, pid] })
                        }
                        className={`min-h-[36px] max-w-full truncate rounded-lg border px-2.5 py-1 font-mono text-[11px] font-semibold ${
                          on
                            ? "border-cyan-400/60 bg-cyan-500/20 text-cyan-200"
                            : "border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        <span dir="ltr">{pid}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1 text-[10px] text-slate-500">{t.wizCompatibleNote}</p>
                {[...issuesFor("molds", i, "compatible")].map((x, k) => (
                  <p key={k} className={`mt-1 text-[10px] ${x.severity === "error" ? "text-rose-300" : "text-amber-300"}`}>
                    {fillParams((t as unknown as Record<string, string>)["wizv" + x.code], x.params)}
                  </p>
                ))}
              </div>
            </RowCard>
          );
        })}
        <button
          type="button"
          data-testid="wiz-add-mold"
          onClick={() => {
            update((d) => ({ ...d, molds: [...d.molds, emptyMold()] }));
            setOpenRows((p) => ({ ...p, [`molds:${data.molds.length}`]: true }));
          }}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-cyan-500/50 bg-cyan-500/5 px-3 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-500/10"
        >
          <Plus className="h-4 w-4" />
          {t.wizAddMold}
        </button>
      </div>
    );
  };

  const renderChangeover = () => {
    const c = data.changeover;
    const setC = (patch: Partial<WizardData["changeover"]>) => update((d) => ({ ...d, changeover: { ...d.changeover, ...patch } }));
    const F = (label: string, key: keyof WizardData["changeover"]) => (
      <TextField
        t={t}
        type="number"
        label={label}
        value={c[key]}
        onChange={(v) => setC({ [key]: v })}
        issues={issuesFor("changeover", null, key)}
        testId={`wiz-co-${key}`}
      />
    );
    return (
      <div className="space-y-3">
        <p className="text-[11px] leading-relaxed text-slate-400">{t.wizChangeoverIntro}</p>
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
          <h4 className="mb-1.5 text-xs font-bold text-slate-200">{t.wizL2d}</h4>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {F(t.wizPurgeMins, "l2dMins")}
            {F(t.wizPurgeKg, "l2dKg")}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
          <h4 className="mb-1.5 text-xs font-bold text-slate-200">{t.wizD2l}</h4>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {F(t.wizPurgeMins, "d2lMins")}
            {F(t.wizPurgeKg, "d2lKg")}
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
          <h4 className="mb-1.5 text-xs font-bold text-slate-200">{t.wizInc}</h4>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {F(t.wizPurgeMins, "incMins")}
            {F(t.wizPurgeKg, "incKg")}
          </div>
        </div>
      </div>
    );
  };

  const setOrder = (i: number, patch: Partial<WizardOrderForm>) =>
    update((d) => ({ ...d, orders: d.orders.map((r, k) => (k === i ? { ...r, ...patch } : r)) }));

  const renderOrders = () => {
    const moldOpts = [
      { value: "", label: t.wizPickMold },
      ...data.molds.filter((m) => m.id.trim()).map((m) => ({ value: m.id.trim(), label: m.id.trim() })),
    ];
    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">{csvShortcut}</div>
        {sectionErrorNote("orders")}
        {data.orders.length === 0 && <p className="text-[11px] text-slate-500">{t.wizNoOrdersYet}</p>}
        {data.orders.map((r, i) => {
          const c = rowCounts("orders", i);
          const mold = data.molds.find((m) => m.id.trim() === r.moldId && r.moldId !== "");
          const rh = runHours(r, mold);
          return (
            <RowCard
              key={i}
              t={t}
              testId={`wiz-order-${i}`}
              title={r.id.trim() || t.wizNewOrder}
              summary={[r.moldId, r.qty && `${r.qty} pcs`, rh !== null && `~${rh.toFixed(1)} h`].filter(Boolean).join(" | ")}
              open={!!openRows[`orders:${i}`]}
              onToggle={() => toggleRow(`orders:${i}`)}
              onDelete={() => {
                update((d) => ({ ...d, orders: d.orders.filter((_, k) => k !== i) }));
                removeRowKeys("orders", i);
              }}
              errorCount={c.errors}
              warnCount={c.warns}
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <TextField t={t} ltr label={t.wizOrderId} value={r.id} maxLength={32} onChange={(v) => setOrder(i, { id: v })} issues={issuesFor("orders", i, "id")} testId={`wiz-order-id-${i}`} />
                <TextField t={t} label={t.wizCustomer} value={r.customer} maxLength={60} onChange={(v) => setOrder(i, { customer: v })} issues={[]} />
                <SelectField t={t} label={t.wizOrderMold} value={r.moldId} onChange={(v) => setOrder(i, { moldId: v })} options={moldOpts} issues={issuesFor("orders", i, "moldId")} testId={`wiz-order-mold-${i}`} />
                <SelectField t={t} label={t.wizResin} value={r.resin} onChange={(v) => setOrder(i, { resin: v })} options={WIZARD_RESINS.map((x) => ({ value: x, label: x }))} issues={issuesFor("orders", i, "resin")} />
                <SelectField
                  t={t}
                  label={t.wizColor}
                  value={r.color}
                  onChange={(v) => setOrder(i, { color: v })}
                  options={WIZARD_COLORS.map((x) => ({ value: x, label: x }))}
                  issues={issuesFor("orders", i, "color")}
                />
                <TextField t={t} type="number" label={t.wizQty} value={r.qty} onChange={(v) => setOrder(i, { qty: v })} issues={issuesFor("orders", i, "qty")} testId={`wiz-order-qty-${i}`} />
                <TextField t={t} type="number" label={t.wizWeight} value={r.weight} onChange={(v) => setOrder(i, { weight: v })} issues={issuesFor("orders", i, "weight")} testId={`wiz-order-weight-${i}`} />
                <TextField t={t} type="date" label={t.wizDueDate} value={r.dueDate} onChange={(v) => setOrder(i, { dueDate: v })} issues={issuesFor("orders", i, "dueDate")} testId={`wiz-order-due-${i}`} />
                <TextField t={t} type="number" label={t.wizDueHour} value={r.dueHour} onChange={(v) => setOrder(i, { dueHour: v })} issues={issuesFor("orders", i, "dueHour")} hint="0 - 24" />
                <TextField t={t} type="number" label={`${t.wizPrice} (${cur})`} value={r.price} onChange={(v) => setOrder(i, { price: v })} issues={[]} />
                <TextField t={t} type="number" label={t.wizDiscount} value={r.discount} onChange={(v) => setOrder(i, { discount: v })} issues={issuesFor("orders", i, "discount")} />
                <TextField t={t} type="number" label={`${t.wizPenalty} (${cur})`} value={r.penalty} onChange={(v) => setOrder(i, { penalty: v })} issues={[]} hint={fillParams(t.wizPenaltyDefault, { n: cur === "EGP" ? Math.round(300 * (num(data.plant.fx) ?? 13)) : 300, cur })} placeholder={String(cur === "EGP" ? Math.round(300 * (num(data.plant.fx) ?? 13)) : 300)} />
              </div>
              <div className="mt-2 rounded-lg border border-slate-800 bg-slate-900/60 p-2">
                <Toggle label={t.wizIsExport} checked={r.isExport} onChange={(v) => setOrder(i, { isExport: v })} />
                {r.isExport && (
                  <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <TextField t={t} type="number" label={t.wizBuffer} value={r.buffer} onChange={(v) => setOrder(i, { buffer: v })} issues={issuesFor("orders", i, "buffer")} hint="0 - 72" />
                    <TextField t={t} ltr label={t.wizContainer} value={r.container} maxLength={32} onChange={(v) => setOrder(i, { container: v })} issues={issuesFor("orders", i, "container")} />
                  </div>
                )}
              </div>
              {rh !== null && (
                <p data-testid={`wiz-order-runhours-${i}`} className="mt-2 text-[11px] font-semibold text-cyan-200">
                  {t.wizRunHours} <span dir="ltr" className="font-mono">{rh.toFixed(1)} h</span>
                </p>
              )}
            </RowCard>
          );
        })}
        <button
          type="button"
          data-testid="wiz-add-order"
          onClick={() => {
            update((d) => ({ ...d, orders: [...d.orders, emptyOrder(d.plant.planStart)] }));
            setOpenRows((p) => ({ ...p, [`orders:${data.orders.length}`]: true }));
          }}
          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-dashed border-cyan-500/50 bg-cyan-500/5 px-3 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-500/10"
        >
          <Plus className="h-4 w-4" />
          {t.wizAddOrder}
        </button>
      </div>
    );
  };

  const checklist = [
    { step: 1, label: t.wizStep1, detail: data.plant.name.trim() ? "" : "-" },
    { step: 2, label: t.wizStep2, detail: String(data.presses.length) },
    { step: 3, label: t.wizStep3, detail: String(data.molds.length) },
    { step: 4, label: t.wizStep4, detail: "" },
    { step: 5, label: t.wizStep5, detail: String(data.orders.length) },
  ];

  return (
    <section data-testid="pilot-wizard" className="mx-auto w-full max-w-3xl min-w-0 space-y-3 print:hidden">
      {/* Header */}
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-white sm:text-lg">{t.wizTitle}</h2>
          <p data-testid="wizard-step-label" className="text-xs font-semibold text-cyan-300">
            {fillParams(t.wizStepOf, { n: step > 5 ? 5 : step })} {step <= 5 ? `- ${stepName(t, step)}` : `- ${t.wizStep6}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="wizard-fill-sample"
            disabled={busy}
            onClick={() => {
              const hasData = data.presses.length + data.molds.length + data.orders.length > 0 || data.plant.name.trim() !== "";
              if (hasData && !confirmSample) {
                setConfirmSample(true);
                return;
              }
              setConfirmSample(false);
              const sample = sampleWizardData();
              updateWizardDraft((d) => ({ ...d, data: sample, step: 1, maxStep: REVIEW_STEP }));
              setOpenRows({});
              setShowErrors(false);
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span>{confirmSample ? t.wizFillSampleConfirm : t.wizFillSample}</span>
          </button>
          <button
            type="button"
            data-testid="wizard-close"
            disabled={busy}
            onClick={closeWizard}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-300 hover:text-white disabled:opacity-50"
          >
            <X className="h-3.5 w-3.5 shrink-0" />
            <span>{t.wizSaveExit}</span>
          </button>
        </div>
      </div>
      {confirmSample && (
        <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">{t.wizFillSampleWarn}</p>
      )}
      {wizardDraftSaveFailed ? (
        <p role="status" data-testid="wizard-draft-save-failed" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-100">
          {t.wizDraftSaveFailed}
        </p>
      ) : (
        <p className="text-[10px] text-slate-500">{t.wizDraftNote}</p>
      )}

      {/* Stepper */}
      <nav aria-label={t.wizTitle} className="grid grid-cols-6 gap-1.5" data-testid="wizard-stepper">
        {[1, 2, 3, 4, 5, 6].map((n) => {
          const active = n === step;
          const enabled = canGoTo(n) && !busy;
          const done = n < REVIEW_STEP && n <= maxStep && !stepHasErrors(issues, n) && n !== step;
          return (
            <button
              key={n}
              type="button"
              data-testid={`wizard-step-${n}`}
              disabled={!enabled}
              aria-current={active ? "step" : undefined}
              onClick={() => setStep(n)}
              title={stepName(t, n)}
              className={`flex min-h-[44px] min-w-0 flex-col items-center justify-center rounded-lg border px-0.5 py-1 text-[10px] font-bold transition ${
                active
                  ? "border-cyan-400/70 bg-cyan-500/20 text-cyan-100"
                  : done
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                  : "border-slate-700 bg-slate-900 text-slate-400"
              } disabled:cursor-not-allowed disabled:opacity-40`}
            >
              <span dir="ltr" className="font-mono text-xs">{done ? "OK" : n === 6 ? "6" : n}</span>
              <span className="hidden max-w-full truncate px-0.5 sm:block">{stepName(t, n)}</span>
            </button>
          );
        })}
      </nav>

      {/* Live completeness checklist */}
      <ul data-testid="wizard-checklist" className="flex flex-wrap gap-1.5">
        {checklist.map((c) => {
          const bad = stepHasErrors(issues, c.step);
          return (
            <li
              key={c.step}
              className={`inline-flex min-w-0 max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                bad ? "border-slate-700 bg-slate-900 text-slate-400" : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
              }`}
            >
              {bad ? <XCircle className="h-3 w-3 shrink-0" /> : <CheckCircle2 className="h-3 w-3 shrink-0" />}
              <span className="truncate">{c.label}</span>
              {c.detail && <span dir="ltr" className="font-mono">{c.detail}</span>}
            </li>
          );
        })}
      </ul>

      {/* Step body */}
      <div className="min-w-0 rounded-2xl border border-slate-800 bg-slate-900/70 p-3 sm:p-4">
        <h3 className="mb-0.5 text-sm font-bold text-slate-100">{stepName(t, step)}</h3>
        <p className="mb-3 text-[11px] leading-relaxed text-slate-400">
          {[t.wizHelp1, t.wizHelp2, t.wizHelp3, t.wizHelp4, t.wizHelp5, t.wizHelp6][step - 1]}
        </p>
        {step === 1 && renderPlant()}
        {step === 2 && renderPresses()}
        {step === 3 && renderMolds()}
        {step === 4 && renderChangeover()}
        {step === 5 && renderOrders()}
        {step === REVIEW_STEP && (
          <ReviewStep
            data={data}
            t={t}
            lang={lang}
            goToStep={setStep}
            onNameChange={(v) => update((d) => ({ ...d, plant: { ...d.plant, name: v } }))}
            completeWizard={completeWizard}
            wizardPhase={wizardPhase}
            clientBlocked={firstBadStep !== null}
            enterWalkthrough={enterWalkthrough}
          />
        )}
      </div>

      {/* Footer nav */}
      {step <= 5 && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            data-testid="wizard-back"
            disabled={step === 1}
            onClick={() => setStep(step - 1)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-slate-200 hover:text-white disabled:opacity-40"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
            {t.wizBack}
          </button>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
            {showErrors && stepHasErrors(issues, step) && (
              <span role="alert" className="min-w-0 truncate text-[11px] font-semibold text-rose-300">
                {t.wizFixToContinue}
              </span>
            )}
            <button
              type="button"
              data-testid="wizard-next"
              onClick={next}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
                stepHasErrors(issues, step)
                  ? "bg-slate-700 text-slate-300 hover:bg-slate-600"
                  : "bg-cyan-500 text-slate-950 hover:bg-cyan-400"
              }`}
            >
              {step === 5 ? t.wizReviewBtn : t.wizNext}
              <ArrowRight className="h-4 w-4 rtl:rotate-180" />
            </button>
          </div>
        </div>
      )}

      {/* Discard */}
      <div className="border-t border-slate-800 pt-2">
        {confirmDiscard ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-100">
            <span className="min-w-0 flex-1">{t.wizDiscardConfirm}</span>
            <button
              type="button"
              data-testid="wizard-discard-yes"
              onClick={() => {
                discardWizardDraft();
                closeWizard();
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
          <button
            type="button"
            data-testid="wizard-discard"
            disabled={busy}
            onClick={() => setConfirmDiscard(true)}
            className="text-[11px] font-semibold text-slate-500 underline hover:text-rose-300 disabled:opacity-50"
          >
            {t.wizDiscard}
          </button>
        )}
      </div>
      <PlantCsvImportModal open={csvOpen} onClose={() => setCsvOpen(false)} />
    </section>
  );
}

// --------------------------------------------------------------------------------------------
// Step 6: server review + Optimize
// --------------------------------------------------------------------------------------------
function ReviewStep(props: {
  data: WizardData;
  t: Copy;
  lang: "en" | "ar";
  goToStep: (n: number) => void;
  onNameChange: (v: string) => void;
  completeWizard: (p: {
    name: string;
    dataset: NonNullable<PilotWizardResponse["dataset"]>;
    config: NonNullable<PilotWizardResponse["config"]>;
  }) => Promise<{ ok: boolean; message?: string }>;
  wizardPhase: "idle" | "saving" | "optimizing";
  clientBlocked: boolean;
  enterWalkthrough: () => Promise<void>;
}) {
  const { t, lang, data, wizardPhase } = props;
  const [checking, setChecking] = useState(false);
  const [report, setReport] = useState<PilotWizardResponse | null>(null);
  const [netError, setNetError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const seqRef = useRef(0);
  const slow = useSlowFlag(checking || wizardPhase !== "idle");
  // The workspace name is edited on this step; it must not trigger a new server check per keystroke.
  const sig = useMemo(() => JSON.stringify({ ...data, plant: { ...data.plant, name: "" } }), [data]);

  const runCheck = useCallback(async () => {
    const seq = ++seqRef.current;
    setChecking(true);
    setNetError(null);
    setSaveError(null);
    try {
      const rep = await validatePilotWizardApi(buildWizardRequest(data));
      if (seq === seqRef.current) setReport(rep);
    } catch (err) {
      if (seq !== seqRef.current) return;
      if (err instanceof SessionExpiredError) return;
      setReport(null);
      setNetError(err instanceof Error && err.message ? err.message : t.wizCheckFailed);
    } finally {
      if (seq === seqRef.current) setChecking(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  useEffect(() => {
    void runCheck();
    return () => {
      seqRef.current++;
    };
  }, [runCheck]);

  const optimize = async () => {
    if (!report?.ok || !report.dataset || !report.config) return;
    setSaveError(null);
    const wsName = data.plant.name.trim();
    const res = await props.completeWizard({
      name: wsName,
      dataset: { ...report.dataset, name: wsName },
      config: report.config,
    });
    if (!res.ok) setSaveError(res.message ?? t.wsLoadFailed);
  };

  const msgOf = (i: PilotWizardIssue) => (lang === "ar" ? i.message_ar : i.message_en);
  const groups = (list: PilotWizardIssue[]) => {
    const by = new Map<number, PilotWizardIssue[]>();
    for (const i of list) by.set(i.step, [...(by.get(i.step) ?? []), i]);
    return [...by.entries()].sort((a, b) => a[0] - b[0]);
  };
  const busy = wizardPhase !== "idle";

  return (
    <div data-testid="wizard-review" className="space-y-3">
      <TextField
        t={t}
        label={t.wizPlantName}
        value={data.plant.name}
        maxLength={60}
        onChange={props.onNameChange}
        issues={[]}
        placeholder={t.wizPlantNamePh}
        testId="wiz-review-name"
      />

      {props.clientBlocked && (
        <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
          {t.wizEarlierSteps}
        </p>
      )}

      {checking && (
        <div className="flex items-start gap-2 text-xs font-semibold text-slate-300">
          <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-cyan-400" />
          <span>{t.wizChecking}{slow ? ` ${t.wizWaking}` : ""}</span>
        </div>
      )}

      {netError && !checking && (
        <div role="alert" className="space-y-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
          <p className="break-words">{netError}</p>
          <button
            type="button"
            onClick={() => void runCheck()}
            className="min-h-[36px] rounded-md border border-rose-400/50 px-3 py-1 font-bold hover:bg-rose-500/20"
          >
            {t.wizRecheck}
          </button>
        </div>
      )}

      {report && !checking && (
        <>
          <div
            data-testid="wizard-review-status"
            className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
              report.ok ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200" : "border-rose-500/40 bg-rose-500/10 text-rose-200"
            }`}
          >
            {report.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}
            <span>{report.ok ? t.wizReviewOk : t.wizReviewBlocked}</span>
          </div>
          <p dir="ltr" className="text-start font-mono text-[11px] text-slate-400">
            {report.counts.presses} {t.wizCountPresses} / {report.counts.molds} {t.wizCountMolds} / {report.counts.orders} {t.wizCountOrders}
          </p>

          {report.errors.length > 0 && (
            <div className="space-y-2">
              <h4 className="flex items-center gap-1.5 text-[11px] font-bold text-rose-300">
                <XCircle className="h-3.5 w-3.5" />
                {t.csvErrorsHeading} (<span dir="ltr">{report.errors.length}</span>)
              </h4>
              {groups(report.errors).map(([st, list]) => (
                <div key={st} className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-2">
                  <div className="mb-1 flex min-w-0 items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-[11px] font-bold text-rose-200">{stepName(t, st)}</span>
                    <button
                      type="button"
                      data-testid={`wizard-fix-step-${st}`}
                      onClick={() => props.goToStep(st)}
                      className="min-h-[36px] shrink-0 rounded-md border border-rose-400/50 px-2.5 py-1 text-[11px] font-bold text-rose-100 hover:bg-rose-500/20"
                    >
                      {fillParams(t.wizFixInStep, { n: st })}
                    </button>
                  </div>
                  <ul className="space-y-1">
                    {list.map((i, k) => (
                      <li key={`${i.code}-${k}`} className="break-words rounded-lg bg-slate-950/60 px-2 py-1 text-[11px] text-rose-100">
                        {i.row_id && <span dir="ltr" className="me-1.5 font-mono font-bold">{i.row_id}</span>}
                        {msgOf(i)}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {report.warnings.some((i) => i.severity === "info") && (
            <ul data-testid="wizard-review-info" className="space-y-1">
              {report.warnings
                .filter((i) => i.severity === "info")
                .map((i, k) => (
                  <li key={`${i.code}-${k}`} className="break-words rounded-lg border border-slate-700 bg-slate-800/50 px-2 py-1 text-[11px] text-slate-400">
                    <span className="me-1.5 font-bold">{stepName(t, i.step)}</span>
                    {i.row_id && <span dir="ltr" className="me-1.5 font-mono font-bold">{i.row_id}</span>}
                    {msgOf(i)}
                  </li>
                ))}
            </ul>
          )}

          {report.warnings.some((i) => i.severity !== "info") && (
            <div className="space-y-1">
              <h4 className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                {t.csvWarningsHeading} (<span dir="ltr">{report.warnings.filter((i) => i.severity !== "info").length}</span>)
              </h4>
              <ul className="max-h-56 space-y-1 overflow-y-auto overflow-x-hidden">
                {report.warnings.filter((i) => i.severity !== "info").map((i, k) => (
                  <li key={`${i.code}-${k}`} className="break-words rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-100">
                    <span className="me-1.5 font-bold">{stepName(t, i.step)}</span>
                    {i.row_id && <span dir="ltr" className="me-1.5 font-mono font-bold">{i.row_id}</span>}
                    {msgOf(i)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      {busy && (
        <div data-testid="wizard-phase" className="flex items-start gap-2 text-xs font-semibold text-cyan-200">
          <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
          <span>
            {wizardPhase === "saving" ? t.wizSaving : t.wizOptimizing}
            {slow ? ` ${t.wizWaking}` : ""}
          </span>
        </div>
      )}

      {saveError && (
        <div role="alert" data-testid="wizard-save-error" className="space-y-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-100">
          <p className="break-words font-semibold">{saveError}</p>
          <p className="text-rose-200/80">{t.wizSaveFailedKept}</p>
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <button
          type="button"
          data-testid="wizard-back"
          disabled={busy}
          onClick={() => props.goToStep(5)}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-slate-200 hover:text-white disabled:opacity-40"
        >
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
          {t.wizBack}
        </button>
        <button
          type="button"
          disabled={busy || checking}
          onClick={() => void runCheck()}
          className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
        >
          {t.wizRecheck}
        </button>
        <button
          type="button"
          data-testid="wizard-optimize"
          disabled={busy || checking || !report?.ok || props.clientBlocked || !data.plant.name.trim()}
          onClick={() => void optimize()}
          className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50 sm:ms-auto"
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span className="truncate">{t.wizOptimizeBtn}</span>
        </button>
      </div>
    </div>
  );
}
