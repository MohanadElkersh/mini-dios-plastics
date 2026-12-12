"use client";

import { useEffect } from "react";
import { Moon, Sun } from "lucide-react";
import { COPY } from "@/lib/i18n";
import { useApp } from "@/lib/store";
import { setTheme, useTheme } from "@/lib/theme";
import { THEME_BAR_COLOR } from "@/lib/themeBoot";

/** Sun/moon button that switches between light and dark mode. Shows the mode you'd switch to. */
export function ThemeToggle({ className }: { className: string }) {
  const { lang } = useApp();
  const theme = useTheme();
  const t = COPY[lang];
  const next = theme === "dark" ? "light" : "dark";
  const label = next === "light" ? t.themeToLight : t.themeToDark;

  // Keep the phone browser bar in step with the page (the boot script may run before the meta tag exists).
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_BAR_COLOR[theme]);
  }, [theme]);

  return (
    <button
      type="button"
      data-testid="toggle-theme"
      aria-label={label}
      title={label}
      onClick={() => setTheme(next)}
      className={className}
    >
      {next === "light" ? (
        <Sun className="h-4 w-4 shrink-0 text-amber-400" />
      ) : (
        <Moon className="h-4 w-4 shrink-0 text-indigo-500" />
      )}
    </button>
  );
}

/** Two-button Dark / Light choice for the settings panel (the way to switch on narrow phones). */
export function ThemeChoice() {
  const { lang } = useApp();
  const theme = useTheme();
  const t = COPY[lang];
  const options = [
    { id: "dark" as const, label: t.themeDark, icon: <Moon className="h-3.5 w-3.5 shrink-0" /> },
    { id: "light" as const, label: t.themeLight, icon: <Sun className="h-3.5 w-3.5 shrink-0" /> },
  ];
  return (
    <div
      role="group"
      aria-label={t.themeLabel}
      className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-xs font-semibold"
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          data-testid={`theme-${o.id}`}
          aria-pressed={theme === o.id}
          onClick={() => setTheme(o.id)}
          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-md px-4 py-1 transition ${
            theme === o.id ? "bg-cyan-500 text-ink" : "text-slate-400 hover:text-slate-200"
          }`}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}
