import { describe, expect, it } from "vitest";

import { createEmptyState } from "@/lib/seed";
import { DAYS, generateTimetable, LESSON_PERIODS } from "@/lib/timetable";
import type { AppState } from "@/lib/types";

const scope = { academicYear: "2026/2027", term: "Term 1" };

function stateWith(): AppState {
  const s = createEmptyState();
  s.classes = [
    { id: "c1", name: "Grade 1" },
    { id: "c2", name: "Grade 2" },
  ];
  s.subjects = [
    { id: "math", name: "Maths" },
    { id: "eng", name: "English" },
    { id: "sci", name: "Science" },
  ];
  s.employees = [
    {
      id: "t1",
      fullName: "Teacher One",
      role: "Teacher",
      phone: "",
      salary: 0,
      startDate: "",
      subjects: ["math"],
      classIds: ["c1"],
    },
    {
      id: "t2",
      fullName: "Teacher Two",
      role: "Teacher",
      phone: "",
      salary: 0,
      startDate: "",
      subjects: ["math", "eng"],
      classIds: ["c1", "c2"],
    },
    {
      id: "t3",
      fullName: "Teacher Three",
      role: "Teacher",
      phone: "",
      salary: 0,
      startDate: "",
      subjects: ["sci"],
      classIds: ["c2"],
    },
    // Not a teacher: must never be assigned.
    { id: "cash1", fullName: "Cashier", role: "Cashier", phone: "", salary: 0, startDate: "" },
  ];
  return s;
}

let counter = 0;
const newId = () => `gen${++counter}`;

describe("generateTimetable", () => {
  it("fills every day x period slot for every class in the scope", () => {
    const entries = generateTimetable(stateWith(), scope, newId);
    expect(entries).toHaveLength(2 * DAYS.length * LESSON_PERIODS.length);
    for (const e of entries) {
      expect(e.academicYear).toBe(scope.academicYear);
      expect(e.term).toBe(scope.term);
      expect(DAYS).toContain(e.day);
      expect(LESSON_PERIODS).toContain(e.period);
    }
  });

  it("never double-books a class (one lesson per slot)", () => {
    const entries = generateTimetable(stateWith(), scope, newId);
    const keys = entries.map((e) => `${e.classId}|${e.day}|${e.period}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("never double-books a teacher in one slot", () => {
    const entries = generateTimetable(stateWith(), scope, newId);
    const booked = entries.filter((e) => e.teacherId);
    const keys = booked.map((e) => `${e.teacherId}|${e.day}|${e.period}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("gives every class every subject at least once", () => {
    const entries = generateTimetable(stateWith(), scope, newId);
    for (const cls of ["c1", "c2"]) {
      const got = new Set(entries.filter((e) => e.classId === cls).map((e) => e.subjectId));
      expect([...got].sort()).toEqual(["eng", "math", "sci"]);
    }
  });

  it("only assigns teachers who teach the subject and are assigned to the class", () => {
    const entries = generateTimetable(stateWith(), scope, newId);
    const s = stateWith();
    for (const e of entries) {
      if (!e.teacherId) continue;
      const teacher = s.employees.find((t) => t.id === e.teacherId)!;
      expect(teacher.subjects).toContain(e.subjectId);
      expect(teacher.classIds).toContain(e.classId);
    }
    // No cashier is ever assigned.
    expect(entries.some((e) => e.teacherId === "cash1")).toBe(false);
  });

  it("leaves teacherId empty when no teacher for the subject is assigned to the class", () => {
    const s = stateWith();
    // Science has no teacher assigned to Grade 1.
    const entries = generateTimetable(s, scope, newId);
    const sciC1 = entries.filter((e) => e.classId === "c1" && e.subjectId === "sci");
    expect(sciC1.length).toBeGreaterThan(0);
    expect(sciC1.every((e) => e.teacherId === "")).toBe(true);
    // But Grade 2 science does have a teacher.
    const sciC2 = entries.filter((e) => e.classId === "c2" && e.subjectId === "sci");
    expect(sciC2.every((e) => e.teacherId === "t3")).toBe(true);
  });

  it("returns no entries when there are no classes or no subjects", () => {
    const noClasses = stateWith();
    noClasses.classes = [];
    expect(generateTimetable(noClasses, scope, newId)).toEqual([]);
    const noSubjects = stateWith();
    noSubjects.subjects = [];
    expect(generateTimetable(noSubjects, scope, newId)).toEqual([]);
  });
});
