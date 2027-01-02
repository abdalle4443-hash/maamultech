import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  applySalaryAdvanceDeduction,
  drawStudentAdvance,
  madrasaWeek,
  moduleVisibleForOrg,
  monthAttendanceSummary,
  normalizeOrgType,
  parentChildMadrasaView,
  paymentMethodsForOrg,
  QURAN_NOT_KNOWN_MESSAGE,
  routeAllowedForOrg,
  salaryAdvanceBalance,
  salaryAdvanceDeductionForMonth,
  shiftWeek,
  studentAdvanceBalance,
  weekStartSaturday,
} from "@/lib/madrasa";
import { WRITABLE_KEYS } from "@/lib/permissions";
import { createEmptyState } from "@/lib/seed";
import type { ExtraPayment } from "@/lib/types";

const advance = (partial: Partial<ExtraPayment>): ExtraPayment => ({
  id: "a1",
  number: "XP-1",
  kind: "Employee Advance",
  employeeId: "emp1",
  studentId: null,
  name: "Teacher",
  amount: 200,
  method: "Cash",
  date: "2027-01-15",
  note: "",
  createdAt: "2027-01-15T00:00:00Z",
  months: 2,
  deductedMonths: [],
  ...partial,
});

describe("Phase 33 madrasa org type", () => {
  it("defaults to school, only exact madrasa counts", () => {
    expect(normalizeOrgType(undefined)).toBe("school");
    expect(normalizeOrgType("madrasa")).toBe("madrasa");
    expect(normalizeOrgType("other")).toBe("school");
  });

  it("gates modules both ways", () => {
    expect(moduleVisibleForOrg("quraanka", "madrasa")).toBe(true);
    expect(moduleVisibleForOrg("subcis", "madrasa")).toBe(true);
    expect(moduleVisibleForOrg("timetable", "madrasa")).toBe(false);
    expect(moduleVisibleForOrg("buses", "madrasa")).toBe(false);
    expect(moduleVisibleForOrg("mobile-money", "madrasa")).toBe(true);
    expect(moduleVisibleForOrg("messages", "madrasa")).toBe(true);
    expect(moduleVisibleForOrg("quraanka", "school")).toBe(false);
    expect(moduleVisibleForOrg("timetable", "school")).toBe(true);
  });

  it("gates routes both ways", () => {
    expect(routeAllowedForOrg("/quraanka", "madrasa")).toBe(true);
    expect(routeAllowedForOrg("/timetable", "madrasa")).toBe(false);
    expect(routeAllowedForOrg("/invoices/abc", "madrasa")).toBe(true);
    expect(routeAllowedForOrg("/quraanka", "school")).toBe(false);
    expect(routeAllowedForOrg("/timetable", "school")).toBe(true);
  });

  it("madrasa payment methods drop Bank (no EVC Plus/Bank/SOS)", () => {
    expect(paymentMethodsForOrg("madrasa")).toEqual(["Cash", "E-Dahab", "Zaad", "Others"]);
    expect(paymentMethodsForOrg("school")).toContain("Bank");
  });

  it("teacher can write madrasa marks, cashier cannot, parent writes nothing", () => {
    expect(WRITABLE_KEYS.teacher).toContain("quranLessonMarks");
    expect(WRITABLE_KEYS.teacher).toContain("subcisMarks");
    expect(WRITABLE_KEYS.cashier).not.toContain("quranLessonMarks");
    expect(WRITABLE_KEYS.parent).toEqual([]);
  });
});

describe("Phase 33 weekly attendance Sabti–Khamiis", () => {
  it("week starts Saturday and runs Sat–Thu", () => {
    // 2027-01-01 is a Friday; its madrasa week starts Sat 2026-12-26.
    expect(weekStartSaturday("2027-01-01")).toBe("2026-12-26");
    const week = madrasaWeek("2027-01-02"); // Saturday
    expect(week.map((d) => d.somali)).toEqual([
      "Sabti",
      "Axad",
      "Isniin",
      "Talaado",
      "Arbaco",
      "Khamiis",
    ]);
    expect(week[0]!.date).toBe("2027-01-02");
    expect(week[5]!.date).toBe("2027-01-07");
    expect(shiftWeek("2027-01-02", 1)).toBe("2027-01-09");
    expect(shiftWeek("2027-01-02", -1)).toBe("2026-12-26");
  });

  it("monthly counts and %", () => {
    const attendance = [
      {
        id: "1",
        classId: "c1",
        date: "2027-01-02",
        entries: { st1: "Present" as const },
        savedAt: "",
      },
      {
        id: "2",
        classId: "c1",
        date: "2027-01-03",
        entries: { st1: "Absent" as const },
        savedAt: "",
      },
      {
        id: "3",
        classId: "c1",
        date: "2027-01-04",
        entries: { st1: "Excused" as const },
        savedAt: "",
      },
      {
        id: "4",
        classId: "c1",
        date: "2027-02-01",
        entries: { st1: "Present" as const },
        savedAt: "",
      },
    ];
    expect(monthAttendanceSummary(attendance, "st1", "2027-01")).toEqual({
      present: 1,
      absent: 1,
      excused: 1,
      pct: 50,
    });
  });
});

