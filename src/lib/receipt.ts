/**
 * Payment receipt print (madrasa receipt style): bordered sheet, circular
 * logo, "RASIIDKA LACAG BIXINTA", label/value rows, green amount,
 * signature + stamp footer. Pure formatting helpers, unit-tested.
 * Phase 37: in Arabic (the madrasa, always) the weekday, month and
 * status are Arabic too; Somali/English keep the original receipt.
 */
import { getFormatLanguage } from "./format";

export const ARABIC_WEEKDAYS = [
  "الأحد",
  "الاثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
] as const;

export const ARABIC_MONTHS = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
] as const;

export const SOMALI_WEEKDAYS = [
  "Axad",
  "Isniin",
  "Talaado",
  "Arbaco",
  "Khamiis",
  "Jimce",
  "Sabti",
] as const;

export const RECEIPT_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function parseIsoDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Arbaco, 02 Dec 2026" — the receipt header date. */
export function receiptHeaderDate(iso: string): string {
  const d = parseIsoDate(iso);
  if (!d) return iso ?? "";
  const day = String(d.getUTCDate()).padStart(2, "0");
  if (getFormatLanguage() === "ar")
    return `${ARABIC_WEEKDAYS[d.getUTCDay()]}، ${day} ${ARABIC_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return `${SOMALI_WEEKDAYS[d.getUTCDay()]}, ${day} ${RECEIPT_MONTHS[d.getUTCMonth()]!.slice(0, 3)} ${d.getUTCFullYear()}`;
}

/** "December 2026" — the Bisha (month) row, from the invoice/payment date. */
export function receiptMonth(iso: string): string {
  const d = parseIsoDate(iso);
  if (!d) return "";
  if (getFormatLanguage() === "ar")
    return `${ARABIC_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  return `${RECEIPT_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "$20" / "$15.50" — whole dollars without cents, like the screenshot. */
export function receiptAmount(amount: number): string {
  const value = Number.isFinite(amount) ? amount : 0;
  return Number.isInteger(value) ? `$${value}` : `$${value.toFixed(2)}`;
}

/** Xaaladda row: fully paid, or partly paid when a balance remains. */
export function receiptStatus(balanceAfter: number): string {
  if (getFormatLanguage() === "ar") return balanceAfter > 0 ? "جزئي" : "✓ مدفوع";
  return balanceAfter > 0 ? "Qayb ahaan la bixiyey" : "✓ La bixiyey";
}
