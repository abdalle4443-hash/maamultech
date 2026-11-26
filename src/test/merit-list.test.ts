import { describe, expect, it } from "vitest";

import { createEmptyState } from "@/lib/seed";
import {
  buildReportCards,
  classMeanScore,
  filterMeritCards,
  sortMeritCards,
} from "@/lib/report-card";
import type { AppState } from "@/lib/types";

function stateWithMarks(): AppState {
  const s = createEmptyState();
  s.classes = [{ id: "c1", name: "Class 1" }];
  s.subjects = [
    { id: "math", name: "Mathematics" },
    { id: "eng", name: "English" },
    { id: "ara", name: "Arabic" },
  ];
  s.students = [
    { id: "s1", admissionNo: "S-001", fullName: "Amina", gender: "Female", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G1", phone: "1", address: "", createdAt: "" },
    { id: "s2", admissionNo: "S-002", fullName: "Bilal", gender: "Male", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G2", phone: "2", address: "", createdAt: "" },
    // Cali sat nothing; admission number sorts before Dara, so the
    // did-not-sit-last rule is actually exercised by the sort.
    { id: "s3", admissionNo: "S-003", fullName: "Cali", gender: "Male", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G3", phone: "3", address: "", createdAt: "" },
    { id: "s4", admissionNo: "S-004", fullName: "Dara", gender: "Female", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G4", phone: "4", address: "", createdAt: "" },
  ];
  // Midterm: 3 subjects, max 100 each.
  // Amina 90/80/70 (avg 80, total 240), Bilal 80/80/80 (avg 80, total 240),
  // Dara 60/60/60 (avg 60, total 180), Cali sat nothing.
  s.exams = [
    { id: "e1", name: "Midterm", classId: "c1", subjectId: "math", maxMarks: 100, date: "2026-11-10", marks: { s1: 90, s2: 80, s4: 60 } },
    { id: "e2", name: "Midterm", classId: "c1", subjectId: "eng", maxMarks: 100, date: "2026-11-11", marks: { s1: 80, s2: 80, s4: 60 } },
    { id: "e3", name: "Midterm", classId: "c1", subjectId: "ara", maxMarks: 100, date: "2026-11-12", marks: { s1: 70, s2: 80, s4: 60 } },
  ];
  s.attendance = [];
  return s;
}

describe("merit list", () => {
  it("ranks best first, ties share a position and the next rank skips", () => {
    const cards = buildReportCards(stateWithMarks(), "c1", "Midterm");
    const ranked = sortMeritCards(cards);
    expect(ranked.map((c) => c.student.id)).toEqual(["s1", "s2", "s4", "s3"]);
    expect(ranked.map((c) => c.position)).toEqual([1, 1, 3, 0]);
  });

  it("puts students who did not sit last even when their admission number is earlier", () => {
    const cards = buildReportCards(stateWithMarks(), "c1", "Midterm");
    // Admission order is Amina, Bilal, Cali, Dara — Cali (did not sit) is 3rd.
    expect(cards.map((c) => c.student.id)).toEqual(["s1", "s2", "s3", "s4"]);
    const ranked = sortMeritCards(cards);
    expect(ranked[ranked.length - 1]!.student.id).toBe("s3");
    expect(ranked[ranked.length - 1]!.didNotSit).toBe(true);
  });

  it("computes the class mean over students who sat", () => {
    const cards = buildReportCards(stateWithMarks(), "c1", "Midterm");
    // Sat totals 240 + 240 + 180 = 660 / 3 = 220; max 300;
    // mean % (80 + 80 + 60) / 3 = 73.33. Cali's 0 total is excluded.
    expect(classMeanScore(cards)).toEqual({ meanTotal: 220, maxTotal: 300, meanPct: 73.33 });
  });

  it("rounds the mean total to a whole mark", () => {
    const s = stateWithMarks();
    // Totals 240 + 241 + 180 = 661 / 3 = 220.33… -> 220.
    s.exams[0]!.marks = { s1: 91, s2: 80, s4: 60 };
    expect(classMeanScore(buildReportCards(s, "c1", "Midterm")).meanTotal).toBe(220);
  });

  it("returns a zero mean with no max when nobody sat", () => {
    const s = stateWithMarks();
    for (const e of s.exams) e.marks = {};
    const cards = buildReportCards(s, "c1", "Midterm");
    expect(cards.every((c) => c.didNotSit)).toBe(true);
    expect(classMeanScore(cards)).toEqual({ meanTotal: 0, maxTotal: 300, meanPct: null });
    expect(classMeanScore([])).toEqual({ meanTotal: 0, maxTotal: 0, meanPct: null });
  });

  it("filters by name, case-insensitively", () => {
    const cards = sortMeritCards(buildReportCards(stateWithMarks(), "c1", "Midterm"));
    expect(filterMeritCards(cards, "amina").map((c) => c.student.id)).toEqual(["s1"]);
    expect(filterMeritCards(cards, "AMINA").map((c) => c.student.id)).toEqual(["s1"]);
    expect(filterMeritCards(cards, "  bil  ").map((c) => c.student.id)).toEqual(["s2"]);
  });

  it("filters by admission number, case-insensitively", () => {
    const cards = sortMeritCards(buildReportCards(stateWithMarks(), "c1", "Midterm"));
    expect(filterMeritCards(cards, "s-002").map((c) => c.student.id)).toEqual(["s2"]);
    expect(filterMeritCards(cards, "S-004").map((c) => c.student.id)).toEqual(["s4"]);
    expect(filterMeritCards(cards, "003").map((c) => c.student.id)).toEqual(["s3"]);
  });

  it("returns everything on an empty query and nothing on no match, keeping ranked order", () => {
    const cards = sortMeritCards(buildReportCards(stateWithMarks(), "c1", "Midterm"));
    expect(filterMeritCards(cards, "")).toEqual(cards);
    expect(filterMeritCards(cards, "   ")).toEqual(cards);
    expect(filterMeritCards(cards, "zzz")).toEqual([]);
    expect(filterMeritCards(cards, "a").map((c) => c.student.id)).toEqual([
      "s1",
      "s2",
      "s4",
      "s3",
    ]);
  });
});
