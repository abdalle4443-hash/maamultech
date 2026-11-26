import { describe, expect, it } from "vitest";

import { attendancePercentage, countStatuses } from "@/lib/school";
import type { AttendanceStatus } from "@/lib/types";

describe("countStatuses", () => {
  it("counts all four statuses including Excused", () => {
    const entries: Record<string, AttendanceStatus> = {
      a: "Present",
      b: "Absent",
      c: "Late",
      d: "Excused",
      e: "Present",
    };
    expect(countStatuses(entries)).toEqual({ Present: 2, Absent: 1, Late: 1, Excused: 1 });
  });

  it("returns zeros for an empty record", () => {
    expect(countStatuses({})).toEqual({ Present: 0, Absent: 0, Late: 0, Excused: 0 });
  });
});

describe("attendancePercentage", () => {
  it("excludes approved Excused absences from the attendance-rate denominator", () => {
    const records = [
      { entries: { s1: "Present" as const } },
      { entries: { s1: "Late" as const } },
      { entries: { s1: "Excused" as const } },
      { entries: { s1: "Absent" as const } },
    ];
    expect(attendancePercentage(records, "s1")).toBe(67);
  });

  it("returns null when every recorded day is an approved Excused absence", () => {
    expect(attendancePercentage([{ entries: { s1: "Excused" as const } }], "s1")).toBeNull();
  });

  it("returns null when the student has no recorded days yet", () => {
    expect(attendancePercentage([{ entries: {} }], "s1")).toBeNull();
    expect(attendancePercentage([], "s1")).toBeNull();
  });

  it("returns 100 when every recorded day was attended", () => {
    expect(attendancePercentage([{ entries: { s1: "Present" as const } }], "s1")).toBe(100);
  });

  it("ignores other students' entries", () => {
    const records = [
      { entries: { s1: "Present" as const, s2: "Absent" as const } },
      { entries: { s2: "Absent" as const } },
    ];
    expect(attendancePercentage(records, "s1")).toBe(100);
    expect(attendancePercentage(records, "s2")).toBe(0);
  });
});
