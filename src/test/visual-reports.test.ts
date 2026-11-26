import { describe, expect, it } from "vitest";

import { createEmptyState } from "@/lib/seed";
import type { AppState, Invoice, Payment } from "@/lib/types";
import {
  attendanceTrend,
  buildInsights,
  enrollmentByGender,
  examClassAveragesForNewestSet,
  monthlyFinance,
  perClassAttendance,
} from "@/lib/visual-reports";

function invoice(id: string, studentId: string, date: string, total: number): Invoice {
  return {
    id,
    number: `INV-${id}`,
    studentId,
    address: "",
    reference: "",
    location: "",
    date,
    requiredDate: date,
    lines: [
      {
        id: `l-${id}`,
        serviceId: null,
        description: "Tuition",
        unit: "month",
        quantity: 1,
        unitPrice: total,
        taxPct: 0,
      },
    ],
    discount: 0,
    batchId: null,
    createdAt: "",
  };
}

function payment(id: string, invoiceId: string, date: string, amount: number): Payment {
  return {
    id,
    number: `PAY-${id}`,
    invoiceId,
    amount,
    method: "Cash",
    date,
    reference: "",
    note: "",
    createdAt: "",
  };
}

function stateWithData(): AppState {
  const s = createEmptyState();
  s.classes = [
    { id: "c1", name: "Class 1" },
    { id: "c2", name: "Class 2" },
  ];
  s.subjects = [
    { id: "math", name: "Mathematics" },
    { id: "eng", name: "English" },
  ];
  s.students = [
    { id: "s1", admissionNo: "S-001", fullName: "Amina", gender: "Female", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G1", phone: "1", address: "", createdAt: "" },
    { id: "s2", admissionNo: "S-002", fullName: "Bilal", gender: "Male", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G2", phone: "2", address: "", createdAt: "" },
    { id: "s3", admissionNo: "S-003", fullName: "Cali", gender: "Male", classId: "c2", scholarship: "None", sponsorId: null, guardianName: "G3", phone: "3", address: "", createdAt: "" },
    { id: "s4", admissionNo: "S-004", fullName: "Deeqa", gender: "Female", classId: "c2", scholarship: "None", sponsorId: null, guardianName: "G4", phone: "4", address: "", createdAt: "" },
  ];
  // One invoice before the 3-month window: it must still count towards
  // the outstanding balance at each month end.
  s.invoices = [
    invoice("inv0", "s1", "2026-08-01", 500),
    invoice("inv1", "s1", "2026-09-05", 100),
    invoice("inv2", "s1", "2026-10-05", 200),
    invoice("inv3", "s2", "2026-10-20", 100),
    invoice("inv4", "s3", "2026-11-02", 300),
  ];
  s.payments = [
    payment("p1", "inv1", "2026-09-10", 100),
    payment("p2", "inv2", "2026-10-10", 100),
    payment("p3", "inv2", "2026-11-15", 50),
  ];
  s.attendance = [
    { id: "a1", classId: "c1", date: "2026-10-01", entries: { s1: "Present", s2: "Late" }, savedAt: "2026-10-01" },
    { id: "a2", classId: "c1", date: "2026-10-02", entries: { s1: "Absent", s2: "Excused" }, savedAt: "2026-10-02" },
    { id: "a3", classId: "c2", date: "2026-10-01", entries: { s3: "Present", s4: "Present" }, savedAt: "2026-10-01" },
    { id: "a4", classId: "c1", date: "2026-11-03", entries: { s1: "Present", s2: "Present" }, savedAt: "2026-11-03" },
  ];
  s.exams = [
    { id: "e1", name: "Midterm", classId: "c1", subjectId: "math", maxMarks: 100, date: "2026-11-10", marks: { s1: 90, s2: 40 } },
    { id: "e2", name: "Midterm", classId: "c1", subjectId: "eng", maxMarks: 100, date: "2026-11-11", marks: { s1: 80, s2: 40 } },
    { id: "e3", name: "Midterm", classId: "c2", subjectId: "math", maxMarks: 100, date: "2026-11-10", marks: { s3: 95, s4: 70 } },
    { id: "e4", name: "Final", classId: "c1", subjectId: "math", maxMarks: 100, date: "2026-11-20", marks: { s1: 100 } },
  ];
  return s;
}

describe("monthlyFinance", () => {
  it("collects and invoices per month with cumulative outstanding", () => {
    const rows = monthlyFinance(stateWithData(), 3);
    expect(rows.map((r) => r.month)).toEqual(["2026-09", "2026-10", "2026-11"]);
    // Sep: invoiced 100, collected 100, but the Aug invoice (500) is still owed.
    expect(rows[0]).toEqual({ month: "2026-09", collected: 100, invoiced: 100, outstanding: 500 });
    expect(rows[1]).toEqual({ month: "2026-10", collected: 100, invoiced: 300, outstanding: 700 });
    expect(rows[2]).toEqual({ month: "2026-11", collected: 50, invoiced: 300, outstanding: 950 });
  });

  it("defaults to 12 months ending at the latest data month", () => {
    const rows = monthlyFinance(stateWithData());
    expect(rows).toHaveLength(12);
    expect(rows[11]!.month).toBe("2026-11");
    expect(rows[0]!.month).toBe("2025-12");
    expect(rows[0]).toEqual({ month: "2025-12", collected: 0, invoiced: 0, outstanding: 0 });
  });

  it("is all zeros on an empty school", () => {
    const rows = monthlyFinance(createEmptyState(), 3);
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.collected === 0 && r.invoiced === 0 && r.outstanding === 0)).toBe(true);
  });
});

