/**
 * Phase 7 — edit-window and deadline locks (pure logic).
 *
 * Attendance: after a teacher submits a record they may still edit it for
 * `editWindowMinutes` (default 20, admin-set in Settings). After that the
 * record is locked until the admin re-opens it.
 *
 * Exams: a deadline set by the admin locks mark entry for that exam set
 * (class + exam name) at the end of the deadline day, until re-opened.
 */
import type { AppState, AttendanceRecord } from "./types";

/** Minutes a teacher may still edit attendance after submitting (default 20). */
export function editWindowMinutes(state: AppState): number {
  const n = state.attendanceSettings?.editWindowMinutes;
  return typeof n === "number" && n > 0 ? n : 20;
}

/** True when the teacher may still edit this attendance record. */
export function canEditAttendance(
  record: AttendanceRecord,
  windowMinutes: number,
  now: Date = new Date(),
): boolean {
  if (record.reopened) return true;
  // Records saved before Phase 7 have no submit time: they stay editable.
  if (!record.submittedAt) return true;
  const submitted = new Date(record.submittedAt).getTime();
  if (!Number.isFinite(submitted)) return true;
  return now.getTime() - submitted <= windowMinutes * 60_000;
}

/** Minutes left in the edit window (0 when expired). */
export function editMinutesLeft(
  record: AttendanceRecord,
  windowMinutes: number,
  now: Date = new Date(),
): number {
  if (record.reopened || !record.submittedAt) return windowMinutes;
  const submitted = new Date(record.submittedAt).getTime();
  if (!Number.isFinite(submitted)) return windowMinutes;
  return Math.max(0, Math.ceil((submitted + windowMinutes * 60_000 - now.getTime()) / 60_000));
}

/** The deadline for one exam set, if the admin set one. */
export function examDeadlineFor(state: AppState, classId: string, examName: string) {
  return (state.examDeadlines ?? []).find(
    (d) => d.classId === classId && d.examName === examName,
  );
}

/** True when marks for this exam set are locked (deadline passed, not re-opened). */
export function isExamLocked(
  state: AppState,
  classId: string,
  examName: string,
  todayISO: string,
): boolean {
  const deadline = examDeadlineFor(state, classId, examName);
  if (!deadline || deadline.reopened) return false;
  // Locked once the deadline day is over: today (YYYY-MM-DD) after deadline.
  return todayISO > deadline.deadline;
}
