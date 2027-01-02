/**
 * Phase 33: madrasa organisation type inside MaamulTech.
 * Pure helpers (no DB/React) so gating, week grid, advances and the
 * parent view are unit-testable. Records live in the school workspace
 * AppState like assignments do — school_id isolation is the workspace
 * itself, and role projections in backend.server.ts filter them.
 */
import { grade } from "./school";
import type { AppState, AttendanceRecord, ExtraPayment, OrgType, PaymentMethod } from "./types";
import { PAYMENT_METHODS } from "./types";

export function normalizeOrgType(value: unknown): OrgType {
  return value === "madrasa" ? "madrasa" : "school";
}

/** Dashboard/menu modules per organisation type, in menu order. */
export const MADRASA_MODULE_KEYS = [
  "registration",
  "teachers",
  "quraanka",
  "attendance",
  "subcis",
  "exams",
  // Phase 34: a madrasa sets its monthly fee in Services and generates
  // the month's invoices per class in Batch Invoices, like a school.
  "services",
  "batch",
  "invoices",
  "payments",
  "mobile-money",
  "messages",
  "announcements",
  "application",
  "reports",
  "settings",
  "users",
] as const;

/** School-only modules hidden from a madrasa. */
export const SCHOOL_ONLY_MODULE_KEYS = [
  "timetable",
  "buses",
  "banking",
  "library",
  "purchasing",
  "hr",
  "accounting",
  "files",
  "activity",
] as const;

export const MADRASA_ONLY_MODULE_KEYS = ["quraanka", "subcis"] as const;

export function moduleVisibleForOrg(key: string, orgType: OrgType): boolean {
  if (orgType === "madrasa") return (MADRASA_MODULE_KEYS as readonly string[]).includes(key);
  return !(MADRASA_ONLY_MODULE_KEYS as readonly string[]).includes(key);
}

/** Routes a madrasa may open (admin). School-only routes redirect away. */
export const MADRASA_ROUTES = [
  "/dashboard",
  "/registration",
  "/teachers",
  "/quraanka",
  "/attendance",
  "/subcis",
  "/exams",
  "/services",
  "/batch-invoices",
  "/invoices",
  "/invoices/dashboard",
  "/payments",
  "/mobile-money",
  "/messages",
  "/announcements",
  "/application",
  "/reports",
  "/settings",
  "/users",
] as const;

export function routeAllowedForOrg(pathname: string, orgType: OrgType): boolean {
  if (orgType === "school") return pathname !== "/quraanka" && pathname !== "/subcis";
  if ((MADRASA_ROUTES as readonly string[]).includes(pathname)) return true;
  // Invoice detail pages live under /invoices/<id>.
  return pathname.startsWith("/invoices/");
}

/** Batch-invoice fee types. A madrasa has no buses, so the Bus Fee and
 * Combined (school + bus) modes are school-only; Service (per class)
 * is how a madrasa charges its monthly fee. */
export type BatchFeeType = "service" | "bus" | "employee" | "combined";

export function batchFeeTypesForOrg(orgType: OrgType): BatchFeeType[] {
  if (orgType === "madrasa") return ["service", "employee"];
  return ["service", "bus", "employee", "combined"];
}

/* ---------------- exam grade levels (Phase 34) ---------------- */

/**
 * Madrasa exam levels, percent-based so any max-marks total works.
 * A school keeps its letter grades (grade() in school.ts: A≥90 … F<50);
 * a madrasa shows the Arabic level, with the Somali label alongside
 * when the UI language is Somali.
 */
export interface MadrasaGradeLevel {
  minPct: number;
  english: string;
  arabic: string;
  somali: string;
}

export const MADRASA_GRADE_LEVELS: readonly MadrasaGradeLevel[] = [
  { minPct: 90, english: "Excellent", arabic: "ممتاز", somali: "Aad u fiican" },
  { minPct: 80, english: "Very good", arabic: "جيد جدا", somali: "Aad u wanaagsan" },
  { minPct: 70, english: "Good", arabic: "جيد", somali: "Wanaagsan" },
  { minPct: 50, english: "Acceptable", arabic: "مقبول", somali: "La aqbalay" },
  { minPct: 0, english: "Fail", arabic: "راسب", somali: "Dhacay" },
];

export function madrasaGradeLevel(pct: number): MadrasaGradeLevel {
  return (
    MADRASA_GRADE_LEVELS.find((l) => pct >= l.minPct) ??
    MADRASA_GRADE_LEVELS[MADRASA_GRADE_LEVELS.length - 1]!
  );
}

export type GradeLabelLang = "so" | "en" | "ar";

