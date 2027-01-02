/**
 * Phase 33: madrasa organisation type inside MaamulTech.
 * Pure helpers (no DB/React) so gating, week grid, advances and the
 * parent view are unit-testable. Records live in the school workspace
 * AppState like assignments do — school_id isolation is the workspace
 * itself, and role projections in backend.server.ts filter them.
 */
import { grade, round2 } from "./school";
import type {
  AppState,
  AttendanceRecord,
  ExtraPayment,
  OrgType,
  PaymentMethod,
  Scholarship,
  Student,
  XifdiRecord,
} from "./types";
import { formatCurrentSurah, formatSubcisPortion } from "./surahs";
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
  // Phase 35: xifdi (Qur'aan memorisation) by juz brackets.
  "xifdi",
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

export const MADRASA_ONLY_MODULE_KEYS = ["quraanka", "subcis", "xifdi"] as const;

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
  "/xifdi",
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
  if (orgType === "school")
    return pathname !== "/quraanka" && pathname !== "/subcis" && pathname !== "/xifdi";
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

/* ---------------- madrasa scholarship (Phase 37) ---------------- */

/**
 * A madrasa has exactly three scholarship options:
 * - "None": no waiver, the family pays the full fee (0%).
 * - "Half": half-fee waiver (50%).
 * - "Full": full waiver, nothing to pay (100%).
 * The legacy school value "Free" is also 100%; in a madrasa it displays
 * as the full waiver and normalises to "Full" when the student is next
 * saved — the exact same percentage, so no amount ever changes.
 * A school keeps all four options unchanged.
 */
export const MADRASA_SCHOLARSHIPS: readonly Scholarship[] = ["None", "Half", "Full"];

export function scholarshipsForOrg(orgType: OrgType): readonly Scholarship[] {
  return orgType === "madrasa" ? MADRASA_SCHOLARSHIPS : ["None", "Half", "Full", "Free"];
}

/** Waiver percentage: None 0, Half 50, Full/Free 100. */
export function scholarshipWaiverPct(value: Scholarship | string): number {
  if (value === "Half") return 50;
  if (value === "Full" || value === "Free") return 100;
  return 0;
}

/** Legacy "Free" becomes "Full" in a madrasa (both are a 100% waiver). */
export function normalizeMadrasaScholarship(value: Scholarship): Scholarship {
  return value === "Free" ? "Full" : value;
}

/** i18n key for the madrasa Arabic label of a scholarship value. */
export function madrasaScholarshipLabelKey(value: Scholarship | string): string {
  if (value === "Half") return "Half-fee waiver (50%)";
  if (value === "Full" || value === "Free") return "Full waiver (100%)";
  return "No waiver (pays in full)";
}

/** Discount amount a scholarship gives on an invoice amount. */
export function scholarshipDiscount(amount: number, value: Scholarship | string): number {
  return round2((amount * scholarshipWaiverPct(value)) / 100);
}

/* ---------------- exam grade levels (Phase 34) ---------------- */

/**
 * Madrasa exam levels, percent-based so any max-marks total works.
 * A school keeps its letter grades (grade() in school.ts: A≥90 … F<50);
 * a madrasa shows the Arabic level only (Phase 37: no Somali
 * parenthetical — every word in the madrasa is Arabic).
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

export function madrasaGradeLabel(pct: number, _lang: GradeLabelLang = "ar"): string {
  // Phase 37: Arabic only, whatever language was active before.
  return madrasaGradeLevel(pct).arabic;
}

/** Grade shown for a percent: Arabic level in a madrasa, letter in a school. */
export function gradeLabelForOrg(
  pct: number,
  orgType: OrgType,
  lang: GradeLabelLang = "ar",
): string {
  return orgType === "madrasa" ? madrasaGradeLabel(pct, lang) : grade(pct);
}

/* ---------------- madrasa language (Phase 37) ---------------- */

/**
 * Phase 37: a madrasa is Arabic only — every word Arabic, RTL, no
 * language picker. A school keeps all three (so/en/ar) unchanged.
 */
export function languagesForOrg(orgType: OrgType): GradeLabelLang[] {
  return orgType === "madrasa" ? ["ar"] : ["so", "en", "ar"];
}

/**
 * Language to use on entering an org: a madrasa always forces Arabic,
 * whatever was chosen before; a school keeps the chosen language.
 */
export function languageForOrg(
  lang: GradeLabelLang,
  orgType: OrgType,
  _previousMadrasaLang?: string | null,
): GradeLabelLang {
  return orgType === "madrasa" ? "ar" : lang;
}

/** Legacy localStorage key (Phase 34 madrasa language choice). Phase 37
 *  forces Arabic, so nothing reads or writes it any more; kept only so
 *  old imports do not break. */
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

/* ---------------- xifdi: Qur'aan memorisation by juz (Phase 35) ---------------- */

/**
 * Students are grouped by how many juz they have memorised, in brackets
 * of five: the lower 5 juz (1–5), then 10 (6–10), 15, 20, 25 and 30
 * (26–30), plus a starting group for 0 juz.
 */
