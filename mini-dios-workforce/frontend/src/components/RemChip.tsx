"use client";

import React from "react";
import { COPY } from "@/lib/i18n";
import { useApp } from "@/lib/store";

const REM_RE = /-REM\d*$/;

export function isRemId(id: string | null | undefined): boolean {
  return !!id && REM_RE.test(id);
}

export function remParentId(id: string): string {
  return id.replace(REM_RE, "");
}

/** Small "REM" badge shown next to remainder order ids; renders nothing for normal ids. */
export function RemChip({ id, testId = "rem-badge" }: { id: string | null | undefined; testId?: string }) {
  const { lang } = useApp();
  const t = COPY[lang];
  if (!isRemId(id)) return null;
  const tip = t.remTip.replace("{id}", remParentId(id as string));
  return (
    <span
      data-testid={testId}
      title={tip}
      aria-label={tip}
      className="ms-1 inline-flex shrink-0 items-center rounded border border-amber-500/50 bg-amber-500/15 px-1 py-px text-[9px] font-bold uppercase leading-none text-amber-200"
    >
      {t.remChip}
    </span>
  );
}