export function madrasaGradeLabel(pct: number, lang: GradeLabelLang = "ar"): string {
  const level = madrasaGradeLevel(pct);
  return lang === "so" ? `${level.arabic} (${level.somali})` : level.arabic;
}

/** Grade shown for a percent: Arabic level in a madrasa, letter in a school. */
export function gradeLabelForOrg(
  pct: number,
  orgType: OrgType,
  lang: GradeLabelLang = "ar",
): string {
  return orgType === "madrasa" ? madrasaGradeLabel(pct, lang) : grade(pct);
}

/* ---------------- madrasa languages (Phase 34) ---------------- */

/** A madrasa is Arabic + Somali only — no English. A school keeps all three. */
export function languagesForOrg(orgType: OrgType): GradeLabelLang[] {
  return orgType === "madrasa" ? ["ar", "so"] : ["so", "en", "ar"];
}

/**
 * Language to use on entering an org: English falls back in a madrasa to
 * the previously chosen madrasa language, else Somali.
 */
export function languageForOrg(
  lang: GradeLabelLang,
  orgType: OrgType,
  previousMadrasaLang?: string | null,
): GradeLabelLang {
  if (orgType !== "madrasa" || lang !== "en") return lang;
  return previousMadrasaLang === "ar" ? "ar" : "so";
}

/** localStorage key remembering the last Arabic/Somali choice in a madrasa. */
export const MADRASA_LANGUAGE_STORAGE_KEY = "saafi-madrasa-language";

/**
 * Payment methods in a madrasa: EVC Plus / Bank / SOS removed at the
 * owner's request. Existing school list is Cash, E-Dahab, Zaad, Bank,
 * Others — madrasa keeps Cash, E-Dahab, Zaad, Others.
 */
export function paymentMethodsForOrg(orgType: OrgType): PaymentMethod[] {
  if (orgType === "madrasa") return PAYMENT_METHODS.filter((m) => m !== "Bank");
  return [...PAYMENT_METHODS];
}

/* ---------------- weekly attendance grid (Sabti–Khamiis) ---------------- */

export interface WeekDay {
  date: string; // YYYY-MM-DD
  /** 6=Sat … 4=Thu in JS getDay() terms, in display order. */
  jsDay: number;
  somali: string;
  english: string;
}

