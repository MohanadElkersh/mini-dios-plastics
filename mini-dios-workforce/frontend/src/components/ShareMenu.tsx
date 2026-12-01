"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Award,
  ChevronDown,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Loader2,
  MessageCircle,
  Printer,
  Share2,
} from "lucide-react";
import { COPY } from "@/lib/i18n";
import { useApp } from "@/lib/store";
import { useScheduleExport, type ScheduleExportFormat } from "./ScheduleExportMenu";

interface ShareMenuProps {
  /** "dropdown" = top-bar button with a pop-over menu; "list" = inline list (mobile drawer). */
  variant?: "dropdown" | "list";
  onAction?: () => void;
}

/** One door for every output: brief, PDF, WhatsApp shift dispatch and schedule files. */
export function ShareMenu({ variant = "dropdown", onAction }: ShareMenuProps) {
  const { lang, result, setBriefModalOpen, setWhatsappModalOpen, triggerExecutivePdfPrint } = useApp();
  const t = COPY[lang];
  const { busyFormat, handleDownload } = useScheduleExport();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [open]);

  const done = () => {
    setOpen(false);
    onAction?.();
  };

  const openBrief = () => {
    setBriefModalOpen(true);
    done();
  };
  const printPdf = () => {
    done();
    triggerExecutivePdfPrint("brief_owner");
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
  };
  const openWhatsapp = () => {
    setWhatsappModalOpen(true);
    done();
  };
  const download = (fmt: ScheduleExportFormat) => {
    void handleDownload(fmt);
    done();
  };

  const noPlan = !result;
  const itemCls =
    "flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40 md:min-h-[36px]";
  const iconCls = "h-4 w-4 shrink-0";

  const items = (
    <>
      <button type="button" data-testid="share-brief" disabled={noPlan} onClick={openBrief} className={itemCls}>
        <Award className={`${iconCls} text-emerald-400`} />
        <span>{t.shareBrief}</span>
      </button>
      <button type="button" data-testid="share-pdf" disabled={noPlan} onClick={printPdf} className={itemCls}>
        <Printer className={`${iconCls} text-cyan-400`} />
        <span>{t.mfDownloadPdf}</span>
      </button>
      <button type="button" data-testid="share-whatsapp" disabled={noPlan} onClick={openWhatsapp} className={itemCls}>
        <MessageCircle className={`${iconCls} text-teal-400`} />
        <span>{t.mfWhatsappDispatch}</span>
      </button>
      <div className="my-1 border-t border-slate-800" />
      <button
        type="button"
        data-testid="share-xlsx"
        disabled={noPlan || busyFormat !== null}
        onClick={() => download("xlsx")}
        className={itemCls}
      >
        {busyFormat === "xlsx" ? <Loader2 className={`${iconCls} animate-spin`} /> : <FileSpreadsheet className={`${iconCls} text-emerald-400`} />}
        <span>{t.exportExcelBtn}</span>
      </button>
      <button
        type="button"
        data-testid="share-csv"
        disabled={noPlan || busyFormat !== null}
        onClick={() => download("csv")}
        className={itemCls}
      >
        {busyFormat === "csv" ? <Loader2 className={`${iconCls} animate-spin`} /> : <FileText className={`${iconCls} text-cyan-400`} />}
        <span>{t.exportCsvBtn}</span>
      </button>
      <button
        type="button"
        data-testid="share-json"
        disabled={noPlan || busyFormat !== null}
        onClick={() => download("json")}
        className={itemCls}
      >
        {busyFormat === "json" ? <Loader2 className={`${iconCls} animate-spin`} /> : <FileCode2 className={`${iconCls} text-indigo-400`} />}
        <span>{t.exportErpJsonBtn}</span>
      </button>
    </>
  );

  if (variant === "list") {
    return (
      <div data-testid="share-menu-list" className="rounded-xl border border-slate-800 bg-slate-900/60 p-1.5">
        <div className="px-3 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">{t.shareBtn}</div>
        {items}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        data-testid="btn-share-menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
      >
        <Share2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
        <span>{t.shareBtn}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0" />
      </button>
      {open && (
        <div
          role="menu"
          data-testid="share-menu"
          className="absolute end-0 top-full z-50 mt-1.5 w-64 rounded-xl border border-slate-700 bg-[#0b1220] p-1.5 shadow-2xl shadow-black/50"
        >
          {items}
        </div>
      )}
    </div>
  );
}
