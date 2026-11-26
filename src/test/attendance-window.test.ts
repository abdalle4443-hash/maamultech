import { describe, expect, it } from "vitest";

import {
  canEditAttendance,
  editMinutesLeft,
  editWindowMinutes,
  isExamLocked,
} from "@/lib/attendance-window";
import { createEmptyState } from "@/lib/seed";
import type { AttendanceRecord } from "@/lib/types";

const record = (submittedAt?: string, reopened = false): AttendanceRecord => ({
  id: "r1",
  classId: "c1",
  date: "2026-11-21",
  entries: { s1: "Present" },
  savedAt: "2026-11-21",
  ...(submittedAt ? { submittedAt } : {}),
  reopened,
});

describe("attendance edit window", () => {
  it("defaults to 20 minutes", () => {
    expect(editWindowMinutes(createEmptyState())).toBe(20);
    const s = createEmptyState();
    s.attendanceSettings.editWindowMinutes = 10;
    expect(editWindowMinutes(s)).toBe(10);
  });

  it("allows edits inside the window and blocks them after it", () => {
    const now = new Date("2026-11-21T10:00:00Z");
    expect(canEditAttendance(record("2026-11-21T09:50:00Z"), 20, now)).toBe(true);
    expect(canEditAttendance(record("2026-11-21T09:39:00Z"), 20, now)).toBe(false);
    expect(editMinutesLeft(record("2026-11-21T09:50:00Z"), 20, now)).toBe(10);
    expect(editMinutesLeft(record("2026-11-21T09:00:00Z"), 20, now)).toBe(0);
  });

  it("respects the admin-chosen window from state in the lock check", () => {
    const now = new Date("2026-11-21T10:00:00Z");
    const s = createEmptyState();
    // Admin picked 10 minutes in Settings: 9 min after submit is still editable…
    s.attendanceSettings.editWindowMinutes = 10;
    expect(canEditAttendance(record("2026-11-21T09:51:00Z"), editWindowMinutes(s), now)).toBe(
      true,
    );
    // …but 11 min after submit is already locked, even though the 20-minute
    // default would still allow it.
    expect(canEditAttendance(record("2026-11-21T09:49:00Z"), editWindowMinutes(s), now)).toBe(
      false,
    );
    // Same record under the 60-minute choice stays editable.
    s.attendanceSettings.editWindowMinutes = 60;
    expect(canEditAttendance(record("2026-11-21T09:49:00Z"), editWindowMinutes(s), now)).toBe(
      true,
    );
  });

  it("lets the admin re-open a locked record, and leaves pre-Phase 7 records editable", () => {
    const now = new Date("2026-11-21T10:00:00Z");
    expect(canEditAttendance(record("2026-11-21T08:00:00Z", true), 20, now)).toBe(true);
    expect(canEditAttendance(record(undefined), 20, now)).toBe(true);
  });
});

describe("exam deadline lock", () => {
  it("locks after the deadline day and respects re-open", () => {
    const s = createEmptyState();
    s.examDeadlines = [
      { id: "d1", classId: "c1", examName: "Midterm", deadline: "2026-11-20", reopened: false, createdAt: "" },
    ];
    expect(isExamLocked(s, "c1", "Midterm", "2026-11-20")).toBe(false);
    expect(isExamLocked(s, "c1", "Midterm", "2026-11-21")).toBe(true);
    expect(isExamLocked(s, "c1", "Final", "2026-11-21")).toBe(false);
    s.examDeadlines[0]!.reopened = true;
    expect(isExamLocked(s, "c1", "Midterm", "2026-11-21")).toBe(false);
  });
});
