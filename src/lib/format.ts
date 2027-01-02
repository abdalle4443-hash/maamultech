import { format, parseISO } from "date-fns";
import { ar } from "date-fns/locale";

/**
 * Phase 37: dates follow the UI language. The language provider keeps
 * this in step, so a madrasa (forced Arabic) shows Arabic month names
 * instead of "2 Jan 2027". Somali/English keep the previous format.
 */
let formatLanguage: "so" | "en" | "ar" = "so";
export function setFormatLanguage(lang: "so" | "en" | "ar"): void {
  formatLanguage = lang;
}
export function getFormatLanguage(): "so" | "en" | "ar" {
  return formatLanguage;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export const money = (n: number) => usd.format(Number.isFinite(n) ? n : 0);

/** Local calendar date as YYYY-MM-DD. Call only on the client. */
export function todayISO(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDaysISO(iso: string, days: number): string {
  const d = parseISO(iso);
  d.setDate(d.getDate() + days);
  return todayISO(d);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return format(parseISO(iso), "d MMM yyyy", formatLanguage === "ar" ? { locale: ar } : {});
  } catch {
    return iso;
  }
}

/** Date + time in the UI language (Arabic month names in a madrasa). */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return format(
      parseISO(iso),
      "d MMM yyyy, HH:mm",
      formatLanguage === "ar" ? { locale: ar } : {},
    );
  } catch {
    return iso;
  }
}

/** Day/month/year as used in parent messages, e.g. 21/11/2026 (Phase 7). */
export function formatDMY(d: Date | string): string {
  const date = typeof d === "string" ? parseISO(d) : d;
  if (Number.isNaN(date.getTime())) return typeof d === "string" ? d : "";
  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${date.getFullYear()}`;
}

export function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Digits only, for wa.me links. */
export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, "");
}
