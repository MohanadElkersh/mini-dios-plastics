"use client";

import { useSyncExternalStore } from "react";

/**
 * Light / dark colour theme.
 *
 * The choice lives on <html data-theme="..."> and in localStorage, so it survives reloads.
 * A tiny script in app/layout.tsx applies the saved choice before the first paint (no flash).
 * The app is designed dark-first; light mode is the CSS in app/theme-light.css + globals.css.
 */
import { THEME_BAR_COLOR, THEME_STORAGE_KEY, type Theme } from "./themeBoot";

export type { Theme } from "./themeBoot";

const THEME_EVENT = "mini-dios-theme-change";

function readTheme(): Theme {
  if (typeof document === "undefined") return "dark";
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export function setTheme(theme: Theme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_BAR_COLOR[theme]);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private mode or storage full: the switch still works for this visit.
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(THEME_EVENT, onChange);
  // Keep several open tabs in step.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== THEME_STORAGE_KEY) return;
    if (e.newValue === "light" || e.newValue === "dark") {
      document.documentElement.dataset.theme = e.newValue;
      document.documentElement.classList.toggle("dark", e.newValue === "dark");
    }
    onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** Current theme for React components. Server render assumes dark; the client corrects it on hydration. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, readTheme, () => "dark");
}

/** Colours for the inline charts (axes, grid, tooltip), which can't read the CSS palette. */
export function chartTheme(theme: Theme) {
  return theme === "light"
    ? {
        grid: "#e2e8f0",
        axis: "#475569",
        axisStrong: "#334155",
        tooltipBg: "#ffffff",
        tooltipBorder: "#cbd5e1",
        tooltipText: "#0f172a",
        muted: "#94a3b8",
        mutedStrong: "#64748b",
      }
    : {
        grid: "#1e293b",
        axis: "#94a3b8",
        axisStrong: "#cbd5e1",
        tooltipBg: "#0b1120",
        tooltipBorder: "#334155",
        tooltipText: "#f8fafc",
        muted: "#475569",
        mutedStrong: "#64748b",
      };
}
