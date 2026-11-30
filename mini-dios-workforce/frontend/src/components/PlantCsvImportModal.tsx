"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, CheckCircle2, Download, FileUp, Loader2, Upload, X, XCircle } from "lucide-react";
import {
  downloadPlantCsvTemplate,
  importPilotWorkspaceApi,
  PilotApiError,
  validatePlantCsvApi,
} from "@/lib/api";
import { COPY } from "@/lib/i18n";
import { useApp } from "@/lib/store";
import type { CsvImportIssue, CsvImportReport } from "@/lib/types";

type Kind = "presses" | "molds" | "orders";
const KINDS: Kind[] = ["presses", "molds", "orders"];
const MAX_FILE_BYTES = 256 * 1024;

function nextSundayIso(): string {
  const d = new Date();
  const add = (7 - d.getDay()) % 7;
  d.setDate(d.getDate() + add);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function PlantCsvImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { lang, currency, activatePilotPayload, refreshPilotWorkspaces } = useApp();
  const t = COPY[lang];

  const [files, setFiles] = useState<Record<Kind, File | null>>({ presses: null, molds: null, orders: null });
  const [name, setName] = useState("");
  const [planStart, setPlanStart] = useState<string>(nextSundayIso);
  const [report, setReport] = useState<CsvImportReport | null>(null);
  const [reportSig, setReportSig] = useState<string>("");
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [tplBusy, setTplBusy] = useState<Kind | null>(null);

  const sig = useMemo(
    () =>
      KINDS.map((k) => (files[k] ? `${files[k]!.name}:${files[k]!.size}:${files[k]!.lastModified}` : "-")).join("|") +
      `|${planStart}|${currency}`,
    [files, planStart, currency]
  );
  const allChosen = KINDS.every((k) => files[k]);
  const fresh = report !== null && reportSig === sig;
  const canSave = fresh && report!.ok && name.trim().length > 0 && name.trim().length <= 60 && !saving;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, saving, onClose]);

  if (!open || typeof document === "undefined") return null;

  const readTexts = async () => {
    for (const k of KINDS) {
      if ((files[k]?.size ?? 0) > MAX_FILE_BYTES) throw new PilotApiError(t.csvTooLarge, 413);
    }
    const [presses_csv, molds_csv, orders_csv] = await Promise.all(KINDS.map((k) => files[k]!.text()));
    return {
      presses_csv,
      molds_csv,
      orders_csv,
      plan_start: planStart || undefined,
      currency,
    };
  };

  const explain = (e: unknown): string => {
    if (e instanceof PilotApiError) {
      if (e.status === 409) return t.wsCapReached;
      if (e.status === 413) return t.csvTooLarge;
      if (e.status === 403) return t.wsSharedDemoNote;
      return e.message || t.wsLoadFailed;
    }
    return e instanceof Error ? e.message : t.wsLoadFailed;
  };

  const handleTemplate = async (kind: Kind) => {
    setTplBusy(kind);
    setMsg(null);
    try {
      await downloadPlantCsvTemplate(kind);
    } catch {
      setMsg(t.csvDownloadFailed);
    } finally {
      setTplBusy(null);
    }
  };

  const handleValidate = async () => {
    if (!allChosen) {
      setMsg(t.csvNeedAllFiles);
      return;
    }
    setChecking(true);
    setMsg(null);
    try {
      const body = await readTexts();
      const rep = await validatePlantCsvApi(body);
      setReport(rep);
      setReportSig(sig);
    } catch (e) {
      setMsg(explain(e));
    } finally {
      setChecking(false);
    }
  };

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    setMsg(null);
    try {
      const body = await readTexts();
      const res = await importPilotWorkspaceApi({ ...body, name: name.trim() });
      await activatePilotPayload(res);
      void refreshPilotWorkspaces();
      onClose();
    } catch (e) {
      if (e instanceof PilotApiError && e.status === 422 && e.report) {
        setReport(e.report);
        setReportSig(sig);
      }
      setMsg(explain(e));
    } finally {
      setSaving(false);
    }
  };

  const fileLabel = (f: CsvImportIssue["file"]) =>
    f === "presses" ? t.csvFilePresses : f === "molds" ? t.csvFileMolds : f === "orders" ? t.csvFileOrders : t.csvFileGeneral;
  const tplLabel = (k: Kind) => (k === "presses" ? t.csvTplPresses : k === "molds" ? t.csvTplMolds : t.csvTplOrders);

  const renderIssues = (items: CsvImportIssue[], tone: "error" | "warning") => (
    <ul className="space-y-1">
      {items.map((it, i) => (
        <li
          key={`${it.code}-${it.file}-${it.row ?? "x"}-${i}`}
          className={`rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug ${
            tone === "error"
              ? "border-rose-500/40 bg-rose-500/10 text-rose-100"
              : "border-amber-500/40 bg-amber-500/10 text-amber-100"
          }`}
        >
          <span className="me-1.5 font-bold">
            {fileLabel(it.file)}
            {it.row != null && (
              <>
                {" · "}
                {t.csvRowLabel} <span dir="ltr">{it.row}</span>
              </>
            )}
          </span>
          <span className="break-words">
            {(() => {
              const msg = lang === "ar" ? it.message_ar : it.message_en;
              // The row is already shown in the label; drop the duplicated "Row N:" / "سطر N:" prefix.
              return it.row != null ? msg.replace(/^(Row|سطر)\s+\d+:\s*/, "") : msg;
            })()}
          </span>
        </li>
      ))}
    </ul>
  );

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-0 sm:items-center sm:p-6" data-testid="csv-import-modal">
      <div className="fixed inset-0 bg-slate-950/85 backdrop-blur-sm" onClick={() => !saving && onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        className="relative z-10 flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl border border-slate-700/80 bg-slate-900 shadow-2xl sm:rounded-2xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/80 px-4 py-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
              <FileUp className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-slate-100 sm:text-base">{t.csvTitle}</h3>
              <p className="text-[11px] leading-snug text-slate-400">{t.csvSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label={t.csvClose}
            disabled={saving}
            onClick={onClose}
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-100 disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6">
          {/* Step 1: templates */}
          <section>
            <h4 className="mb-2 text-xs font-bold text-slate-200">{t.csvStepTemplates}</h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  data-testid={`csv-template-${k}`}
                  disabled={tplBusy !== null}
                  onClick={() => void handleTemplate(k)}
                  className="inline-flex min-h-[40px] min-w-0 items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-semibold text-cyan-200 transition hover:border-cyan-500/50 hover:text-white disabled:opacity-50"
                >
                  {tplBusy === k ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <Download className="h-3.5 w-3.5 shrink-0 text-cyan-400" />}
                  <span className="truncate">{tplLabel(k)}</span>
                </button>
              ))}
            </div>
          </section>

          {/* Step 2: files */}
          <section>
            <h4 className="mb-2 text-xs font-bold text-slate-200">{t.csvStepUpload}</h4>
            <div className="space-y-2">
              {KINDS.map((k) => {
                const cnt = report && fresh ? report.counts[k] : null;
                return (
                  <div key={k} className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-200">{fileLabel(k)}</span>
                      {cnt && (
                        <span
                          dir="ltr"
                          className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            cnt.valid === cnt.total && cnt.total > 0
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {cnt.valid}/{cnt.total} {t.csvRowsValid}
                        </span>
                      )}
                    </div>
                    <label className="mt-1.5 flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border border-dashed border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-300 hover:border-cyan-500/50">
                      <Upload className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                      <span dir="auto" className="min-w-0 flex-1 truncate">
                        {files[k]?.name ?? t.csvChooseFile}
                      </span>
                      <input
                        type="file"
                        accept=".csv,text/csv"
                        data-testid={`csv-file-${k}`}
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0] ?? null;
                          setFiles((prev) => ({ ...prev, [k]: f }));
                          setMsg(null);
                        }}
                      />
                    </label>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Step 3: details */}
          <section>
            <h4 className="mb-2 text-xs font-bold text-slate-200">{t.csvStepDetails}</h4>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block min-w-0 text-[11px] font-semibold text-slate-400">
                {t.csvWsName}
                <input
                  type="text"
                  data-testid="csv-ws-name"
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t.csvWsNamePlaceholder}
                  className="mt-1 w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs font-normal text-slate-100 placeholder:text-slate-600 focus:border-cyan-500/60 focus:outline-none"
                />
              </label>
              <label className="block min-w-0 text-[11px] font-semibold text-slate-400">
                {t.csvPlanStart}
                <input
                  type="date"
                  data-testid="csv-plan-start"
                  value={planStart}
                  onChange={(e) => setPlanStart(e.target.value)}
                  className="mt-1 w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs font-normal text-slate-100 focus:border-cyan-500/60 focus:outline-none"
                />
              </label>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-500">
              {t.csvCurrencyNote} <span dir="ltr" className="font-mono font-bold text-cyan-300">{currency}</span>
            </p>
          </section>

          {/* Validation preview */}
          {report && (
            <section data-testid="csv-report" className="space-y-2">
              <div
                className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-semibold ${
                  !fresh
                    ? "border-slate-700 bg-slate-800/60 text-slate-300"
                    : report.ok
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                }`}
              >
                {report.ok && fresh ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}
                <span>{!fresh ? t.csvStale : report.ok ? t.csvResultOk : t.csvResultBlocked}</span>
              </div>
              {report.errors.length > 0 && (
                <div>
                  <h5 className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-rose-300">
                    <XCircle className="h-3.5 w-3.5" />
                    {t.csvErrorsHeading} (<span dir="ltr">{report.errors.length}</span>)
                  </h5>
                  <div className="max-h-48 overflow-y-auto overflow-x-hidden">{renderIssues(report.errors, "error")}</div>
                </div>
              )}
              {report.warnings.length > 0 && (
                <div>
                  <h5 className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    {t.csvWarningsHeading} (<span dir="ltr">{report.warnings.length}</span>)
                  </h5>
                  <div className="max-h-40 overflow-y-auto overflow-x-hidden">{renderIssues(report.warnings, "warning")}</div>
                </div>
              )}
            </section>
          )}

          {msg && (
            <p role="alert" className="break-words rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
              {msg}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="flex shrink-0 flex-col gap-2 border-t border-slate-800 bg-slate-950/80 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:px-6">
          <button
            type="button"
            data-testid="csv-validate"
            disabled={checking || saving || !allChosen}
            onClick={() => void handleValidate()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {checking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{checking ? t.csvValidating : t.csvValidate}</span>
          </button>
          <button
            type="button"
            data-testid="csv-save-optimize"
            disabled={!canSave}
            onClick={() => void handleSave()}
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span className="truncate">{saving ? t.csvSaving : t.csvSaveOptimize}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
