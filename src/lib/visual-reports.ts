/**
 * Phase 8 — visual "AI Report" data (pure logic, no React).
 *
 * Everything here is computed from the real AppState — nothing is invented.
 * The word "AI" in the tab label means automatic charts and insights computed
 * on this school's own data; no external model or service is involved.
 */
import { getFormatLanguage, todayISO } from "./format";
import { classAverages } from "./report-card";
import { invoiceTotals, round2 } from "./school";
import type { AppState } from "./types";

export interface MonthlyFinanceRow {
  /** "YYYY-MM" */
  month: string;
  /** Payments recorded in this month. */
  collected: number;
  /** Invoice totals issued in this month. */
  invoiced: number;
  /** Cumulative invoiced minus cumulative collected up to the end of this month. */
  outstanding: number;
}

export interface AttendanceTrendRow {
  /** "YYYY-MM" */
  month: string;
  /** Attendance rate % for the month, null when nothing countable was marked. */
  ratePct: number | null;
}

export interface ClassAttendanceRow {
  className: string;
  /** Attendance rate % across all records of the class, null when none countable. */
  ratePct: number | null;
  /** Number of daily attendance records taken for this class. */
  markedDays: number;
}

export interface GenderSplit {
  male: number;
  female: number;
  total: number;
  malePct: number;
  femalePct: number;
}

export interface NewestExamAverages {
  /** Newest exam-set name across all classes, null when there are no exams. */
  examName: string | null;
  averages: { className: string; avgPct: number | null; satCount: number; totalStudents: number }[];
}

