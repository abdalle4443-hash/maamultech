import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseStudentsCSV, STUDENT_CSV_HEADERS } from "@/lib/bulk-import";
import { TRANSLATIONS } from "@/lib/i18n";
import {
  applyXifdiUpdate,
  clampXifdiJuz,
  groupStudentsByXifdiBracket,
  liiskaCas,
  LIISKA_CAS_THRESHOLD,
  MADRASA_MODULE_KEYS,
  MADRASA_ROUTES,
  moduleVisibleForOrg,
  parentChildMadrasaView,
  routeAllowedForOrg,
  studentXifdiJuz,
  XIFDI_BRACKETS,
  xifdiBracketForJuz,
  xifdiBracketLabel,
} from "@/lib/madrasa";
import { WRITABLE_KEYS } from "@/lib/permissions";
import { createEmptyState } from "@/lib/seed";
import type { Student, XifdiRecord } from "@/lib/types";

const student = (partial: Partial<Student>): Student => ({
  id: "st1",
  admissionNo: "S001",
  fullName: "Axmed Cali",
  gender: "Male",
  classId: "c1",
  scholarship: "None",
  sponsorId: null,
  guardianName: "Cali",
  phone: "+252 63 000 0001",
  address: "",
  createdAt: "2027-01-01T00:00:00Z",
  ...partial,
});

describe("Phase 35 xifdi juz brackets", () => {
  it("bracket boundaries 0, 5, 6, 10, 15, 20, 25, 30", () => {
    expect(xifdiBracketForJuz(0).key).toBe("bilow");
    expect(xifdiBracketForJuz(1).key).toBe("juz-5");
    expect(xifdiBracketForJuz(5).key).toBe("juz-5");
    expect(xifdiBracketForJuz(6).key).toBe("juz-10");
    expect(xifdiBracketForJuz(10).key).toBe("juz-10");
    expect(xifdiBracketForJuz(11).key).toBe("juz-15");
    expect(xifdiBracketForJuz(15).key).toBe("juz-15");
    expect(xifdiBracketForJuz(16).key).toBe("juz-20");
    expect(xifdiBracketForJuz(20).key).toBe("juz-20");
    expect(xifdiBracketForJuz(21).key).toBe("juz-25");
    expect(xifdiBracketForJuz(25).key).toBe("juz-25");
    expect(xifdiBracketForJuz(26).key).toBe("juz-30");
    expect(xifdiBracketForJuz(30).key).toBe("juz-30");
  });

  it("labels are Somali and Arabic, brackets cover 0–30 without gaps", () => {
    expect(xifdiBracketLabel(xifdiBracketForJuz(3), "so")).toBe("5-ta juz ee hoose (1–5)");
    expect(xifdiBracketLabel(xifdiBracketForJuz(3), "ar")).toContain("الأجزاء الخمسة الأولى");
    expect(xifdiBracketLabel(xifdiBracketForJuz(0), "so")).toContain("Bilow");
    let next = 0;
    for (const b of XIFDI_BRACKETS) {
      expect(b.min).toBe(next);
      next = b.max + 1;
    }
    expect(next).toBe(31);
  });

  it("clamps juz counts to whole numbers 0–30", () => {
    expect(clampXifdiJuz(-2)).toBe(0);
    expect(clampXifdiJuz(31)).toBe(30);
    expect(clampXifdiJuz(7.6)).toBe(8);
    expect(clampXifdiJuz(Number.NaN)).toBe(0);
    expect(clampXifdiJuz(undefined)).toBe(0);
  });

  it("grouping counts per bracket", () => {
    const students = [
      student({ id: "a", xifdiJuz: 0 }),
      student({ id: "b", xifdiJuz: 5 }),
      student({ id: "c", xifdiJuz: 6 }),
      student({ id: "d", xifdiJuz: 10 }),
      student({ id: "e", xifdiJuz: 15 }),
      student({ id: "f", xifdiJuz: 20 }),
      student({ id: "g", xifdiJuz: 25 }),
      student({ id: "h", xifdiJuz: 30 }),
      student({ id: "i" }), // no xifdi yet = bilow
    ];
    const groups = groupStudentsByXifdiBracket(students, []);
    expect(groups.map((g) => [g.bracket.key, g.students.length])).toEqual([
      ["bilow", 2],
      ["juz-5", 1],
      ["juz-10", 2],
      ["juz-15", 1],
      ["juz-20", 1],
      ["juz-25", 1],
      ["juz-30", 1],
    ]);
  });
});

