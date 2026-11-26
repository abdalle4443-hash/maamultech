import { describe, expect, it } from "vitest";

import {
  buildRows,
  marksCSVTemplate,
  marksToSave,
  matchStudent,
  nameSimilarity,
  parseMarks,
  parseMarksCSV,
  rematch,
  summarize,
  validateRows,
  type ExtractedRow,
} from "@/lib/results-import";
import type { Student } from "@/lib/types";

const student = (id: string, admissionNo: string, fullName: string): Student => ({
  id,
  admissionNo,
  fullName,
  gender: "Female",
  classId: "c1",
  scholarship: "None",
  sponsorId: null,
  guardianName: "g",
  phone: "",
  address: "a",
  createdAt: "x",
});

const students = [
  student("s1", "S-001", "Maryan Abdirashid Aamal"),
  student("s2", "S-002", "Hodan Ali Warsame"),
  student("s3", "S-003", "Hodan Ali Warsame Jama"),
  student("s4", "S-004", "Cabdi Nuur"),
];
let n = 0;
const key = () => `k${++n}`;
const ctx = { students, maxMarks: 100, subjectName: "Mathematics", existing: {} };
const row = (r: Partial<ExtractedRow>): ExtractedRow => ({
  name: "",
  studentId: "",
  subject: "",
  marks: "",
  ...r,
});

describe("parseMarks", () => {
  it("reads plain numbers, decimal commas and fractions", () => {
    expect(parseMarks("85").value).toBe(85);
    expect(parseMarks(" 72,5 ").value).toBe(72.5);
    expect(parseMarks("90/100").value).toBe(90);
  });
  it("reports text and blanks instead of guessing", () => {
    expect(parseMarks("AB").error).toMatch(/not a number/);
    expect(parseMarks("").error).toMatch(/missing/);
    expect(parseMarks("8l").value).toBeNull();
  });
});

describe("matching students", () => {
  it("matches by student ID first, ignoring case and punctuation", () => {
    expect(matchStudent(row({ studentId: "s 001", name: "wrong name" }), students)).toEqual({
      studentId: "s1",
      how: "id",
    });
  });
  it("matches a bare number to the admission number", () => {
    expect(matchStudent(row({ studentId: "2" }), students).studentId).toBe("s2");
  });
  it("matches an exact name, ignoring case and order of spaces", () => {
    expect(matchStudent(row({ name: "  CABDI   nuur " }), students)).toEqual({
      studentId: "s4",
      how: "name",
    });
  });
  it("matches a similar name but marks it as such", () => {
    const m = matchStudent(row({ name: "Maryam Abdirashid Aamal" }), students);
    expect(m).toEqual({ studentId: "s1", how: "similar" });
  });
  it("matches a name with a part left out", () => {
    expect(matchStudent(row({ name: "Maryan Aamal" }), students).studentId).toBe("s1");
  });
  it("does not guess when the name is ambiguous or unknown", () => {
    expect(matchStudent(row({ name: "Hodan Ali" }), students).studentId).toBeNull();
    expect(matchStudent(row({ name: "Someone Else" }), students).studentId).toBeNull();
  });
  it("similarity is 1 for equal names and low for different ones", () => {
    expect(nameSimilarity("A B", "a b")).toBe(1);
    expect(nameSimilarity("Maryan Aamal", "Cabdi Nuur")).toBeLessThan(0.5);
  });
});

describe("validation", () => {
  it("flags negative, too-high, missing and non-numeric marks", () => {
    const rows = buildRows(
      [
        row({ studentId: "S-001", marks: "-3" }),
        row({ studentId: "S-002", marks: "101" }),
        row({ studentId: "S-004", marks: "" }),
        row({ name: "Cabdi Nuur", marks: "AB" }),
      ],
      students,
      key,
    );
    // the last row duplicates S-004 on purpose; checked separately below
    const issues = validateRows(rows, ctx);
    expect(issues.get(rows[0]!.key)?.map((i) => i.message)).toContain("Marks cannot be negative.");
    expect(issues.get(rows[1]!.key)?.map((i) => i.message)).toContain("Marks cannot exceed 100.");
    expect(issues.get(rows[2]!.key)?.some((i) => /missing/.test(i.message))).toBe(true);
    expect(issues.get(rows[3]!.key)?.some((i) => /not a number/.test(i.message))).toBe(true);
  });

  it("accepts the maximum and zero", () => {
    const rows = buildRows(
      [row({ studentId: "S-001", marks: "100" }), row({ studentId: "S-002", marks: "0" })],
      students,
      key,
    );
    const issues = validateRows(rows, ctx);
    expect(summarize(rows, issues)).toMatchObject({ errors: 0, ready: 2 });
  });

  it("highlights unmatched students", () => {
    const rows = buildRows([row({ name: "Nobody Known", marks: "50" })], students, key);
    const issues = validateRows(rows, ctx);
    expect(issues.get(rows[0]!.key)?.[0]?.message).toMatch(/Unmatched/);
    expect(summarize(rows, issues).unmatched).toBe(1);
  });

  it("detects duplicates in both rows until one is removed", () => {
    const rows = buildRows(
      [
        row({ studentId: "S-001", marks: "70" }),
        row({ name: "Maryan Abdirashid Aamal", marks: "72" }),
      ],
      students,
      key,
    );
    const issues = validateRows(rows, ctx);
    for (const r of rows)
      expect(issues.get(r.key)?.some((i) => /Duplicate/.test(i.message))).toBe(true);
    const left = [rows[0]!];
    expect(summarize(left, validateRows(left, ctx)).errors).toBe(0);
  });

  it("warns about a different subject and about replacing a saved mark", () => {
    const rows = buildRows(
      [row({ studentId: "S-001", marks: "70", subject: "English" })],
      students,
      key,
    );
    const messages = validateRows(rows, { ...ctx, existing: { s1: 55 } })
      .get(rows[0]!.key)
      ?.map((i) => i.message);
    expect(messages?.some((m) => /English/.test(m))).toBe(true);
    expect(messages?.some((m) => /Replaces the saved mark 55/.test(m))).toBe(true);
  });
});

