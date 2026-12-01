"use client";

import React, { useState } from "react";
import { AlertCircle, ClipboardCopy, Cpu, Loader2, Send, Sparkles } from "lucide-react";
import { askAdvisorApi } from "@/lib/api";
import { formatPlanStamp } from "@/lib/format";
import { COPY } from "@/lib/i18n";
import { useApp } from "@/lib/store";
import type { AdvisorAnswer, AdvisorIntent } from "@/lib/types";

interface AskedItem {
  id: string;
  prompt: string;
  answer?: AdvisorAnswer;
  error?: string;
  runId: string | null;
  createdAt: string | null;
}

const MAX_LEN = 500;

export function AdvisorPanel() {
  const { lang, dataset, config, result, setActiveView, setCopilotOpen } = useApp();
  const t = COPY[lang];
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [items, setItems] = useState<AskedItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const chips: { intent: AdvisorIntent; label: string }[] = [
    { intent: "late_risk", label: t.advChipLate },
    { intent: "scrap_changeover", label: t.advChipScrap },
    { intent: "tonnage_bottleneck", label: t.advChipTonnage },
    { intent: "ceo_summary", label: t.advChipCeo },
  ];

  const ask = async (prompt: string, intent: AdvisorIntent | null) => {
    const text = prompt.trim().slice(0, MAX_LEN);
    if (!text || busy) return;
    setBusy(true);
    const id = `${Date.now()}`;
    const runId = result?.run_id ?? null;
    const createdAt = result?.created_at ?? null;
    try {
      const answer = await askAdvisorApi(text, intent, lang, result, dataset, config);
      setItems((prev) => [...prev, { id, prompt: text, answer, runId, createdAt }]);
      if (!intent) setInput("");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t.advErrorTitle;
      setItems((prev) => [...prev, { id, prompt: text, error: msg, runId, createdAt }]);
    } finally {
      setBusy(false);
    }
  };

  const copy = async (item: AskedItem) => {
    const a = item.answer;
    if (!a) return;
    const plan = a.facts.plan_id ?? a.facts.run_id ?? item.runId ?? "";
    const stamp = formatPlanStamp(a.facts.created_at ?? item.createdAt, lang);
    const text = `${a.summary_text} · ${lang === "ar" ? "الخطة" : "Plan"} ${plan}${stamp ? ` · ${stamp}` : ""}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopiedId(item.id);
    setTimeout(() => setCopiedId((c) => (c === item.id ? null : c)), 2500);
  };

  const jumpToGantt = () => {
    setActiveView("gantt");
    setCopilotOpen(false);
  };

  const isStale = (item: AskedItem) =>
    !!result && (item.runId !== result.run_id || item.createdAt !== result.created_at);

  return (
    <>
      <div className="shrink-0 border-b border-slate-800/80 bg-slate-950/60 px-4 py-2.5 sm:px-5 sm:py-3">
        <div className="mb-1.5 text-[11px] text-slate-400">{t.advIntro}</div>
        <div className="flex flex-col gap-1.5 sm:flex-row sm:flex-wrap">
          {chips.map((c) => (
            <button
              key={c.intent}
              type="button"
              data-testid={`advisor-chip-${c.intent}`}
              disabled={busy}
              onClick={() => void ask(c.label, c.intent)}
              className="min-h-[40px] rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-start text-[11px] font-semibold text-cyan-100 transition hover:border-cyan-400 hover:bg-cyan-500/20 disabled:opacity-50"
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-w-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
        {!result && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100">
            {t.advNoPlan}
          </div>
        )}
        {items.map((item) => (
          <div key={item.id} className="min-w-0 space-y-2">
            <div className="flex justify-end">
              <div className="max-w-[85%] break-words rounded-2xl rounded-te-sm border border-cyan-500/30 bg-cyan-600/20 px-3.5 py-2 text-xs font-medium text-cyan-100">
                {item.prompt}
              </div>
            </div>
            {item.error && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                <span className="break-words">{item.error}</span>
              </div>
            )}
            {item.answer && (
              <div
                data-testid="advisor-answer"
                className="min-w-0 space-y-2.5 rounded-2xl rounded-ts-sm border border-slate-800 bg-[#0f1629] p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="advisor-mode-badge"
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                      item.answer.mode === "ai_assisted"
                        ? "border-indigo-500/40 bg-indigo-500/15 text-indigo-200"
                        : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                    }`}
                  >
                    {item.answer.mode === "ai_assisted" ? (
                      <Sparkles className="h-3 w-3" />
                    ) : (
                      <Cpu className="h-3 w-3" />
                    )}
                    {item.answer.mode === "ai_assisted" ? t.advModeAi : t.advModeDet}
                  </span>
                  {isStale(item) && (
                    <span
                      data-testid="advisor-stale-badge"
                      className="rounded-full border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200"
                    >
                      {t.advStale}
                    </span>
                  )}
                </div>

                {item.answer.facts.locks_dropped && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-100">
                    {t.replanBannerTitle}
                  </div>
                )}

                <p className="break-words font-semibold leading-relaxed text-white">
                  {item.answer.summary_text || item.answer.answer_text}
                </p>

                {item.answer.sections.map((s, si) => (
                  <div key={si} className="space-y-1">
                    {s.title && <div className="text-[11px] font-bold text-cyan-300">{s.title}</div>}
                    <ul className="list-disc space-y-1 ps-4 text-[11px] leading-relaxed text-slate-200">
                      {s.bullets.map((b, bi) => (
                        <li key={bi} className="break-words">
                          {b}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}

                {item.answer.sections.length === 0 && item.answer.answer_text && (
                  <p className="whitespace-pre-line break-words text-[11px] leading-relaxed text-slate-300">
                    {item.answer.answer_text}
                  </p>
                )}

                {(item.answer.entities.orders.length > 0 || item.answer.entities.presses.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/60 pt-2">
                    <span className="text-[10px] text-slate-500">{t.advEntities}:</span>
                    {[...item.answer.entities.orders, ...item.answer.entities.presses].map((e) => (
                      <button
                        key={e}
                        type="button"
                        data-testid="advisor-entity-chip"
                        onClick={jumpToGantt}
                        className="min-h-[32px] rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-cyan-300 hover:border-cyan-500/60"
                      >
                        {e}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 pt-2">
                  <span dir="ltr" className="min-w-0 truncate font-mono text-[10px] text-slate-500">
                    {item.answer.facts.plan_id ?? item.answer.facts.run_id ?? ""}
                    {item.answer.facts.created_at
                      ? ` · ${formatPlanStamp(item.answer.facts.created_at, lang)}`
                      : ""}
                  </span>
                  <button
                    type="button"
                    data-testid="advisor-copy"
                    onClick={() => void copy(item)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:border-cyan-500/50 hover:text-white md:min-h-0"
                  >
                    <ClipboardCopy className="h-3.5 w-3.5 text-cyan-400" />
                    <span>{copiedId === item.id ? t.advCopied : t.advCopy}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}

        {busy && (
          <div className="flex items-center gap-3 rounded-2xl border border-cyan-500/30 bg-cyan-500/10 p-4 text-xs text-cyan-200">
            <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
            <span className="font-semibold">{t.advAsking}</span>
          </div>
        )}
      </div>

      <div className="sticky bottom-0 shrink-0 border-t border-slate-800 bg-slate-950/95 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-4 md:pb-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(input, null);
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            data-testid="advisor-input"
            maxLength={MAX_LEN}
            disabled={busy}
            value={input}
            onChange={(e) => setInput(e.target.value.slice(0, MAX_LEN))}
            placeholder={t.advPlaceholder}
            className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-base text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none focus:ring-1 focus:ring-cyan-500 disabled:opacity-50 md:min-h-0 md:text-xs"
          />
          <button
            type="submit"
            data-testid="advisor-send"
            disabled={!input.trim() || busy}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-40 md:min-h-0"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span>{t.advSend}</span>
          </button>
        </form>
        <div dir="ltr" className="mt-1 text-end font-mono text-[10px] text-slate-500">
          {input.length}/{MAX_LEN}
        </div>
      </div>
    </>
  );
}