describe("Phase 35 xifdi updates", () => {
  it("+1 juz update is dated, kept as history, latest wins over registration value", () => {
    const st = student({ xifdiJuz: 4, currentSurah: "Al-Mulk" });
    let records: XifdiRecord[] = [];
    expect(studentXifdiJuz(st, records)).toBe(4);
    records = applyXifdiUpdate(records, {
      id: "x1",
      student: st,
      juz: studentXifdiJuz(st, records) + 1,
      date: "2027-01-02",
      createdAt: "2027-01-02T08:00:00Z",
    });
    expect(studentXifdiJuz(st, records)).toBe(5);
    expect(xifdiBracketForJuz(studentXifdiJuz(st, records)).key).toBe("juz-5");
    records = applyXifdiUpdate(records, {
      id: "x2",
      student: st,
      juz: 6,
      date: "2027-01-09",
      createdAt: "2027-01-09T08:00:00Z",
    });
    expect(studentXifdiJuz(st, records)).toBe(6);
    expect(records).toHaveLength(2); // history kept
    expect(records[0]).toMatchObject({
      studentId: "st1",
      classId: "c1",
      juz: 5,
      date: "2027-01-02",
    });
  });

  it("edit clamps above 30 and below 0", () => {
    const st = student({});
    const over = applyXifdiUpdate([], {
      id: "x1",
      student: st,
      juz: 45,
      date: "2027-01-02",
      createdAt: "",
    });
    expect(studentXifdiJuz(st, over)).toBe(30);
    const under = applyXifdiUpdate(over, {
      id: "x2",
      student: st,
      juz: -3,
      date: "2027-01-03",
      createdAt: "",
    });
    expect(studentXifdiJuz(st, under)).toBe(0);
  });

  it("teacher may write xifdiRecords, parent/student may not", () => {
    expect(WRITABLE_KEYS.teacher).toContain("xifdiRecords");
    expect(WRITABLE_KEYS.parent).not.toContain("xifdiRecords");
    expect(WRITABLE_KEYS.cashier).not.toContain("xifdiRecords");
  });
});

describe("Phase 35 menu and route gating", () => {
  it("xifdi module sits after Qur'aanka/Subcis for a madrasa, hidden from a school", () => {
    const keys = MADRASA_MODULE_KEYS as readonly string[];
    expect(moduleVisibleForOrg("xifdi", "madrasa")).toBe(true);
    expect(moduleVisibleForOrg("xifdi", "school")).toBe(false);
    expect(keys.indexOf("xifdi")).toBeGreaterThan(keys.indexOf("quraanka"));
    expect(keys.indexOf("xifdi")).toBeGreaterThan(keys.indexOf("subcis"));
    expect(keys.indexOf("xifdi")).toBeLessThan(keys.indexOf("exams"));
  });

  it("/xifdi route allowed for madrasa only; teacher route list includes it", () => {
    expect(MADRASA_ROUTES as readonly string[]).toContain("/xifdi");
    expect(routeAllowedForOrg("/xifdi", "madrasa")).toBe(true);
    expect(routeAllowedForOrg("/xifdi", "school")).toBe(false);
    expect(routeAllowedForOrg("/quraanka", "school")).toBe(false);
    expect(routeAllowedForOrg("/dashboard", "school")).toBe(true);
    const layout = readFileSync("src/routes/_school.tsx", "utf8");
    expect(layout).toContain('"/xifdi"');
    const dashboard = readFileSync("src/routes/_school/dashboard.tsx", "utf8");
    expect(dashboard).toContain('"xifdi"');
    const modules = readFileSync("src/lib/modules.ts", "utf8");
    expect(modules).toContain('somali: "Xifdiga Qur\'aanka"');
    expect(modules).toContain('arabic: "حفظ القرآن"');
  });

  it("server projections scope xifdiRecords for teacher and parent", () => {
    const server = readFileSync("src/lib/backend.server.ts", "utf8");
    expect(server).toContain(
      "xifdiRecords: (state.xifdiRecords ?? []).filter((r) => studentIds.has(r.studentId))",
    );
    expect(server).toContain(
      "xifdiRecords: (state.xifdiRecords ?? []).filter((r) => ids.has(r.studentId))",
    );
    expect(server).toContain('merged["xifdiRecords"]');
  });
});

