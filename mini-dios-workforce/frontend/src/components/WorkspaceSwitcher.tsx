"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Compass, Database, FileUp, History, FolderOpen, Loader2, Pencil, Plus, RotateCcw, Save, Trash2, X } from "lucide-react";
import { PilotApiError } from "@/lib/api";
import { COPY } from "@/lib/i18n";
import { useApp } from "@/lib/store";
import { PlantCsvImportModal } from "./PlantCsvImportModal";

type PanelMode = { kind: "none" } | { kind: "saveAs" } | { kind: "rename"; id: string } | { kind: "delete"; id: string };

export function WorkspaceSwitcher() {
  const {
    lang,
    loading,
    pilotWorkspaces,
    pilotMaxWorkspaces,
    activePilotId,
    refreshPilotWorkspaces,
    loadPilotWorkspace,
    savePilotWorkspaceAs,
    renamePilotWorkspace,
    deletePilotWorkspace,
    resetToDefaultPlant,
    workspaceMode,
    isSharedDemo,
    dataset,
    startNewProject,
    openWizard,
    enterWalkthrough,
    projectView,
    activeView,
    setActiveView,
    setCheckpointsDrawerOpen,
  } = useApp();
  const t = COPY[lang];

  const btnRef = useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [mode, setMode] = useState<PanelMode>({ kind: "none" });
  const [nameInput, setNameInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pos, setPos] = useState<{ top: number; start: number; width: number }>({ top: 0, start: 8, width: 320 });

  const inWalkthrough = workspaceMode === "walkthrough";
  const dashboardVisible = inWalkthrough || projectView === "dashboard";
  const activeName = inWalkthrough
    ? t.wsDefaultName
    : pilotWorkspaces.find((w) => w.workspace_id === activePilotId)?.name ??
      (activePilotId && dataset ? dataset.name : t.wsUntitled);

  const closePanel = useCallback(() => {
    setOpen(false);
    setMode({ kind: "none" });
    setErr(null);
  }, []);

  const openPanel = () => {
    const el = btnRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const width = Math.min(320, vw - 16);
      const rtl = document.documentElement.dir === "rtl";
      const rawStart = rtl ? vw - rect.right : rect.left;
      const start = Math.max(8, Math.min(rawStart, vw - width - 8));
      setPos({ top: rect.bottom + 6, start, width });
    }
    setErr(null);
    setOpen(true);
    void refreshPilotWorkspaces();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, closePanel]);

  const explain = (e: unknown): string => {
    if (e instanceof PilotApiError) {
      if (e.status === 409) return t.wsCapReached;
      if (e.status === 403) return t.wsSharedDemoNote;
      return e.message || t.wsLoadFailed;
    }
    return e instanceof Error ? e.message : t.wsLoadFailed;
  };

  const run = async (fn: () => Promise<void>, closeAfter: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      if (closeAfter) closePanel();
      else setMode({ kind: "none" });
    } catch (e) {
      setErr(explain(e));
    } finally {
      setBusy(false);
    }
  };

  const submitName = () => {
    const name = nameInput.trim();
    if (!name || name.length > 60) return;
    if (mode.kind === "saveAs") {
      void run(async () => {
        await savePilotWorkspaceAs(name);
      }, false);
    } else if (mode.kind === "rename") {
      const id = mode.id;
      void run(() => renamePilotWorkspace(id, name), false);
    }
  };

  const disabled = busy || loading;

  const panel =
    open && typeof document !== "undefined"
      ? createPortal(
          <div className="fixed inset-0 z-50" data-testid="workspace-switcher-layer">
            <div className="fixed inset-0" onClick={closePanel} />
            <div
              role="dialog"
              aria-label={t.wsSwitcherAria}
              data-testid="workspace-switcher-panel"
              style={{ top: pos.top, insetInlineStart: pos.start, width: pos.width }}
              className="fixed z-10 max-h-[70dvh] max-w-[calc(100vw-1rem)] overflow-y-auto overflow-x-hidden rounded-xl border border-slate-700/80 bg-[#0b1120] p-2 shadow-2xl"
            >
              {/* Default plant */}
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  closePanel();
                  void resetToDefaultPlant();
                }}
                className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
              >
                <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                  {inWalkthrough && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                </span>
                <span className="min-w-0 flex-1 truncate">{t.wsDefaultName}</span>
              </button>

              {/* Saved pilot workspaces */}
              <div className="mt-1 flex items-center justify-between border-t border-slate-800 px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                <span className="truncate">{t.wsSavedHeading}</span>
                <span dir="ltr" className="font-mono">
                  {pilotWorkspaces.length}/{pilotMaxWorkspaces}
                </span>
              </div>
              {pilotWorkspaces.length === 0 && (
                <p className="px-2.5 py-1.5 text-[11px] text-slate-500">{t.wsNoSaved}</p>
              )}
              <ul className="space-y-0.5">
                {pilotWorkspaces.map((ws) => {
                  const isActive = ws.workspace_id === activePilotId;
                  const editing = mode.kind === "rename" && mode.id === ws.workspace_id;
                  const deleting = mode.kind === "delete" && mode.id === ws.workspace_id;
                  return (
                    <li key={ws.workspace_id} className="rounded-lg">
                      {editing ? (
                        <NameForm
                          value={nameInput}
                          onChange={setNameInput}
                          onSubmit={submitName}
                          onCancel={() => setMode({ kind: "none" })}
                          disabled={disabled}
                        />
                      ) : (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              closePanel();
                              void loadPilotWorkspace(ws.workspace_id);
                            }}
                            className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                          >
                            <span className="flex h-4 w-4 shrink-0 items-center justify-center">
                              {isActive && <Check className="h-3.5 w-3.5 text-emerald-400" />}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate">{ws.name}</span>
                              <span dir="ltr" className="block truncate text-start font-mono text-[10px] font-normal text-slate-500">
                                {ws.currency} · {ws.row_counts.presses}P / {ws.row_counts.molds}M / {ws.row_counts.orders}O
                              </span>
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={t.wsRename}
                            title={t.wsRename}
                            disabled={disabled}
                            onClick={() => {
                              setErr(null);
                              setNameInput(ws.name);
                              setMode({ kind: "rename", id: ws.workspace_id });
                            }}
                            className="inline-flex h-10 w-10 shrink-0 md:h-8 md:w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-cyan-300 disabled:opacity-50"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={t.wsDelete}
                            title={t.wsDelete}
                            disabled={disabled}
                            onClick={() => {
                              setErr(null);
                              setMode({ kind: "delete", id: ws.workspace_id });
                            }}
                            className="inline-flex h-10 w-10 shrink-0 md:h-8 md:w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-rose-300 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                      {deleting && (
                        <div className="mx-1 mb-1 flex flex-wrap items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
                          <span className="min-w-0 flex-1">{t.wsDeleteConfirm}</span>
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => void run(() => deletePilotWorkspace(ws.workspace_id), false)}
                            className="rounded-md bg-rose-500 px-2 py-1 font-bold text-slate-950 hover:bg-rose-400 disabled:opacity-50"
                          >
                            {t.wsDeleteYes}
                          </button>
                          <button
                            type="button"
                            onClick={() => setMode({ kind: "none" })}
                            className="rounded-md border border-slate-600 px-2 py-1 font-semibold text-slate-300 hover:bg-slate-800"
                          >
                            {t.wsCancel}
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>

              {/* This plant: data editor and saved decisions */}
              {dashboardVisible && dataset && (
                <div className="mt-1 space-y-0.5 border-t border-slate-800 pt-1.5">
                  <button
                    type="button"
                    data-testid="ws-plant-data"
                    onClick={() => {
                      closePanel();
                      setActiveView("studio");
                    }}
                    className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-xs font-bold transition hover:bg-slate-800 ${
                      activeView === "studio" ? "bg-slate-800 text-cyan-200" : "text-slate-100"
                    }`}
                  >
                    <Database className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <span className="min-w-0 flex-1 truncate">{t.navPlantData}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="ws-checkpoints"
                    onClick={() => {
                      closePanel();
                      setCheckpointsDrawerOpen(true);
                    }}
                    className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-xs font-semibold text-slate-200 transition hover:bg-slate-800"
                  >
                    <History className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
                    <span className="min-w-0 flex-1 truncate">{t.navCheckpoints}</span>
                  </button>
                </div>
              )}

              {/* Actions */}
              <div className="mt-1 space-y-0.5 border-t border-slate-800 pt-1.5">
                <button
                  type="button"
                  data-testid="ws-new-project"
                  disabled={disabled}
                  onClick={() => {
                    closePanel();
                    startNewProject();
                    openWizard();
                  }}
                  className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-xs font-bold text-cyan-200 transition hover:bg-slate-800 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                  <span className="min-w-0 flex-1 truncate">{t.wsNewProject}</span>
                </button>
                {!inWalkthrough && (
                  <button
                    type="button"
                    data-testid="ws-open-walkthrough"
                    disabled={disabled}
                    onClick={() => {
                      closePanel();
                      void enterWalkthrough();
                    }}
                    className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Compass className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span className="min-w-0 flex-1 truncate">{t.wsWalkthrough}</span>
                  </button>
                )}
                {!inWalkthrough && dataset && mode.kind === "saveAs" ? (
                  <NameForm
                    value={nameInput}
                    onChange={setNameInput}
                    onSubmit={submitName}
                    onCancel={() => setMode({ kind: "none" })}
                    disabled={disabled}
                  />
                ) : !inWalkthrough && dataset ? (
                  <button
                    type="button"
                    data-testid="ws-save-as"
                    disabled={disabled}
                    onClick={() => {
                      setErr(null);
                      setNameInput("");
                      setMode({ kind: "saveAs" });
                    }}
                    className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <span className="min-w-0 flex-1 truncate">{t.wsSaveAs}</span>
                  </button>
                ) : null}
                {!inWalkthrough && (
                <button
                  type="button"
                  data-testid="ws-import-csv"
                  disabled={disabled}
                  onClick={() => {
                    closePanel();
                    setCsvOpen(true);
                  }}
                  className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                >
                  <FileUp className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="min-w-0 flex-1 truncate">{t.wsImportCsv}</span>
                </button>
                )}
                <button
                  type="button"
                  data-testid="ws-reset-default"
                  disabled={disabled}
                  onClick={() => {
                    closePanel();
                    void resetToDefaultPlant();
                  }}
                  className="flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span className="min-w-0 flex-1 truncate">{t.wsResetDefault}</span>
                </button>
              </div>

              {isSharedDemo && inWalkthrough && (
                <p className="mt-1.5 rounded-lg border border-slate-700 bg-slate-900/70 px-2.5 py-2 text-[11px] text-slate-400">
                  {t.wsSharedDemoNote}
                </p>
              )}
              {err && (
                <p role="alert" className="mt-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
                  {err}
                </p>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        data-testid="btn-workspace-switcher"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t.wsSwitcherAria}
        title={activeName}
        onClick={() => (open ? closePanel() : openPanel())}
        className="inline-flex min-h-[44px] min-w-0 max-w-[8.5rem] shrink sm:max-w-[11rem] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-cyan-500/50 hover:text-white lg:min-h-0"
      >
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-cyan-400" />
        ) : (
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
        )}
        <span className="min-w-0 truncate">{activeName}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-slate-500" />
      </button>
      {panel}
      <PlantCsvImportModal open={csvOpen} onClose={() => setCsvOpen(false)} />
    </>
  );
}

function NameForm(props: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  disabled: boolean;
}) {
  const { lang } = useApp();
  const t = COPY[lang];
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit();
      }}
      className="flex items-center gap-1 px-1 py-1"
    >
      <input
        autoFocus
        type="text"
        maxLength={60}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        placeholder={t.wsNamePlaceholder}
        className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-cyan-500/60 focus:outline-none"
      />
      <button
        type="submit"
        aria-label={t.wsSaveBtn}
        disabled={props.disabled || !props.value.trim()}
        className="inline-flex h-10 w-10 shrink-0 md:h-8 md:w-8 items-center justify-center rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
      >
        <Check className="h-4 w-4" />
      </button>
      <button
        type="button"
        aria-label={t.wsCancel}
        onClick={props.onCancel}
        className="inline-flex h-10 w-10 shrink-0 md:h-8 md:w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
      >
        <X className="h-4 w-4" />
      </button>
    </form>
  );
}
