import type { Currency } from "./types";

export function convertCurrency(
  amount: number,
  fromCurrency: Currency,
  toCurrency: Currency,
  fxEgpPerSar: number
): number {
  if (fromCurrency === toCurrency) return amount;
  if (fromCurrency === "SAR" && toCurrency === "EGP") return amount * fxEgpPerSar;
  if (fromCurrency === "EGP" && toCurrency === "SAR") return amount / fxEgpPerSar;
  return amount;
}

export function formatMoney(amount: number, currency: Currency): string {
  const formatted = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
  return `${currency} ${formatted}`;
}

export function formatNumber(val: number, decimals = 1): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(val);
}

/**
 * Plan timestamp: browser-local time with short zone name, plus explicit UTC in brackets.
 * ISO strings without an offset are treated as UTC. Latin digits in both languages.
 * Example: "2026-12-01 07:42 GMT+3 (04:42 UTC)".
 */
export function formatPlanStamp(iso: string | null | undefined, lang: "en" | "ar" = "en"): string {
  void lang;
  if (!iso) return "";
  const hasOffset = /(Z|[+-]\d{2}:?\d{2})$/i.test(iso);
  const d = new Date(hasOffset ? iso : `${iso}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = (opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-CA", { hourCycle: "h23", numberingSystem: "latn", ...opts }).formatToParts(d);
  const pick = (ps: Intl.DateTimeFormatPart[], type: string) => ps.find((p) => p.type === type)?.value ?? "";
  const local = parts({
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const utc = parts({ hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  const date = `${pick(local, "year")}-${pick(local, "month")}-${pick(local, "day")}`;
  const lt = `${pick(local, "hour")}:${pick(local, "minute")}`;
  const ut = `${pick(utc, "hour")}:${pick(utc, "minute")}`;
  const tz = pick(local, "timeZoneName");
  // Browser already on UTC: one explicit label is enough ("2026-12-01 04:42 UTC").
  if (lt === ut && /^(UTC|GMT)$/i.test(tz)) return `${date} ${ut} UTC`;
  return `${date} ${lt} ${tz} (${ut} UTC)`;
}
