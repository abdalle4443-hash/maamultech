/**
 * Phase 38: a student marked Absent on every attendance day for 3
 * consecutive school weeks is deactivated automatically (isActive=false).
 *
 * Rules (conservative — a wrong deactivation is worse than a late one):
 * - Attendance days are the org's own: school Saturday–Wednesday (the
 *   timetable week), madrasa Saturday–Thursday (Sabti–Khamiis). Marks on
 *   other days (Thursday/Friday in a school, Friday in a madrasa) never
 *   count, for or against.
 * - A week only counts when EVERY attendance day of that week has an
 *   explicit Absent mark for the student. Attendance simply not recorded
 *   (a missing day, a holiday week with no register) never counts, and a
 *   Present/Late/Excused mark anywhere in the week breaks it.
 * - The 3 weeks must be consecutive calendar weeks, and the student must
 *   not have a Present/Late/Excused mark after them (a student who came
 *   back is never deactivated for an old absence).
 * - Marks after `asOf` (future-dated) are ignored, so pre-marking cannot
 *   deactivate early; the week completes on its last attendance day.
 * - After an admin reactivates a student, only marks after the
 *   reactivation date count, so the same old absence cannot immediately
 *   re-deactivate them — a fresh 3 absent weeks can.
 *
 * History is untouched: attendance, invoices and marks stay exactly as
 * they are. Deactivated students are excluded from attendance lists and
 * new batch invoices by the existing isActive filters.
 */
import { parseISODate, weekStartSaturday } from "./madrasa";
import type { AppState, AttendanceRecord, Student } from "./types";

export const AUTO_DEACTIVATE_WEEKS = 3;

/** Offsets from Saturday that are attendance days, per org type. */
export function attendanceDayOffsets(orgType: string | null | undefined): number[] {
  return orgType === "madrasa" ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4];
}

function iso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDays(date: string, days: number): string {
  const d = parseISODate(date);
  d.setDate(d.getDate() + days);
  return iso(d);
}

/** Offset from Saturday (0=Sat … 6=Fri) of a YYYY-MM-DD date. */
function offsetFromSaturday(date: string): number {
  return (parseISODate(date).getDay() + 1) % 7;
}

/**
 * The student's explicit marks on attendance days up to `asOf`, as
 * date -> "Absent" | "other". A date marked both Absent and something
 * else (e.g. two class registers) counts as "other": the student was
 * seen somewhere that day.
 */
function marksByDate(
  student: Student,
  attendance: AttendanceRecord[],
  orgType: string | null | undefined,
  asOf: string,
): Map<string, "Absent" | "other"> {
  const offsets = new Set(attendanceDayOffsets(orgType));
  const after = student.reactivatedAt ? student.reactivatedAt.slice(0, 10) : null;
  const marks = new Map<string, "Absent" | "other">();
  for (const record of attendance ?? []) {
    const date = record.date;
    if (!date || date > asOf) continue;
    if (after && date <= after) continue;
    if (!offsets.has(offsetFromSaturday(date))) continue;
    const status = record.entries?.[student.id];
    if (!status) continue;
    if (status === "Absent") {
      if (!marks.has(date)) marks.set(date, "Absent");
    } else {
      marks.set(date, "other");
    }
  }
  return marks;
}

/**
 * Consecutive fully-absent weeks ending at the student's most recent
 * qualifying week, or 0 when they have since been marked
 * Present/Late/Excused, or no week is fully covered by Absent marks.
 */
export function absentStreakWeeks(
  student: Student,
  attendance: AttendanceRecord[],
  orgType: string | null | undefined,
  asOf: string,
): number {
  const offsets = attendanceDayOffsets(orgType);
  const marks = marksByDate(student, attendance, orgType, asOf);
  if (marks.size === 0) return 0;

  // Weeks where every attendance day is an explicit Absent mark.
  const qualifying = new Set<string>();
  for (const [date, mark] of marks) {
    if (mark !== "Absent") continue;
    const start = weekStartSaturday(date);
    if (qualifying.has(start)) continue;
    if (offsets.every((o) => marks.get(addDays(start, o)) === "Absent")) qualifying.add(start);
  }
  if (qualifying.size === 0) return 0;

  const lastOffset = offsets[offsets.length - 1]!;
  const weeks = [...qualifying].sort().reverse();
  for (const week of weeks) {
    const weekEnd = addDays(week, lastOffset);
    // Came back after this week: it (and anything older) cannot count.
    let returned = false;
    for (const [date, mark] of marks) {
      if (mark === "other" && date > weekEnd) {
        returned = true;
        break;
      }
    }
    if (returned) continue;
    let streak = 0;
    let cursor = week;
    while (qualifying.has(cursor)) {
      streak += 1;
      cursor = addDays(cursor, -7);
    }
    return streak;
  }
  return 0;
}

export function shouldAutoDeactivate(
  student: Student,
  attendance: AttendanceRecord[],
  orgType: string | null | undefined,
  asOf: string,
): boolean {
  return (
    student.isActive !== false &&
    absentStreakWeeks(student, attendance, orgType, asOf) >= AUTO_DEACTIVATE_WEEKS
  );
}

/**
 * Deactivate every active student absent for 3 consecutive full weeks.
 * Returns the original state object unchanged when nobody qualifies, so
 * callers can tell "nothing happened" by reference / empty list.
 */
export function applyAutoDeactivation(
  state: AppState,
  orgType: string | null | undefined,
  asOf: string,
): { state: AppState; deactivated: Student[] } {
  const deactivated = (state.students ?? []).filter((st) =>
    shouldAutoDeactivate(st, state.attendance ?? [], orgType, asOf),
  );
  if (deactivated.length === 0) return { state, deactivated };
  const ids = new Set(deactivated.map((st) => st.id));
  return {
    state: {
      ...state,
      students: state.students.map((st) =>
        ids.has(st.id) ? { ...st, isActive: false, autoDeactivatedAt: asOf } : st,
      ),
    },
    deactivated,
  };
}

/** Students currently deactivated by the 3-week rule (dashboard notice). */
export function autoDeactivatedStudents(state: AppState): Student[] {
  return (state.students ?? []).filter((st) => st.isActive === false && !!st.autoDeactivatedAt);
}

/** Manual deactivation by an admin — not counted as auto-deactivated. */
export function deactivateStudentManually(student: Student): Student {
  const { autoDeactivatedAt: _cleared, ...rest } = student;
  return { ...rest, isActive: false };
}

/**
 * Manual reactivation: active again, auto-deactivation cleared, and the
 * date remembered so only absence after it can deactivate them again.
 */
export function reactivateStudent(student: Student, date: string): Student {
  const { autoDeactivatedAt: _cleared, ...rest } = student;
  return { ...rest, isActive: true, reactivatedAt: date };
}
