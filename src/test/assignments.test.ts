import { describe, expect, it } from "vitest";

import {
  assignmentsDueForStudent,
  assignmentsForClass,
  assignmentsForTeacher,
  assignmentSummary,
  defaultAssignmentDueDate,
  submissionStatus,
  submissionsForAssignment,
} from "@/lib/assignments";
import { addDaysISO, todayISO } from "@/lib/format";
import { createEmptyState } from "@/lib/seed";
import type { AppState } from "@/lib/types";

function buildState(): AppState {
  const s = createEmptyState();
  s.classes = [
    { id: "c1", name: "Class 1" },
    { id: "c2", name: "Class 2" },
  ];
  s.subjects = [
    { id: "sub1", name: "Maths" },
    { id: "sub2", name: "English" },
  ];
  s.employees = [
    {
      id: "t1",
      fullName: "Amina Teacher",
      role: "Teacher",
      phone: "",
      salary: 0,
      startDate: "2026-01-01",
      subjects: ["sub1"],
      classIds: ["c1"],
    },
    {
      id: "t2",
      fullName: "Hassan Teacher",
      role: "Teacher",
      phone: "",
      salary: 0,
      startDate: "2026-01-01",
      subjects: ["sub2"],
      classIds: ["c2"],
    },
  ];
  s.students = [
    {
      id: "s1",
      admissionNo: "S-001",
      fullName: "Student One",
      gender: "Male",
      classId: "c1",
      scholarship: "None",
      sponsorId: null,
      guardianName: "Parent One",
      phone: "",
      address: "",
      createdAt: "2026-01-01",
    },
    {
      id: "s2",
      admissionNo: "S-002",
      fullName: "Student Two",
      gender: "Female",
      classId: "c1",
      scholarship: "None",
      sponsorId: null,
      guardianName: "Parent Two",
      phone: "",
      address: "",
      createdAt: "2026-01-01",
    },
    {
      id: "s3",
      admissionNo: "S-003",
      fullName: "Student Three",
      gender: "Male",
      classId: "c2",
      scholarship: "None",
      sponsorId: null,
      guardianName: "Parent Three",
      phone: "",
      address: "",
      createdAt: "2026-01-01",
    },
  ];
  const today = todayISO();
  s.assignments = [
    {
      id: "a1",
      classId: "c1",
      subjectId: "sub1",
      title: "Exercise 5",
      topic: "Fractions",
      dueDate: addDaysISO(today, 2),
      createdBy: "t1",
      createdAt: "2026-01-01",
    },
    {
      id: "a2",
      classId: "c1",
      subjectId: "sub1",
      title: "Old homework",
      topic: "Addition",
      dueDate: addDaysISO(today, -3),
      createdBy: "t1",
      createdAt: "2026-01-01",
    },
    {
      id: "a3",
      classId: "c2",
      subjectId: "sub2",
      title: "Reading",
      topic: "Chapter 3",
      dueDate: addDaysISO(today, 1),
      createdBy: "t2",
      createdAt: "2026-01-01",
    },
  ];
  s.assignmentSubmissions = [
    {
      id: "sub-a1-s1",
      assignmentId: "a1",
      studentId: "s1",
      submitted: true,
      markedAt: "2026-01-01",
      markedBy: "t1",
    },
    {
      id: "sub-a1-s2",
      assignmentId: "a1",
      studentId: "s2",
      submitted: false,
      markedAt: "2026-01-01",
      markedBy: "t1",
    },
  ];
  return s;
}

describe("defaultAssignmentDueDate", () => {
  it("is tomorrow", () => {
    expect(defaultAssignmentDueDate()).toBe(addDaysISO(todayISO(), 1));
  });
});

describe("assignmentsForClass", () => {
  it("returns only that class, newest due date first", () => {
    const s = buildState();
    expect(assignmentsForClass(s, "c1").map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(assignmentsForClass(s, "c2").map((a) => a.id)).toEqual(["a3"]);
    expect(assignmentsForClass(s, "missing")).toEqual([]);
  });
});

describe("assignmentsForTeacher", () => {
  it("returns assignments they created or for their classes", () => {
    const s = buildState();
    expect(assignmentsForTeacher(s, "t1").map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(assignmentsForTeacher(s, "t2").map((a) => a.id)).toEqual(["a3"]);
  });

  it("includes another teacher's assignment for a class they teach", () => {
    const s = buildState();
    s.assignments.push({
      id: "a4",
      classId: "c1",
      subjectId: "sub2",
      title: "Extra",
      topic: "",
      dueDate: addDaysISO(todayISO(), 5),
      createdBy: "t2",
      createdAt: "2026-01-01",
    });
    expect(assignmentsForTeacher(s, "t1").map((a) => a.id)).toContain("a4");
  });
});

describe("submissionStatus", () => {
  it("is pending with no row, submitted or not_submitted with a row", () => {
    const s = buildState();
    expect(submissionStatus(s, "a1", "s1")).toBe("submitted");
    expect(submissionStatus(s, "a1", "s2")).toBe("not_submitted");
    expect(submissionStatus(s, "a2", "s1")).toBe("pending");
    expect(submissionStatus(s, "missing", "s1")).toBe("pending");
  });
});

describe("submissionsForAssignment", () => {
  it("returns only that assignment's rows", () => {
    const s = buildState();
    expect(submissionsForAssignment(s, "a1").map((r) => r.id)).toEqual([
      "sub-a1-s1",
      "sub-a1-s2",
    ]);
    expect(submissionsForAssignment(s, "a2")).toEqual([]);
  });
});

describe("assignmentSummary", () => {
  it("counts submitted, not submitted and pending against the class size", () => {
    const s = buildState();
    expect(assignmentSummary(s, "a1")).toEqual({
      submitted: 1,
      notSubmitted: 1,
      pending: 0,
      total: 2,
    });
    // No rows yet: everyone pending.
    expect(assignmentSummary(s, "a2")).toEqual({
      submitted: 0,
      notSubmitted: 0,
      pending: 2,
      total: 2,
    });
  });

  it("returns zeros for an unknown assignment", () => {
    expect(assignmentSummary(buildState(), "missing")).toEqual({
      submitted: 0,
      notSubmitted: 0,
      pending: 0,
      total: 0,
    });
  });
});

describe("assignmentsDueForStudent", () => {
  it("lists the student's class assignments with subject and status", () => {
    const s = buildState();
    const list = assignmentsDueForStudent(s, "s1");
    expect(list.map((x) => x.assignment.id)).toEqual(["a1", "a2"]);
    expect(list[0]?.subjectName).toBe("Maths");
    expect(list[0]?.status).toBe("submitted");
    expect(list[1]?.status).toBe("pending");
  });

  it("puts not-yet-due assignments before overdue ones, newest first", () => {
    const s = buildState();
    // a1 due in 2 days, a2 overdue by 3 days: a1 first despite a2 being older.
    const list = assignmentsDueForStudent(s, "s2");
    expect(list[0]?.assignment.id).toBe("a1");
    expect(list[1]?.assignment.id).toBe("a2");
  });

  it("returns an empty list for an unknown student", () => {
    expect(assignmentsDueForStudent(buildState(), "missing")).toEqual([]);
  });
});
