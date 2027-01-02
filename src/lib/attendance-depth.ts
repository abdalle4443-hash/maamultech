import { attendancePercentage } from "./school";
import { getFormatLanguage } from "./format";
import type { AppState, AttendanceStatus, Student } from "./types";

/**
 * Attendance depth (§13): late-arrival threshold, absence streaks and
 * oversight flags.
 *
 * The school bell is 07:30. A student who arrives more than
 * `lateThresholdMinutes` after the bell counts as Late.
 */

export const BELL_TIME = "07:30";

function toMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/** Minutes after the 07:30 bell, or null when the time is missing/invalid. */
export function minutesAfterBell(arrivedAt: string | undefined): number | null {
  if (!arrivedAt) return null;
  const t = toMinutes(arrivedAt);
  if (t === null) return null;
  return t - toMinutes(BELL_TIME)!;
}

/**
 * Does this arrival count as Late under the threshold? null = no arrival time
 * recorded, so no verdict. Exactly at the threshold is still on time.
 */
export function isLate(arrivedAt: string | undefined, thresholdMinutes: number): boolean | null {
  const after = minutesAfterBell(arrivedAt);
  if (after === null) return null;
  return after > thresholdMinutes;
}

/** Longest run of consecutive calendar days the student was marked Absent. */
export function longestAbsenceRun(
  s: AppState,
  studentId: string,
): { days: number; from: string; to: string } | null {
  const absentDates = new Set<string>();
  for (const r of s.attendance) {
    if (r.entries[studentId] === "Absent") absentDates.add(r.date);
  }
  const dates = [...absentDates].sort();
  let best: { days: number; from: string; to: string } | null = null;
  let run = 0;
  let runStart = "";
  let prev: Date | null = null;
  for (const d of dates) {
    const cur = new Date(`${d}T00:00:00Z`);
    if (prev && cur.getTime() - prev.getTime() === 24 * 60 * 60 * 1000) {
      run += 1;
    } else {
      run = 1;
      runStart = d;
    }
    if (!best || run > best.days) best = { days: run, from: runStart, to: d };
    prev = cur;
  }
  return best;
}

export interface AttendanceFlag {
  student: Student;
  reason: "absence-streak" | "low-attendance" | "open-case";
  detail: string;
}

/**
 * The automatic warning for ONE student (Phase 3 — Sanabil "Automatic Student
 * Warning Status"): absent 3+ days in a row, attendance below the configured
 * threshold, or an open case record. Priority: streak, then low attendance,
 * then open case. Returns null when nothing applies.
 */
export function flagForStudent(s: AppState, st: Student): AttendanceFlag | null {
  const warnBelow = s.attendanceSettings?.lowAttendanceWarningPct ?? 75;
  const run = longestAbsenceRun(s, st.id);
  if (run && run.days >= 3) {
    return {
      student: st,
      reason: "absence-streak",
      detail:
        getFormatLanguage() === "ar"
          ? `غائب ${run.days} أيام متتالية (${run.from} – ${run.to})`
          : `Absent ${run.days} days in a row (${run.from} – ${run.to})`,
    };
  }
  const pct = attendancePercentage(
    s.attendance.filter((r) => r.entries[st.id] !== undefined),
    st.id,
  );
  if (pct !== null && pct < warnBelow) {
    return {
      student: st,
      reason: "low-attendance",
      detail: getFormatLanguage() === "ar" ? `الحضور ${pct}%` : `Attendance ${pct}%`,
    };
  }
  const open = s.attendanceCases.filter((c) => c.studentId === st.id && c.status === "open");
  if (open.length > 0) {
    return {
      student: st,
      reason: "open-case",
      detail:
        getFormatLanguage() === "ar"
          ? `${open.length} حالة مفتوحة`
          : `${open.length} open case${open.length > 1 ? "s" : ""}`,
    };
  }
  return null;
}

/** Automatic warning for one student by id (null when nothing applies). */
export function studentWarning(s: AppState, studentId: string): AttendanceFlag | null {
  const st = s.students.find((x) => x.id === studentId);
  return st ? flagForStudent(s, st) : null;
}

/**
 * Special Attendance Oversight: students to look at — absent 3+ days in a row,
 * attendance below the warning threshold, or an open case record.
 */
export function flaggedStudents(s: AppState): AttendanceFlag[] {
  const flags: AttendanceFlag[] = [];
  for (const st of s.students) {
    const flag = flagForStudent(s, st);
    if (flag) flags.push(flag);
  }
  return flags;
}

/** Open case records for one student, newest first. */
export function openCases(s: AppState, studentId: string) {
  return s.attendanceCases
    .filter((c) => c.studentId === studentId && c.status === "open")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
