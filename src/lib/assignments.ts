/**
 * Phase 8: pure helpers for teacher assignments.
 * No React, no storage — easy to test.
 */
import { addDaysISO, todayISO } from "./format";
import type { AppState, Assignment, AssignmentSubmission } from "./types";

export type SubmissionStatus = "submitted" | "not_submitted" | "pending";

export interface AssignmentSummary {
  submitted: number;
  notSubmitted: number;
  pending: number;
  total: number;
}

export interface StudentAssignment {
  assignment: Assignment;
  subjectName: string;
  status: SubmissionStatus;
}

/** New assignments are due tomorrow by default. */
export function defaultAssignmentDueDate(): string {
  return addDaysISO(todayISO(), 1);
}

function byDueDateDesc(a: Assignment, b: Assignment): number {
  return b.dueDate.localeCompare(a.dueDate) || b.createdAt.localeCompare(a.createdAt);
}

/** All assignments for one class, newest due date first. */
export function assignmentsForClass(state: AppState, classId: string): Assignment[] {
  return state.assignments.filter((a) => a.classId === classId).sort(byDueDateDesc);
}

/**
 * Assignments a teacher is involved in: ones they created, plus ones for
 * classes they are assigned to. Unknown employee id = only what they created.
 */
export function assignmentsForTeacher(state: AppState, employeeId: string): Assignment[] {
  const employee = state.employees.find((e) => e.id === employeeId);
  const classIds = new Set(employee?.classIds ?? []);
  return state.assignments
    .filter((a) => a.createdBy === employeeId || classIds.has(a.classId))
    .sort(byDueDateDesc);
}

/** All submission rows recorded for one assignment. */
export function submissionsForAssignment(
  state: AppState,
  assignmentId: string,
): AssignmentSubmission[] {
  return state.assignmentSubmissions.filter((s) => s.assignmentId === assignmentId);
}

/**
 * One student's status for one assignment: "pending" when no submission row
 * exists yet, otherwise the row's submitted flag.
 */
export function submissionStatus(
  state: AppState,
  assignmentId: string,
  studentId: string,
): SubmissionStatus {
  const row = state.assignmentSubmissions.find(
    (s) => s.assignmentId === assignmentId && s.studentId === studentId,
  );
  if (!row) return "pending";
  return row.submitted ? "submitted" : "not_submitted";
}

/**
 * Assignments for one student (their class), with subject name and status.
 * Not yet due (due date >= today) first, then overdue — newest first
 * within each group.
 */
export function assignmentsDueForStudent(state: AppState, studentId: string): StudentAssignment[] {
  const student = state.students.find((s) => s.id === studentId);
  if (!student) return [];
  const today = todayISO();
  return assignmentsForClass(state, student.classId)
    .map((assignment) => ({
      assignment,
      subjectName:
        state.subjects.find((s) => s.id === assignment.subjectId)?.name ?? "—",
      status: submissionStatus(state, assignment.id, studentId),
    }))
    .sort((a, b) => {
      const aOverdue = a.assignment.dueDate < today ? 1 : 0;
      const bOverdue = b.assignment.dueDate < today ? 1 : 0;
      return aOverdue - bOverdue || byDueDateDesc(a.assignment, b.assignment);
    });
}

/**
 * Submission counts for one assignment. Total = students in the assignment's
 * class; pending = students with no submission row yet.
 */
export function assignmentSummary(state: AppState, assignmentId: string): AssignmentSummary {
  const assignment = state.assignments.find((a) => a.id === assignmentId);
  if (!assignment) return { submitted: 0, notSubmitted: 0, pending: 0, total: 0 };
  const total = state.students.filter((s) => s.classId === assignment.classId).length;
  const rows = submissionsForAssignment(state, assignmentId);
  const submitted = rows.filter((r) => r.submitted).length;
  const notSubmitted = rows.filter((r) => !r.submitted).length;
  return {
    submitted,
    notSubmitted,
    pending: Math.max(0, total - submitted - notSubmitted),
    total,
  };
}