const WEEK_DAYS: { jsDay: number; somali: string; english: string }[] = [
  { jsDay: 6, somali: "Sabti", english: "Saturday" },
  { jsDay: 0, somali: "Axad", english: "Sunday" },
  { jsDay: 1, somali: "Isniin", english: "Monday" },
  { jsDay: 2, somali: "Talaado", english: "Tuesday" },
  { jsDay: 3, somali: "Arbaco", english: "Wednesday" },
  { jsDay: 4, somali: "Khamiis", english: "Thursday" },
];

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseISODate(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

/** Saturday of the week containing `date` (madrasa week Sabti–Khamiis). */
export function weekStartSaturday(date: string): string {
  const d = parseISODate(date);
  const diff = (d.getDay() + 1) % 7; // Sat->0, Sun->1, … Fri->6
  d.setDate(d.getDate() - diff);
  return iso(d);
}

export function madrasaWeek(anyDateInWeek: string): WeekDay[] {
  const start = parseISODate(weekStartSaturday(anyDateInWeek));
  return WEEK_DAYS.map((w, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return { date: iso(d), jsDay: w.jsDay, somali: w.somali, english: w.english };
  });
}

export function shiftWeek(anyDateInWeek: string, weeks: number): string {
  const d = parseISODate(weekStartSaturday(anyDateInWeek));
  d.setDate(d.getDate() + weeks * 7);
  return iso(d);
}

export interface MonthAttendanceSummary {
  present: number;
  absent: number;
  excused: number;
  pct: number;
}

/** Monthly present/absent counts + % for one student (screenshot columns). */
export function monthAttendanceSummary(
  attendance: AttendanceRecord[],
  studentId: string,
  month: string, // YYYY-MM
): MonthAttendanceSummary {
  let present = 0;
  let absent = 0;
  let excused = 0;
  for (const record of attendance) {
    if (!record.date.startsWith(month)) continue;
    const status = record.entries?.[studentId];
    if (status === "Present" || status === "Late") present++;
    else if (status === "Absent") absent++;
    else if (status === "Excused") excused++;
  }
  const counted = present + absent;
  return {
    present,
    absent,
    excused,
    pct: counted === 0 ? 100 : Math.round((present / counted) * 100),
  };
}

/* ---------------- Qur'aan lesson parent notice ---------------- */

export const QURAN_NOT_KNOWN_MESSAGE =
  "Waalid, ardaygaagii maanta ma uusan garan casharkiisii. Fadlan xafiiska dugsiga la soo xiriir.";

/* ---------------- advances (hormarin) ---------------- */

/** Remaining salary-advance balance for one employee. */
export function salaryAdvanceBalance(extraPayments: ExtraPayment[], employeeId: string): number {
  return extraPayments
    .filter((p) => p.kind === "Employee Advance" && p.employeeId === employeeId)
    .reduce((sum, p) => {
      const months = Math.max(1, p.months ?? 1);
      const deducted = Math.min(months, (p.deductedMonths ?? []).length);
      return sum + p.amount * (1 - deducted / months);
    }, 0);
}

/**
 * Deduction due from one month's payroll for an employee: each advance
 * is spread evenly over its months; a month already deducted (or the
 * advance month itself) deducts nothing again.
 */
export function salaryAdvanceDeductionForMonth(
  extraPayments: ExtraPayment[],
  employeeId: string,
  month: string, // YYYY-MM
): { total: number; advanceIds: string[] } {
  let total = 0;
  const advanceIds: string[] = [];
  for (const p of extraPayments) {
    if (p.kind !== "Employee Advance" || p.employeeId !== employeeId) continue;
    const months = Math.max(1, p.months ?? 1);
    const deducted = p.deductedMonths ?? [];
    if (deducted.includes(month)) continue;
    if (deducted.length >= months) continue;
    if (month <= p.date.slice(0, 7)) continue; // deduction starts next month
    total += p.amount / months;
    advanceIds.push(p.id);
  }
  return { total: Math.round(total * 100) / 100, advanceIds };
}

/** Mark a payroll month as deducted on the given advances (immutable). */
export function applySalaryAdvanceDeduction(
  extraPayments: ExtraPayment[],
  advanceIds: string[],
  month: string,
): ExtraPayment[] {
  const ids = new Set(advanceIds);
  return extraPayments.map((p) =>
    ids.has(p.id) && !(p.deductedMonths ?? []).includes(month)
      ? { ...p, deductedMonths: [...(p.deductedMonths ?? []), month] }
      : p,
  );
}

/** Unapplied student fee advance (hormarin) balance. */
export function studentAdvanceBalance(extraPayments: ExtraPayment[], studentId: string): number {
  return extraPayments
    .filter((p) => p.kind === "Customer Advance" && p.studentId === studentId)
    .reduce((sum, p) => sum + Math.max(0, p.amount - (p.appliedAmount ?? 0)), 0);
}

/** Draw from a student's advance balance (immutable, oldest first). */
export function drawStudentAdvance(
  extraPayments: ExtraPayment[],
  studentId: string,
  amount: number,
): { extraPayments: ExtraPayment[]; drawn: number } {
  let remaining = amount;
  let drawn = 0;
  const next = extraPayments.map((p) => {
    if (remaining <= 0 || p.kind !== "Customer Advance" || p.studentId !== studentId) return p;
    const available = Math.max(0, p.amount - (p.appliedAmount ?? 0));
    const take = Math.min(available, remaining);
    if (take <= 0) return p;
    remaining -= take;
    drawn += take;
    return { ...p, appliedAmount: (p.appliedAmount ?? 0) + take };
  });
  return { extraPayments: next, drawn: Math.round(drawn * 100) / 100 };
}

/* ---------------- parent view (codsiga waalidka) ---------------- */

export interface ParentChildMadrasaView {
  studentId: string;
  latestQuran: { date: string; knew: boolean; note: string } | null;
  latestSubcis: { date: string; portion: string; knew: boolean } | null;
  advanceBalance: number;
}

/** What a parent sees for ONE linked child — never another child. */
export function parentChildMadrasaView(state: AppState, studentId: string): ParentChildMadrasaView {
  const quran = [...(state.quranLessonMarks ?? [])]
    .filter((m) => m.studentId === studentId)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  const subcisById = new Map((state.subcis ?? []).map((s) => [s.id, s]));
  const subcisMark = [...(state.subcisMarks ?? [])]
    .filter((m) => m.studentId === studentId && subcisById.has(m.subcisId))
    .sort((a, b) =>
      (subcisById.get(b.subcisId)?.date ?? "").localeCompare(
        subcisById.get(a.subcisId)?.date ?? "",
      ),
    )[0];
  const subcis = subcisMark ? subcisById.get(subcisMark.subcisId) : undefined;
  return {
    studentId,
    latestQuran: quran ? { date: quran.date, knew: quran.knew, note: quran.note } : null,
    latestSubcis:
      subcis && subcisMark
        ? { date: subcis.date, portion: subcis.portion, knew: subcisMark.knew }
        : null,
    advanceBalance: studentAdvanceBalance(state.extraPayments ?? [], studentId),
  };
}
