import { describe, expect, it } from "vitest";

import { createEmptyState } from "@/lib/seed";
import {
  buildReportCards,
  classAverages,
  examResultsSummary,
  meritList,
  schoolTop10,
} from "@/lib/report-card";
import type { AppState } from "@/lib/types";

function stateWithMarks(): AppState {
  const s = createEmptyState();
  s.classes = [
    { id: "c1", name: "Class 1" },
    { id: "c2", name: "Class 2" },
  ];
  s.subjects = [
    { id: "math", name: "Mathematics" },
    { id: "eng", name: "English" },
    { id: "ara", name: "Arabic" },
  ];
  s.students = [
    { id: "s1", admissionNo: "S-001", fullName: "Amina", gender: "Female", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G1", phone: "1", address: "", createdAt: "" },
    { id: "s2", admissionNo: "S-002", fullName: "Bilal", gender: "Male", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G2", phone: "2", address: "", createdAt: "" },
    { id: "s3", admissionNo: "S-003", fullName: "Cali", gender: "Male", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G3", phone: "3", address: "", createdAt: "" },
    { id: "s4", admissionNo: "S-004", fullName: "Deeqa", gender: "Female", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G4", phone: "4", address: "", createdAt: "", isActive: false },
    { id: "s5", admissionNo: "S-005", fullName: "Egal", gender: "Male", classId: "c2", scholarship: "None", sponsorId: null, guardianName: "G5", phone: "5", address: "", createdAt: "" },
  ];
  // Midterm: 3 subjects, max 100 each. Amina 90/80/70, Bilal 40/40/40, Cali sat nothing.
  s.exams = [
    { id: "e1", name: "Midterm", classId: "c1", subjectId: "math", maxMarks: 100, date: "2026-11-10", marks: { s1: 90, s2: 40 } },
    { id: "e2", name: "Midterm", classId: "c1", subjectId: "eng", maxMarks: 100, date: "2026-11-11", marks: { s1: 80, s2: 40 } },
    { id: "e3", name: "Midterm", classId: "c1", subjectId: "ara", maxMarks: 100, date: "2026-11-12", marks: { s1: 70, s2: 40 } },
    { id: "e4", name: "Midterm", classId: "c2", subjectId: "math", maxMarks: 100, date: "2026-11-10", marks: { s5: 95 } },
  ];
  s.attendance = [
    { id: "a1", classId: "c1", date: "2026-11-09", entries: { s1: "Present", s2: "Absent", s3: "Present" }, savedAt: "2026-11-09" },
    { id: "a2", classId: "c1", date: "2026-11-10", entries: { s1: "Present", s2: "Present", s3: "Late" }, savedAt: "2026-11-10" },
  ];
  return s;
}

describe("report cards", () => {
  it("totals, averages and grades across the class subjects (not a fixed 7)", () => {
    const cards = buildReportCards(stateWithMarks(), "c1", "Midterm");
    // Inactive student Deeqa is excluded.
    expect(cards.map((c) => c.student.id)).toEqual(["s1", "s2", "s3"]);
    const amina = cards[0]!;
    expect(amina.total).toBe(240);
    expect(amina.maxTotal).toBe(300);
    expect(amina.avgPct).toBe(80);
    expect(amina.overallGrade).toBe("B");
    expect(amina.subjects).toHaveLength(3);
    expect(amina.subjects.map((s) => s.subjectName)).toEqual(["Arabic", "English", "Mathematics"]);
    expect(amina.subjects.find((s) => s.subjectName === "Mathematics")?.grade).toBe("A");
    expect(amina.position).toBe(1);
    expect(amina.attendancePct).toBe(100);
    const bilal = cards[1]!;
    expect(bilal.avgPct).toBe(40);
    expect(bilal.overallGrade).toBe("F");
    expect(bilal.failed).toBe(true);
    expect(bilal.position).toBe(2);
    const cali = cards[2]!;
    expect(cali.didNotSit).toBe(true);
    expect(cali.avgPct).toBeNull();
    expect(cali.position).toBe(0);
    expect(cali.attendancePct).toBe(75); // Present + Late(0.5) over 2 days
  });

  it("shares a position on ties", () => {
    const s = stateWithMarks();
    s.exams[0]!.marks = { s1: 80, s2: 80 };
    s.exams[1]!.marks = { s1: 80, s2: 80 };
    s.exams[2]!.marks = { s1: 80, s2: 80 };
    const cards = buildReportCards(s, "c1", "Midterm");
    expect(cards[0]!.position).toBe(1);
    expect(cards[1]!.position).toBe(1);
  });

  it("summarises sat / passed / failed / not-sat for the dashboard", () => {
    const sum = examResultsSummary(stateWithMarks(), "c1", "Midterm");
    expect(sum.totalStudents).toBe(3);
    expect(sum.satCount).toBe(2);
    expect(sum.passedCount).toBe(1);
    expect(sum.failedCount).toBe(1);
    expect(sum.notSatCount).toBe(1);
    expect(sum.classAvgPct).toBe(60);
    expect(sum.notSat.map((c) => c.student.id)).toEqual(["s3"]);
    expect(sum.failed.map((c) => c.student.id)).toEqual(["s2"]);
  });

  it("merit list is ranked best-first and school top 10 spans classes", () => {
    const s = stateWithMarks();
    expect(meritList(s, "c1", "Midterm").map((c) => c.student.id)).toEqual(["s1", "s2"]);
    const top = schoolTop10(s, "Midterm");
    expect(top.map((c) => c.student.id)).toEqual(["s5", "s1", "s2"]);
    const avgs = classAverages(s, "Midterm");
    expect(avgs.map((a) => [a.className, a.avgPct])).toEqual([
      ["Class 1", 60],
      ["Class 2", 95],
    ]);
  });
});