describe("Phase 35 parent view", () => {
  it("shows the child's juz, bracket, progress and current surah only", () => {
    const state = createEmptyState();
    state.students = [
      student({ id: "st1", xifdiJuz: 12, currentSurah: "Yusuf" }),
      student({ id: "st2", xifdiJuz: 30 }),
    ];
    state.xifdiRecords = [
      {
        id: "x1",
        studentId: "st1",
        classId: "c1",
        juz: 15,
        date: "2027-01-02",
        createdAt: "2027-01-02T08:00:00Z",
      },
      {
        id: "x2",
        studentId: "st2",
        classId: "c1",
        juz: 30,
        date: "2027-01-02",
        createdAt: "",
      },
    ];
    const view = parentChildMadrasaView(state, "st1");
    expect(view.xifdi).toEqual({
      juz: 15,
      bracketKey: "juz-15",
      bracketSomali: "15-ka juz (11–15)",
      bracketArabic: "15 جزءاً (11–15)",
      pct: 50,
      currentSurah: "12. يوسف (Yuusuf)", // Phase 36: legacy free text shown canonically
      updatedAt: "2027-01-02",
    });
    const app = readFileSync("src/routes/_school/application.tsx", "utf8");
    expect(app).toContain("view.xifdi");
  });
});

describe("Phase 35 registration and CSV import", () => {
  it("madrasa registration form has Juz-ka xifdiga 0–30", () => {
    const registration = readFileSync("src/routes/_school/registration.tsx", "utf8");
    expect(registration).toContain('t("Juz memorised (xifdi)")');
    expect(registration).toContain("xifdiJuz");
    expect(TRANSLATIONS["Juz memorised (xifdi)"]).toEqual({
      so: "Juz-ka xifdiga",
      ar: "أجزاء الحفظ",
    });
  });

  it("CSV accepts optional juz / xifdiJuz columns", () => {
    const state = createEmptyState();
    state.classes = [{ id: "c1", name: "Fasalka 1" }];
    const base = "fullName,gender,class,guardianName,phone";
    const withJuz = parseStudentsCSV(
      `${base},juz\nAxmed Cali,Male,Fasalka 1,Cali,+252630000001,7\n`,
      state,
    );
    expect(withJuz[0]?.errors).toEqual([]);
    expect(withJuz[0]?.data?.xifdiJuz).toBe(7);
    const withXifdiJuz = parseStudentsCSV(
      `${base},xifdiJuz\nFaadumo Cali,Female,Fasalka 1,Cali,+252630000002,30\n`,
      state,
    );
    expect(withXifdiJuz[0]?.data?.xifdiJuz).toBe(30);
    const zero = parseStudentsCSV(
      `${base},juz\nYuusuf Cali,Male,Fasalka 1,Cali,+252630000003,0\n`,
      state,
    );
    expect(zero[0]?.data?.xifdiJuz).toBe(0);
  });

  it("CSV rejects juz outside 0–30 and non-numbers", () => {
    const state = createEmptyState();
    state.classes = [{ id: "c1", name: "Fasalka 1" }];
    const base = "fullName,gender,class,guardianName,phone,juz";
    for (const bad of ["31", "-1", "2.5", "toddoba"]) {
      const rows = parseStudentsCSV(
        `${base}\nAxmed Cali,Male,Fasalka 1,Cali,+252630000001,${bad}\n`,
        state,
      );
      expect(rows[0]?.data).toBeNull();
      expect(rows[0]?.errors.join(" ")).toContain("0 to 30");
    }
  });

  it("school CSV without the column imports exactly as before, headers unchanged", () => {
    expect(STUDENT_CSV_HEADERS).toEqual([
      "fullName",
      "gender",
      "class",
      "scholarship",
      "sponsor",
      "guardianName",
      "phone",
      "address",
      "boarding",
      "employeeSponsored",
    ]);
    const state = createEmptyState();
    state.classes = [{ id: "c1", name: "Grade 1" }];
    const rows = parseStudentsCSV(
      "fullName,gender,class,scholarship,sponsor,guardianName,phone,address,boarding,employeeSponsored\n" +
        "Ahmed Hassan Ali,Male,Grade 1,None,,Hassan Ali,+252 61 000 0001,,no,no\n",
      state,
    );
    expect(rows[0]?.errors).toEqual([]);
    expect(rows[0]?.data).not.toHaveProperty("xifdiJuz");
  });

  it("xifdi page strings all have Somali and Arabic translations", () => {
    const page = readFileSync("src/routes/_school/xifdi.tsx", "utf8");
    const keys = [...page.matchAll(/t\("([^"]+)"/g)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(10);
    for (const key of new Set(keys)) {
      expect(TRANSLATIONS[key], `missing translation: ${key}`).toBeDefined();
      expect(TRANSLATIONS[key]?.so).toBeTruthy();
      expect(TRANSLATIONS[key]?.ar).toBeTruthy();
    }
  });
});

describe("Phase 35 Liiska Cas (red list)", () => {
  // Madrasa week: Sabti 2027-01-02 – Khamiis 2027-01-07 (Jimce 01-08).
  const mark = (studentId: string, date: string, knew = false) => ({
    id: `${studentId}-${date}-${knew}`,
    studentId,
    classId: "c1",
    date,
    knew,
    note: "",
    createdAt: "",
  });
  const attendance = (
    date: string,
    entries: Record<string, "Present" | "Absent" | "Late" | "Excused">,
  ) => ({
    id: `att-${date}`,
    classId: "c1",
    date,
    entries,
    savedAt: "",
  });
  const baseState = () => {
    const state = createEmptyState();
    state.students = [
      student({ id: "st1", fullName: "Axmed Cali" }),
      student({ id: "st2", fullName: "Faadumo Cali" }),
      student({ id: "st3", fullName: "Yuusuf Cali" }),
    ];
    return state;
  };

  it("threshold is exactly 2: one missed lesson is safe, two is red", () => {
    expect(LIISKA_CAS_THRESHOLD).toBe(2);
    const state = baseState();
    state.quranLessonMarks = [
      mark("st1", "2027-01-02"), // 1 day only
      mark("st2", "2027-01-02"),
      mark("st2", "2027-01-04"), // 2 days
      mark("st3", "2027-01-02"),
      mark("st3", "2027-01-03"),
      mark("st3", "2027-01-07"), // 3 days
      mark("st1", "2027-01-03", true), // knew it — never counts
    ];
    const red = liiskaCas(state, "2027-01-05");
    expect(red.week.map((d) => d.date)).toEqual([
      "2027-01-02",
      "2027-01-03",
      "2027-01-04",
      "2027-01-05",
      "2027-01-06",
      "2027-01-07",
    ]);
    expect(red.lesson.map((e) => [e.student.id, e.count])).toEqual([
      ["st3", 3],
      ["st2", 2],
    ]);
    expect(red.lesson[1]?.dates).toEqual(["2027-01-02", "2027-01-04"]);
    expect(red.absent).toEqual([]);
  });

  it("absent 2+ days is red; Excused and Late do not count", () => {
    const state = baseState();
    state.attendance = [
      attendance("2027-01-02", { st1: "Absent", st2: "Absent", st3: "Excused" }),
      attendance("2027-01-03", { st1: "Absent", st2: "Present", st3: "Absent" }),
      attendance("2027-01-04", { st3: "Late" }),
    ];
    const red = liiskaCas(state, "2027-01-02");
    expect(red.absent.map((e) => [e.student.id, e.count, e.dates])).toEqual([
      ["st1", 2, ["2027-01-02", "2027-01-03"]],
    ]);
    expect(red.lesson).toEqual([]);
  });

  it("week boundaries: Friday and neighbouring weeks never count", () => {
    const state = baseState();
    state.quranLessonMarks = [
      mark("st1", "2026-12-31"), // previous week Khamiis
      mark("st1", "2027-01-01"), // Jimce (Friday) — no madrasa
      mark("st1", "2027-01-02"), // this week Sabti: only 1 in-week day
      mark("st2", "2027-01-07"), // this week Khamiis
      mark("st2", "2027-01-08"), // Jimce
      mark("st2", "2027-01-09"), // next week Sabti
      mark("st3", "2027-01-02"),
      mark("st3", "2027-01-07"), // Sabti + Khamiis, both in week
    ];
    state.attendance = [
      attendance("2027-01-01", { st1: "Absent" }),
      attendance("2027-01-02", { st1: "Absent" }),
      attendance("2027-01-09", { st1: "Absent" }),
    ];
    const red = liiskaCas(state, "2027-01-04");
    expect(red.lesson.map((e) => e.student.id)).toEqual(["st3"]);
    expect(red.absent).toEqual([]);
    // Same data viewed from the previous week: st1 has 1 lesson day there.
    expect(liiskaCas(state, "2026-12-30").lesson).toEqual([]);
    // Any day of the week (incl. Friday) resolves to the same Sabti week.
    expect(liiskaCas(state, "2027-01-08").week[0]?.date).toBe("2027-01-02");
    expect(liiskaCas(state, "2027-01-07").week[0]?.date).toBe("2027-01-02");
  });

  it("same day marked twice counts once; inactive students are left out", () => {
    const state = baseState();
    state.students.push(student({ id: "st4", fullName: "Inactive", isActive: false }));
    state.quranLessonMarks = [
      mark("st1", "2027-01-02"),
      { ...mark("st1", "2027-01-02"), id: "dup" },
      mark("st4", "2027-01-02"),
      mark("st4", "2027-01-03"),
    ];
    expect(liiskaCas(state, "2027-01-02").lesson).toEqual([]);
  });

  it("section shows on Qur'aanka page and madrasa dashboard, Somali + Arabic", () => {
    const quraanka = readFileSync("src/routes/_school/quraanka.tsx", "utf8");
    expect(quraanka).toContain("LiiskaCasSection");
    const dashboard = readFileSync("src/routes/_school/dashboard.tsx", "utf8");
    expect(dashboard).toContain('orgType === "madrasa" && showAttendance && <LiiskaCasSection />');
    const section = readFileSync("src/components/school/LiiskaCas.tsx", "utf8");
    const keys = [...section.matchAll(/t\(\s*"([^"]+)"/g)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(8);
    for (const key of new Set(keys)) {
      expect(TRANSLATIONS[key], `missing translation: ${key}`).toBeDefined();
      expect(TRANSLATIONS[key]?.so).toBeTruthy();
      expect(TRANSLATIONS[key]?.ar).toBeTruthy();
    }
    expect(TRANSLATIONS["Liiska Cas"]).toEqual({ so: "Liiska Cas", ar: "القائمة الحمراء" });
    expect(TRANSLATIONS["Casharka garan waayay (2+ maalmood)"]?.so).toContain("garan waayay");
    expect(TRANSLATIONS["Maqnaa (2+ maalmood)"]?.ar).toContain("غائب");
  });
});