describe("Phase 33 advances (hormarin)", () => {
  it("salary advance over 2 months deducts half each following month", () => {
    const list = [advance({})];
    expect(salaryAdvanceDeductionForMonth(list, "emp1", "2027-01")).toEqual({
      total: 0,
      advanceIds: [],
    });
    const feb = salaryAdvanceDeductionForMonth(list, "emp1", "2027-02");
    expect(feb.total).toBe(100);
    const afterFeb = applySalaryAdvanceDeduction(list, feb.advanceIds, "2027-02");
    expect(salaryAdvanceBalance(afterFeb, "emp1")).toBe(100);
    // Same month never deducts twice.
    expect(salaryAdvanceDeductionForMonth(afterFeb, "emp1", "2027-02").total).toBe(0);
    const mar = salaryAdvanceDeductionForMonth(afterFeb, "emp1", "2027-03");
    expect(mar.total).toBe(100);
    const done = applySalaryAdvanceDeduction(afterFeb, mar.advanceIds, "2027-03");
    expect(salaryAdvanceBalance(done, "emp1")).toBe(0);
    expect(salaryAdvanceDeductionForMonth(done, "emp1", "2027-04").total).toBe(0);
  });

  it("student advance balance and draw oldest first", () => {
    const list = [
      advance({
        id: "s1",
        kind: "Customer Advance",
        employeeId: null,
        studentId: "st1",
        amount: 30,
        appliedAmount: 10,
      }),
      advance({
        id: "s2",
        kind: "Customer Advance",
        employeeId: null,
        studentId: "st1",
        amount: 20,
      }),
      advance({
        id: "s3",
        kind: "Customer Advance",
        employeeId: null,
        studentId: "st2",
        amount: 99,
      }),
    ];
    expect(studentAdvanceBalance(list, "st1")).toBe(40);
    const { extraPayments, drawn } = drawStudentAdvance(list, "st1", 25);
    expect(drawn).toBe(25);
    expect(studentAdvanceBalance(extraPayments, "st1")).toBe(15);
    expect(studentAdvanceBalance(extraPayments, "st2")).toBe(99);
  });
});

describe("Phase 33 parent view isolation", () => {
  it("parent sees only own child quran/subcis/advance", () => {
    const state = createEmptyState();
    state.quranLessonMarks = [
      {
        id: "q1",
        studentId: "st1",
        classId: "c1",
        date: "2027-01-02",
        knew: false,
        note: "",
        createdAt: "",
      },
      {
        id: "q2",
        studentId: "st2",
        classId: "c1",
        date: "2027-01-02",
        knew: true,
        note: "",
        createdAt: "",
      },
    ];
    state.subcis = [
      {
        id: "sub1",
        classId: "c1",
        date: "2027-01-02",
        portion: "Al-Mulk 1-10",
        createdBy: "t",
        createdAt: "",
      },
    ];
    state.subcisMarks = [
      { id: "m1", subcisId: "sub1", studentId: "st1", knew: true },
      { id: "m2", subcisId: "sub1", studentId: "st2", knew: false },
    ];
    const view = parentChildMadrasaView(state, "st1");
    expect(view.latestQuran?.knew).toBe(false);
    expect(view.latestSubcis).toEqual({ date: "2027-01-02", portion: "Al-Mulk 1-10", knew: true });
  });

  it("Phase 37: quran not-known parent message is Arabic (madrasa is Arabic only)", () => {
    expect(QURAN_NOT_KNOWN_MESSAGE).toContain("ولي الأمر، لم يعرف طفلك درس القرآن اليوم");
    expect(QURAN_NOT_KNOWN_MESSAGE).not.toMatch(/[A-Za-z]/);
  });
});

describe("Phase 33 forms", () => {
  it("madrasa student form: current surah, no address; teacher form no email", () => {
    const registration = readFileSync("src/routes/_school/registration.tsx", "utf8");
    expect(registration).toContain("Current surah");
    expect(registration).toContain("isMadrasa");
    const teachers = readFileSync("src/routes/_school/teachers.tsx", "utf8");
    expect(teachers).toContain("addMadrasaTeacher");
    // The madrasa add-teacher form block contains no email field.
    const block = teachers.slice(
      teachers.indexOf("addMadrasaTeacher"),
      teachers.indexOf("TeachersTab") + 4000,
    );
    expect(block).not.toContain('type="email"');
  });
});
