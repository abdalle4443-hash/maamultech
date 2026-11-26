import { describe, expect, it } from "vitest";

import {
  flaggedStudents,
  isLate,
  longestAbsenceRun,
  minutesAfterBell,
} from "@/lib/attendance-depth";
import { toCSV } from "@/lib/export";
import { createSampleState } from "@/lib/seed";
import type { AttendanceRecord } from "@/lib/types";

function record(classId: string, date: string, entries: Record<string, string>): AttendanceRecord {
  return {
    id: `rec-${date}`,
    classId,
    date,
    entries: entries as Record<string, "Present" | "Absent" | "Late" | "Excused">,
    savedAt: date,
  };
}

describe("attendance depth", () => {
  it("late threshold: the same arrival is late or on time depending on the threshold", () => {
    expect(minutesAfterBell("07:40")).toBe(10);
    expect(minutesAfterBell("07:30")).toBe(0);
    expect(minutesAfterBell("07:25")).toBe(-5);
    expect(minutesAfterBell("")).toBe(null);
    expect(minutesAfterBell("not-a-time")).toBe(null);
    // Acceptance: change the threshold and the verdict follows.
    expect(isLate("07:40", 15)).toBe(false); // 10 min after the bell, threshold 15
    expect(isLate("07:40", 5)).toBe(true); // same arrival, threshold 5
    expect(isLate("07:45", 15)).toBe(false); // exactly at the threshold = on time
    expect(isLate("07:46", 15)).toBe(true);
    expect(isLate("", 15)).toBe(null);
  });

  it("absence streaks: 3+ consecutive days are flagged", () => {
    const s = createSampleState();
    const cls = s.classes[0]!.id;
    const st = s.students[0]!;
    s.attendance = [
      record(cls, "2026-11-02", { [st.id]: "Absent" }),
      record(cls, "2026-11-03", { [st.id]: "Absent" }),
      record(cls, "2026-11-04", { [st.id]: "Absent" }),
      record(cls, "2026-11-05", { [st.id]: "Present" }),
      record(cls, "2026-11-09", { [st.id]: "Absent" }),
    ];
    const run = longestAbsenceRun(s, st.id);
    expect(run).toEqual({ days: 3, from: "2026-11-02", to: "2026-11-04" });
    const flags = flaggedStudents(s);
    const flag = flags.find((f) => f.student.id === st.id);
    expect(flag?.reason).toBe("absence-streak");
    expect(flag?.detail).toContain("3 days in a row");
  });

  it("non-consecutive absences do not make a streak", () => {
    const s = createSampleState();
    const cls = s.classes[0]!.id;
    const st = s.students[0]!;
    s.attendance = [
      record(cls, "2026-11-02", { [st.id]: "Absent" }),
      record(cls, "2026-11-04", { [st.id]: "Absent" }),
      record(cls, "2026-11-06", { [st.id]: "Absent" }),
    ];
    expect(longestAbsenceRun(s, st.id)?.days).toBe(1);
  });

  it("low attendance below 75% is flagged", () => {
    const s = createSampleState();
    const cls = s.classes[0]!.id;
    const st = s.students[1]!;
    s.attendance = [
      record(cls, "2026-11-02", { [st.id]: "Absent" }),
      record(cls, "2026-11-03", { [st.id]: "Absent" }),
      record(cls, "2026-11-04", { [st.id]: "Absent" }),
      record(cls, "2026-11-05", { [st.id]: "Present" }),
    ];
    // 1 of 4 attended = 25% — but the 3-day streak fires first.
    const flags = flaggedStudents(s);
    expect(flags.find((f) => f.student.id === st.id)?.reason).toBe("absence-streak");
    // With only 2 absences out of 4 days the low-attendance flag fires.
    s.attendance = [
      record(cls, "2026-11-02", { [st.id]: "Absent" }),
      record(cls, "2026-11-03", { [st.id]: "Absent" }),
      record(cls, "2026-11-04", { [st.id]: "Present" }),
      record(cls, "2026-11-05", { [st.id]: "Present" }),
    ];
    const flags2 = flaggedStudents(s);
    expect(flags2.find((f) => f.student.id === st.id)?.reason).toBe("low-attendance");
  });
});

describe("export", () => {
  it("CSV quotes commas, quotes and newlines", () => {
    const csv = toCSV(
      ["Student", "Class", "Phone"],
      [
        ["Ahmed, Ali", "Grade 1", "+252 61 000 0001"],
        ['Fadumo "F" Warsame', "Grade 2", null],
        ["Line\nBreak", "Grade 3", ""],
      ],
    );
    expect(csv).toBe(
      'Student,Class,Phone\n"Ahmed, Ali",Grade 1,+252 61 000 0001\n"Fadumo ""F"" Warsame",Grade 2,\n"Line\nBreak",Grade 3,\n',
    );
  });
});