export interface XifdiBracket {
  key: string;
  min: number;
  max: number;
  somali: string;
  arabic: string;
}

export const XIFDI_BRACKETS: readonly XifdiBracket[] = [
  { key: "bilow", min: 0, max: 0, somali: "Bilow (0 juz)", arabic: "البداية (0 جزء)" },
  {
    key: "juz-5",
    min: 1,
    max: 5,
    somali: "5-ta juz ee hoose (1–5)",
    arabic: "الأجزاء الخمسة الأولى (1–5)",
  },
  { key: "juz-10", min: 6, max: 10, somali: "10-ka juz (6–10)", arabic: "10 أجزاء (6–10)" },
  { key: "juz-15", min: 11, max: 15, somali: "15-ka juz (11–15)", arabic: "15 جزءاً (11–15)" },
  { key: "juz-20", min: 16, max: 20, somali: "20-ka juz (16–20)", arabic: "20 جزءاً (16–20)" },
  { key: "juz-25", min: 21, max: 25, somali: "25-ka juz (21–25)", arabic: "25 جزءاً (21–25)" },
  { key: "juz-30", min: 26, max: 30, somali: "30-ka juz (26–30)", arabic: "30 جزءاً (26–30)" },
];

/** A juz count is a whole number 0–30; anything else is clamped. */
export function clampXifdiJuz(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(30, Math.max(0, Math.round(n)));
}

export function xifdiBracketForJuz(juz: number): XifdiBracket {
  const j = clampXifdiJuz(juz);
  return XIFDI_BRACKETS.find((b) => j >= b.min && j <= b.max) ?? XIFDI_BRACKETS[0]!;
}

export function xifdiBracketLabel(bracket: XifdiBracket, lang: GradeLabelLang = "ar"): string {
  return lang === "ar" ? bracket.arabic : bracket.somali;
}

/** Latest xifdi record for one student (date, then creation time). */
export function latestXifdiRecord(
  records: XifdiRecord[] | undefined,
  studentId: string,
): XifdiRecord | null {
  let latest: XifdiRecord | null = null;
  for (const r of records ?? []) {
    if (r.studentId !== studentId) continue;
    if (
      !latest ||
      r.date > latest.date ||
      (r.date === latest.date && (r.createdAt ?? "") >= (latest.createdAt ?? ""))
    )
      latest = r;
  }
  return latest;
}

/**
 * The student's current memorised juz count: the latest teacher/admin
 * update wins; before any update, the value from registration/import.
 */
export function studentXifdiJuz(
  student: Pick<Student, "id" | "xifdiJuz">,
  records: XifdiRecord[] | undefined,
): number {
  const latest = latestXifdiRecord(records, student.id);
  return clampXifdiJuz(latest ? latest.juz : (student.xifdiJuz ?? 0));
}

export interface XifdiGroup {
  bracket: XifdiBracket;
  students: Student[];
}

/** Students grouped into the juz brackets, in bracket order. */
export function groupStudentsByXifdiBracket(
  students: Student[],
  records: XifdiRecord[] | undefined,
): XifdiGroup[] {
  const groups = XIFDI_BRACKETS.map((bracket) => ({ bracket, students: [] as Student[] }));
  for (const student of students) {
    const bracket = xifdiBracketForJuz(studentXifdiJuz(student, records));
    groups.find((g) => g.bracket.key === bracket.key)!.students.push(student);
  }
  for (const group of groups) {
    group.students.sort(
      (a, b) =>
        studentXifdiJuz(b, records) - studentXifdiJuz(a, records) ||
        a.fullName.localeCompare(b.fullName),
    );
  }
  return groups;
}

/**
 * Record a xifdi update (immutable): appends one dated record, so the
 * history is kept and the latest record becomes the current count.
 */
export function applyXifdiUpdate(
  records: XifdiRecord[] | undefined,
  update: {
    id: string;
    student: Pick<Student, "id" | "classId">;
    juz: number;
    date: string;
    createdAt: string;
  },
): XifdiRecord[] {
  return [
    ...(records ?? []),
    {
      id: update.id,
      studentId: update.student.id,
      classId: update.student.classId,
      juz: clampXifdiJuz(update.juz),
      date: update.date,
      createdAt: update.createdAt,
    },
  ];
}

/* ---------------- weekly attendance grid (Sabti–Khamiis) ---------------- */

export interface WeekDay {
  date: string; // YYYY-MM-DD
  /** 6=Sat … 4=Thu in JS getDay() terms, in display order. */
  jsDay: number;
  somali: string;
  arabic: string;
  english: string;
}