/** "YYYY-MM" of an ISO date string. */
function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** Ascending list of `count` months ending at `endMonth` ("YYYY-MM"). */
function monthWindow(endMonth: string, count: number): string[] {
  const n = Math.max(1, Math.floor(count));
  const [y, m] = endMonth.split("-").map(Number);
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y!, m! - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

/** Latest "YYYY-MM" in a list, or null when the list is empty. */
function latestMonth(months: string[]): string | null {
  if (months.length === 0) return null;
  return months.reduce((a, b) => (a > b ? a : b));
}

/** Score of one attendance status: Present 1, Late 0.5, Absent 0, Excused excluded. */
function statusScore(status: string): number | null {
  if (status === "Present") return 1;
  if (status === "Late") return 0.5;
  if (status === "Absent") return 0;
  return null; // Excused (and anything unknown) does not count.
}

/** Rate % from a scored total, null when nothing was countable. */
function rateFrom(score: number, counted: number): number | null {
  if (counted === 0) return null;
  return round2((score / counted) * 100);
}

/**
 * Per-month finance for the `months` ending at the latest month that has an
 * invoice or a payment (the current month when there is no finance data yet).
 * Outstanding is the balance at month end: all invoiced up to that month
 * minus all collected up to that month, so invoices from before the window
 * still count towards it.
 */
export function monthlyFinance(state: AppState, months = 12): MonthlyFinanceRow[] {
  const anchor =
    latestMonth([
      ...state.invoices.map((i) => monthOf(i.date)),
      ...state.payments.map((p) => monthOf(p.date)),
    ]) ?? todayISO().slice(0, 7);
  return monthWindow(anchor, months).map((month) => {
    const collected = round2(
      state.payments.filter((p) => monthOf(p.date) === month).reduce((a, p) => a + p.amount, 0),
    );
    const invoiced = round2(
      state.invoices
        .filter((i) => monthOf(i.date) === month)
        .reduce((a, i) => a + invoiceTotals(i).total, 0),
    );
    const cumInvoiced = round2(
      state.invoices
        .filter((i) => monthOf(i.date) <= month)
        .reduce((a, i) => a + invoiceTotals(i).total, 0),
    );
    const cumCollected = round2(
      state.payments.filter((p) => monthOf(p.date) <= month).reduce((a, p) => a + p.amount, 0),
    );
    return { month, collected, invoiced, outstanding: round2(cumInvoiced - cumCollected) };
  });
}

/**
 * Per-month attendance rate % for the `months` ending at the latest month
 * with an attendance record (the current month when there are no records).
 * Present counts 1, Late 0.5, Absent 0; Excused is excluded. Null when a
 * month has no countable records.
 */
export function attendanceTrend(state: AppState, months = 12): AttendanceTrendRow[] {
  const anchor =
    latestMonth(state.attendance.map((r) => monthOf(r.date))) ?? todayISO().slice(0, 7);
  return monthWindow(anchor, months).map((month) => {
    let score = 0;
    let counted = 0;
    for (const record of state.attendance.filter((r) => monthOf(r.date) === month)) {
      for (const status of Object.values(record.entries)) {
        const s = statusScore(status);
        if (s === null) continue;
        counted += 1;
        score += s;
      }
    }
    return { month, ratePct: rateFrom(score, counted) };
  });
}

/** Attendance rate per class across all of its daily records. */
export function perClassAttendance(state: AppState): ClassAttendanceRow[] {
  return state.classes.map((cls) => {
    const records = state.attendance.filter((r) => r.classId === cls.id);
    let score = 0;
    let counted = 0;
    for (const record of records) {
      for (const status of Object.values(record.entries)) {
        const s = statusScore(status);
        if (s === null) continue;
        counted += 1;
        score += s;
      }
    }
    return { className: cls.name, ratePct: rateFrom(score, counted), markedDays: records.length };
  });
}

/** Students by gender. Percentages are 0 when there are no students. */
export function enrollmentByGender(state: AppState): GenderSplit {
  const male = state.students.filter((s) => s.gender === "Male").length;
  const female = state.students.filter((s) => s.gender === "Female").length;
  const total = state.students.length;
  return {
    male,
    female,
    total,
    malePct: total === 0 ? 0 : round2((male / total) * 100),
    femalePct: total === 0 ? 0 : round2((female / total) * 100),
  };
}

/** Name of the newest exam set: the set name whose latest exam date is the
 * most recent across all classes. Null when there are no exams. */
export function newestExamSetName(state: AppState): string | null {
  if (state.exams.length === 0) return null;
  const newestByName = new Map<string, string>();
  for (const e of state.exams) {
    if (!newestByName.has(e.name) || (newestByName.get(e.name) ?? "") < e.date) {
      newestByName.set(e.name, e.date);
    }
  }
  const [newest] = [...newestByName.entries()].sort(
    (a, b) => b[1].localeCompare(a[1]) || a[0].localeCompare(b[0]),
  )!;
  return newest?.[0] ?? null;
}

/**
 * Class averages for the newest exam set: the set name whose latest exam
 * date is the most recent across all classes. Null name + empty averages
 * when there are no exams.
 */
export function examClassAveragesForNewestSet(state: AppState): NewestExamAverages {
  const examName = newestExamSetName(state);
  return { examName, averages: examName ? classAverages(state, examName) : [] };
}

/** One decimal place, without a trailing ".0" (50, not 50.0). */
function fmtPct(n: number): string {
  return String(Math.round(n * 10) / 10);
}

/**
 * Short rule-based sentences computed ONLY from the data above — never
 * invented. An insight appears only when its underlying data exists, so an
 * empty school returns []. In particular the collection-trend insight needs
 * payments in at least two months.
 *
 * Pass `{ includeFinance: false }` for roles that must never see money
 * (Phase 11 dashboard: teachers): the collection-trend insight is skipped
 * and only attendance / enrolment / exam insights are returned.
 */
export function buildInsights(state: AppState, opts?: { includeFinance?: boolean }): string[] {
  const includeFinance = opts?.includeFinance ?? true;
  const insights: string[] = [];
  const finance = monthlyFinance(state, 12);
  const perClass = perClassAttendance(state);
  const gender = enrollmentByGender(state);
  const exam = examClassAveragesForNewestSet(state);

  // Biggest month-over-month collection drop. A trend needs payments in at
  // least two months — one month of payments (and months of zero) is not a trend.
  const paymentMonths = new Set(
    state.payments.filter((p) => p.amount > 0).map((p) => p.date.slice(0, 7)),
  );
  let worstDrop: { month: string; prevMonth: string; pct: number } | null = null;
  if (paymentMonths.size >= 2) {
    for (let i = 1; i < finance.length; i++) {
      const prev = finance[i - 1]!;
      const cur = finance[i]!;
      if (prev.collected <= 0 || cur.collected >= prev.collected) continue;
      const pct = ((prev.collected - cur.collected) / prev.collected) * 100;
      if (!worstDrop || pct > worstDrop.pct) {
        worstDrop = { month: cur.month, prevMonth: prev.month, pct };
      }
    }
  }
  if (includeFinance && worstDrop) {
    insights.push(
      getFormatLanguage() === "ar"
        ? `كان التحصيل في ${worstDrop.month} أقل بنسبة ${fmtPct(worstDrop.pct)}% من ${worstDrop.prevMonth}.`
        : `Collection in ${worstDrop.month} was ${fmtPct(worstDrop.pct)}% lower than ${worstDrop.prevMonth}.`,
    );
  }

  // Lowest-attendance class.
  const withRate = perClass.filter((c) => c.ratePct !== null);
  if (withRate.length > 0) {
    const lowest = withRate.reduce((a, b) => ((b.ratePct ?? 100) < (a.ratePct ?? 100) ? b : a));
    insights.push(
      getFormatLanguage() === "ar"
        ? `${lowest.className} لديه أقل حضور بنسبة ${lowest.ratePct}%.`
        : `${lowest.className} has the lowest attendance at ${lowest.ratePct}%.`,
    );
  }

  // Gender split.
  if (gender.total > 0) {
    insights.push(
      getFormatLanguage() === "ar"
        ? `الطلاب الذكور ${gender.malePct}% من المسجلين والطالبات الإناث ${gender.femalePct}%.`
        : `Male students are ${gender.malePct}% of enrolment and female students are ${gender.femalePct}%.`,
    );
  }

  // Best (and worst, when different) class average in the newest exam set.
  if (exam.examName) {
    const avgs = exam.averages.filter((a) => a.avgPct !== null);
    if (avgs.length > 0) {
      const best = avgs.reduce((a, b) => ((b.avgPct ?? 0) > (a.avgPct ?? 0) ? b : a));
      insights.push(
        getFormatLanguage() === "ar"
          ? `${best.className} لديه أعلى متوسط فصل بنسبة ${best.avgPct}% في ${exam.examName}.`
          : `${best.className} has the highest class average at ${best.avgPct}% in ${exam.examName}.`,
      );
      if (avgs.length > 1) {
        const worst = avgs.reduce((a, b) => ((b.avgPct ?? 100) < (a.avgPct ?? 100) ? b : a));
        if (worst.className !== best.className) {
          insights.push(
            getFormatLanguage() === "ar"
              ? `${worst.className} لديه أقل متوسط فصل بنسبة ${worst.avgPct}% في ${exam.examName}.`
              : `${worst.className} has the lowest class average at ${worst.avgPct}% in ${exam.examName}.`,
          );
        }
      }
    }
  }

  return insights;
}