describe("fixing rows and saving", () => {
  it("re-matches after the name is edited, but not after a manual choice", () => {
    const [r] = buildRows([row({ name: "Nobody Known", marks: "50" })], students, key);
    const fixed = rematch({ ...r!, name: "Cabdi Nuur" }, students);
    expect(fixed.matchedId).toBe("s4");
    const manual = rematch(
      { ...r!, matchedId: "s2", how: "manual", manual: true, name: "Cabdi Nuur" },
      students,
    );
    expect(manual.matchedId).toBe("s2");
  });

  it("refuses to produce marks while a row still has an error", () => {
    const rows = buildRows([row({ studentId: "S-001", marks: "500" })], students, key);
    expect(() => marksToSave(rows, validateRows(rows, ctx))).toThrow(/Fix or remove/);
  });

  it("returns marks keyed by student for valid rows", () => {
    const rows = buildRows(
      [row({ studentId: "S-001", marks: "88" }), row({ studentId: "S-002", marks: "64,5" })],
      students,
      key,
    );
    expect(marksToSave(rows, validateRows(rows, ctx))).toEqual({ s1: 88, s2: 64.5 });
  });
});

describe("CSV marks import (no OCR)", () => {
  it("reads admission numbers and names, case-insensitive headers, quoted commas", () => {
    const text = [
      "AdmissionNo, Full Name, Marks",
      "S-001,Maryan Abdirashid Aamal,88",
      'S-002,"Hodan, Ali Warsame","64,5"',
      "S-004,Cabdi Nuur,72.5",
    ].join("\n");
    const { rows, errors, skippedEmpty } = parseMarksCSV(text, "Mathematics");
    expect(errors).toEqual([]);
    expect(skippedEmpty).toBe(0);
    expect(rows.map((r) => r.marks)).toEqual(["88", "64,5", "72.5"]);
    const built = buildRows(rows, students, key);
    expect(built.map((r) => r.matchedId)).toEqual(["s1", "s2", "s4"]);
    expect(marksToSave(built, validateRows(built, ctx))).toEqual({ s1: 88, s2: 64.5, s4: 72.5 });
  });

  it("matches by name alone when no ID column is given", () => {
    const { rows } = parseMarksCSV("name,marks\nCabdi Nuur,90\n", "Mathematics");
    const [built] = buildRows(rows, students, key);
    expect(built?.matchedId).toBe("s4");
    expect(built?.how).toBe("name");
  });

  it("skips rows with empty marks and reports rows with no student at all", () => {
    const text = [
      "admissionNo,name,marks",
      "S-001,Maryan Abdirashid Aamal,",
      "S-002,Hodan Ali Warsame,70",
      ",,55",
      "S-004,Cabdi Nuur,",
    ].join("\n");
    const { rows, errors, skippedEmpty } = parseMarksCSV(text, "Mathematics");
    expect(rows).toHaveLength(1);
    expect(rows[0]?.studentId).toBe("S-002");
    expect(skippedEmpty).toBe(2);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/Row 4: no student name or ID/);
  });

  it("rejects files without a marks column, and empty files", () => {
    expect(parseMarksCSV("admissionNo,name\nS-001,Maryan\n", "Mathematics").errors[0]).toMatch(
      /needs a 'marks' column/,
    );
    expect(parseMarksCSV("", "Mathematics").errors[0]).toMatch(/empty/);
    expect(parseMarksCSV("admissionNo,name,marks\n", "Mathematics").rows).toEqual([]);
  });

  it("refuses more than 500 rows", () => {
    const lines = ["admissionNo,name,marks"];
    for (let i = 0; i < 501; i++) lines.push(`S-${i},Student ${i},50`);
    expect(parseMarksCSV(lines.join("\n"), "Mathematics").errors[0]).toMatch(/Too many rows/);
  });

  it("builds a template listing every student with an empty marks cell", () => {
    const text = marksCSVTemplate(students);
    const lines = text.trim().split("\n");
    expect(lines[0]).toBe("admissionNo,name,marks");
    expect(lines).toHaveLength(students.length + 1);
    expect(lines[1]).toBe("S-001,Maryan Abdirashid Aamal,");
    expect(lines[3]).toBe("S-003,Hodan Ali Warsame Jama,");
  });
});