const WEEK_DAYS: { jsDay: number; somali: string; arabic: string; english: string }[] = [
  { jsDay: 6, somali: "Sabti", arabic: "السبت", english: "Saturday" },
  { jsDay: 0, somali: "Axad", arabic: "الأحد", english: "Sunday" },
  { jsDay: 1, somali: "Isniin", arabic: "الاثنين", english: "Monday" },
  { jsDay: 2, somali: "Talaado", arabic: "الثلاثاء", english: "Tuesday" },
  { jsDay: 3, somali: "Arbaco", arabic: "الأربعاء", english: "Wednesday" },
  { jsDay: 4, somali: "Khamiis", arabic: "الخميس", english: "Thursday" },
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
    return { date: iso(d), jsDay: w.jsDay, somali: w.somali, arabic: w.arabic, english: w.english };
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

/* ---------------- Liiska Cas: the red list (Phase 35) ---------------- */

/** Days in one madrasa week that put a student on the red list. */
export const LIISKA_CAS_THRESHOLD = 2;

export interface LiiskaCasEntry {
  student: Student;
  /** Distinct dates in the week, in week order. */
  dates: string[];
  count: number;
}

export interface LiiskaCas {
  week: WeekDay[];
  /** Did not know the Qur'aan lesson on 2+ days this week. */
  lesson: LiiskaCasEntry[];
  /** Absent on 2+ days this week (Excused/Late do not count). */
  absent: LiiskaCasEntry[];
}

/**
 * Liiska Cas for the Sabti–Khamiis week containing `anyDateInWeek`:
 * a student who did not know the Qur'aan lesson (khalad) on 2 or more
 * days, or was absent on 2 or more days, is on the red list. Friday
 * and other weeks never count; the same day twice counts once.
 */
export function liiskaCas(
  state: Pick<AppState, "students" | "attendance" | "quranLessonMarks">,
  anyDateInWeek: string,
  threshold: number = LIISKA_CAS_THRESHOLD,
): LiiskaCas {
  const week = madrasaWeek(anyDateInWeek);
  const weekDates = new Set(week.map((d) => d.date));
  const active = new Map(
    (state.students ?? []).filter((st) => st.isActive !== false).map((st) => [st.id, st]),
  );
  const collect = (datesByStudent: Map<string, Set<string>>): LiiskaCasEntry[] =>
    [...datesByStudent.entries()]
      .filter(([, dates]) => dates.size >= threshold)
      .map(([studentId, dates]) => ({
        student: active.get(studentId)!,
        dates: week.filter((d) => dates.has(d.date)).map((d) => d.date),
        count: dates.size,
      }))
      .sort((a, b) => b.count - a.count || a.student.fullName.localeCompare(b.student.fullName));

  const lessonDates = new Map<string, Set<string>>();
  for (const mark of state.quranLessonMarks ?? []) {
    if (mark.knew || !weekDates.has(mark.date) || !active.has(mark.studentId)) continue;
    if (!lessonDates.has(mark.studentId)) lessonDates.set(mark.studentId, new Set());
    lessonDates.get(mark.studentId)!.add(mark.date);
  }
  const absentDates = new Map<string, Set<string>>();
  for (const record of state.attendance ?? []) {
    if (!weekDates.has(record.date)) continue;
    for (const [studentId, status] of Object.entries(record.entries ?? {})) {
      if (status !== "Absent" || !active.has(studentId)) continue;
      if (!absentDates.has(studentId)) absentDates.set(studentId, new Set());
      absentDates.get(studentId)!.add(record.date);
    }
  }
  return { week, lesson: collect(lessonDates), absent: collect(absentDates) };
}

/* ---------------- Qur'aan lesson parent notice ---------------- */

/** Phase 37: Arabic, like every other word in the madrasa. */
export const QURAN_NOT_KNOWN_MESSAGE =
  "ولي الأمر، لم يعرف طفلك درس القرآن اليوم. يرجى التواصل مع إدارة المدرسة.";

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
  /** Phase 35: the child's xifdi — juz count, bracket and progress. */
  xifdi: {
    juz: number;
    bracketKey: string;
    bracketSomali: string;
    bracketArabic: string;
    pct: number;
    currentSurah: string;
    updatedAt: string | null;
  };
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
  const student = (state.students ?? []).find((st) => st.id === studentId);
  const juz = student ? studentXifdiJuz(student, state.xifdiRecords) : 0;
  const bracket = xifdiBracketForJuz(juz);
  return {
    studentId,
    xifdi: {
      juz,
      bracketKey: bracket.key,
      bracketSomali: bracket.somali,
      bracketArabic: bracket.arabic,
      pct: Math.round((juz / 30) * 100),
      currentSurah: formatCurrentSurah(student?.currentSurah),
      updatedAt: latestXifdiRecord(state.xifdiRecords, studentId)?.date ?? null,
    },
    latestQuran: quran ? { date: quran.date, knew: quran.knew, note: quran.note } : null,
    latestSubcis:
      subcis && subcisMark
        ? { date: subcis.date, portion: formatSubcisPortion(subcis), knew: subcisMark.knew }
        : null,
    advanceBalance: studentAdvanceBalance(state.extraPayments ?? [], studentId),
  };
}
