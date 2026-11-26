import { describe, expect, it } from "vitest";

import { examMessage, examSetResults } from "@/lib/bulk-messages";
import { createEmptyState } from "@/lib/seed";
import type { AppState } from "@/lib/types";

/**
 * Phase 8 (feature 3) — examSetResults: one row per student who sat at
 * least one subject of an exam set, with an all-subjects summary + Total.
 *
 * Fixture: Class 1 "Midterm", 3 subjects, max 100 each.
 * - Amina (S-001) sat all three: 90/80/70.
 * - Bilal (S-002) sat Mathematics + English only: 40/40 (no Arabic mark).
 * - Cali (S-003) sat nothing.
 * - Egal (S-005, Class 2) sat Class 2's Midterm only.
 * Students are listed out of admission order on purpose.
 */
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
    { id: "s2", admissionNo: "S-002", fullName: "Bilal", gender: "Male", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G2", phone: "2", address: "", createdAt: "" },
    { id: "s5", admissionNo: "S-005", fullName: "Egal", gender: "Male", classId: "c2", scholarship: "None", sponsorId: null, guardianName: "G5", phone: "5", address: "", createdAt: "" },
    { id: "s1", admissionNo: "S-001", fullName: "Amina", gender: "Female", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G1", phone: "1", address: "", createdAt: "" },
    { id: "s3", admissionNo: "S-003", fullName: "Cali", gender: "Male", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G3", phone: "3", address: "", createdAt: "" },
  ];
  s.exams = [
    { id: "e1", name: "Midterm", classId: "c1", subjectId: "math", maxMarks: 100, date: "2026-11-10", marks: { s1: 90, s2: 40 } },
    { id: "e2", name: "Midterm", classId: "c1", subjectId: "eng", maxMarks: 100, date: "2026-11-11", marks: { s1: 80, s2: 40 } },
    { id: "e3", name: "Midterm", classId: "c1", subjectId: "ara", maxMarks: 100, date: "2026-11-12", marks: { s1: 70 } },
    { id: "e4", name: "Midterm", classId: "c2", subjectId: "math", maxMarks: 100, date: "2026-11-10", marks: { s5: 95 } },
  ];
  return s;
}

describe("examSetResults", () => {
  it("summarises all subjects in the set, in set order, with a Total", () => {
    const rows = examSetResults(stateWithMarks(), "c1", "Midterm");
    const amina = rows.find((r) => r.student.id === "s1")!;
    // Set order is examsInSet order: alphabetical by subject name.
    expect(amina.marksSummary).toBe(
      "Arabic: 70/100, English: 80/100, Mathematics: 90/100, Total: 240/300",
    );
  });

  it("excludes students with no marks at all, and students of other classes", () => {
    const rows = examSetResults(stateWithMarks(), "c1", "Midterm");
    expect(rows.map((r) => r.student.id)).toEqual(["s1", "s2"]);
    // Cali sat nothing in the set; Egal's mark belongs to Class 2's set.
    expect(rows.some((r) => r.student.id === "s3")).toBe(false);
    expect(rows.some((r) => r.student.id === "s5")).toBe(false);
  });

  it("orders rows by admission number, not by array or mark order", () => {
    const rows = examSetResults(stateWithMarks(), "c1", "Midterm");
    expect(rows.map((r) => r.student.admissionNo)).toEqual(["S-001", "S-002"]);
  });

  it("skips a subject with no mark for a student instead of showing 0", () => {
    const rows = examSetResults(stateWithMarks(), "c1", "Midterm");
    const bilal = rows.find((r) => r.student.id === "s2")!;
    expect(bilal.marksSummary).toBe("English: 40/100, Mathematics: 40/100, Total: 80/300");
    expect(bilal.marksSummary).not.toContain("Arabic");
    expect(bilal.marksSummary).not.toContain(": 0/");
  });

  it("returns [] for an unknown exam set or class", () => {
    const s = stateWithMarks();
    expect(examSetResults(s, "c1", "Final")).toEqual([]);
    expect(examSetResults(s, "no-such-class", "Midterm")).toEqual([]);
    expect(examSetResults(s, "c2", "Final")).toEqual([]);
  });

  it("works unchanged with the existing examMessage template", () => {
    const s = stateWithMarks();
    const rows = examSetResults(s, "c1", "Midterm");
    const body = examMessage(s, rows[0]!, "Midterm", "2026-11-12");
    expect(body).toContain("Midterm");
    expect(body).toContain(rows[0]!.marksSummary);
    expect(body).toContain("Total: 240/300");
    expect(body).not.toContain("{marks}");
  });
});