describe("attendanceTrend and perClassAttendance", () => {
  it("counts Late as half and excludes Excused", () => {
    const trend = attendanceTrend(stateWithData(), 2);
    expect(trend.map((r) => r.month)).toEqual(["2026-10", "2026-11"]);
    // Oct: Present 1 + Late 0.5 + Absent 0 + Present 1 + Present 1 = 3.5 over 5 counted.
    // (Excused is excluded; counting it as 0 over 6 would give 58.33.)
    expect(trend[0]!.ratePct).toBe(70);
    expect(trend[1]!.ratePct).toBe(100);
  });

  it("is null for months with no countable records", () => {
    const s = stateWithData();
    s.attendance = [
      { id: "a1", classId: "c1", date: "2026-10-01", entries: { s1: "Excused" }, savedAt: "2026-10-01" },
    ];
    expect(attendanceTrend(s, 1)).toEqual([{ month: "2026-10", ratePct: null }]);
    expect(perClassAttendance(s)).toEqual([
      { className: "Class 1", ratePct: null, markedDays: 1 },
      { className: "Class 2", ratePct: null, markedDays: 0 },
    ]);
  });

  it("rates each class across all of its records", () => {
    expect(perClassAttendance(stateWithData())).toEqual([
      { className: "Class 1", ratePct: 70, markedDays: 3 },
      { className: "Class 2", ratePct: 100, markedDays: 1 },
    ]);
  });
});

describe("enrollmentByGender", () => {
  it("counts students and percentages", () => {
    expect(enrollmentByGender(stateWithData())).toEqual({
      male: 2,
      female: 2,
      total: 4,
      malePct: 50,
      femalePct: 50,
    });
  });

  it("is zeroed on an empty school", () => {
    expect(enrollmentByGender(createEmptyState())).toEqual({
      male: 0,
      female: 0,
      total: 0,
      malePct: 0,
      femalePct: 0,
    });
  });
});

describe("examClassAveragesForNewestSet", () => {
  it("picks the set with the newest exam date across all classes", () => {
    const newest = examClassAveragesForNewestSet(stateWithData());
    expect(newest.examName).toBe("Final");
    expect(newest.averages).toEqual([
      { className: "Class 1", avgPct: 100, satCount: 1, totalStudents: 2 },
    ]);
  });

  it("falls back to the older set when the newest is removed", () => {
    const s = stateWithData();
    s.exams = s.exams.filter((e) => e.name !== "Final");
    const newest = examClassAveragesForNewestSet(s);
    expect(newest.examName).toBe("Midterm");
    expect(newest.averages.map((a) => [a.className, a.avgPct])).toEqual([
      ["Class 1", 62.5],
      ["Class 2", 82.5],
    ]);
  });

  it("returns null and no averages when there are no exams", () => {
    expect(examClassAveragesForNewestSet(createEmptyState())).toEqual({
      examName: null,
      averages: [],
    });
  });
});

describe("buildInsights", () => {
  it("only states what the data shows", () => {
    expect(buildInsights(stateWithData())).toEqual([
      "Collection in 2026-11 was 50% lower than 2026-10.",
      "Class 1 has the lowest attendance at 70%.",
      "Male students are 50% of enrolment and female students are 50%.",
      "Class 1 has the highest class average at 100% in Final.",
    ]);
  });

  it("names the best and worst class average when several classes sat the newest set", () => {
    const s = stateWithData();
    s.exams = s.exams.filter((e) => e.name !== "Final");
    const insights = buildInsights(s);
    expect(insights).toContain("Class 2 has the highest class average at 82.5% in Midterm.");
    expect(insights).toContain("Class 1 has the lowest class average at 62.5% in Midterm.");
  });

  it("has no collection insight when payments cover fewer than two months", () => {
    const s = stateWithData();
    s.payments = [payment("p1", "inv1", "2026-09-10", 100)];
    const insights = buildInsights(s);
    expect(insights.some((i) => i.startsWith("Collection in"))).toBe(false);
  });

  it("has no collection insight when collections never drop", () => {
    const s = stateWithData();
    s.payments = [
      payment("p1", "inv1", "2026-09-10", 50),
      payment("p2", "inv2", "2026-10-10", 100),
      payment("p3", "inv2", "2026-11-15", 100),
    ];
    expect(buildInsights(s).some((i) => i.startsWith("Collection in"))).toBe(false);
  });

  it("returns no insights for an empty school", () => {
    expect(buildInsights(createEmptyState())).toEqual([]);
  });

  it("skips the finance insight when includeFinance is false (Phase 11: teachers)", () => {
    const insights = buildInsights(stateWithData(), { includeFinance: false });
    expect(insights.some((i) => i.startsWith("Collection in"))).toBe(false);
    // Attendance, enrolment and exam insights still appear.
    expect(insights).toContain("Class 1 has the lowest attendance at 70%.");
    expect(insights).toContain("Male students are 50% of enrolment and female students are 50%.");
    expect(insights).toContain("Class 1 has the highest class average at 100% in Final.");
  });

  it("keeps the finance insight when includeFinance is true", () => {
    const insights = buildInsights(stateWithData(), { includeFinance: true });
    expect(insights).toContain("Collection in 2026-11 was 50% lower than 2026-10.");
  });
});
