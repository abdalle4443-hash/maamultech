import { describe, expect, it } from "vitest";

import {
  applyPromotion,
  nextAcademicYear,
  parseCSV,
  parseStudentsCSV,
  studentsCSVTemplate,
} from "@/lib/bulk-import";
import { createSampleState } from "@/lib/seed";

const CSV_5_ROWS = `fullName,gender,class,scholarship,sponsor,guardianName,phone,address,boarding,employeeSponsored
Ahmed Hassan Ali,Male,Grade 1,None,,Hassan Ali,+252 61 000 0001,,no,no
Fadumo Abdi Warsame,Female,Grade 1,Half,Sample Charity Foundation,Abdi Warsame,+252 61 000 0002,,no,no
Mohamed Yusuf Omar,Male,Grade 2,None,,Yusuf Omar,+252 61 000 0003,,no,no
Hodan Ismail Farah,Female,Grade 2,Full,,Ismail Farah,+252 61 000 0004,,yes,no
Bad Row,,Grade 1,None,,No Guardian,,,
`;

describe("bulk import", () => {
  it("parses quoted fields, embedded commas and escaped quotes", () => {
    const rows = parseCSV('a,b,c\n"Ali, Ahmed","says ""hi""",3\n');
    expect(rows).toEqual([
      ["a", "b", "c"],
      ["Ali, Ahmed", 'says "hi"', "3"],
    ]);
    expect(parseCSV("")).toEqual([]);
    expect(parseCSV("a,b\n1,2\n\n3,4\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
  });

  it("acceptance: 5 rows, 1 bad → 4 valid with the error shown", () => {
    const s = createSampleState();
    const parsed = parseStudentsCSV(CSV_5_ROWS, s);
    expect(parsed).toHaveLength(5);
    const valid = parsed.filter((r) => r.data);
    const invalid = parsed.filter((r) => !r.data);
    expect(valid).toHaveLength(4);
    expect(invalid).toHaveLength(1);
    expect(invalid[0]!.line).toBe(6);
    expect(invalid[0]!.errors.join(" ")).toMatch(/Gender|Phone/);
    // The valid rows resolved their class and sponsor.
    expect(valid[1]!.data!.sponsorId).toBe("sp1");
    expect(valid[1]!.data!.scholarship).toBe("Half");
    expect(valid[3]!.data!.boarding).toBe(true);
  });

  it("rejects unknown classes and sponsors, and duplicates", () => {
    const s = createSampleState();
    const parsed = parseStudentsCSV(
      `fullName,gender,class,scholarship,sponsor,guardianName,phone,address,boarding,employeeSponsored
New Student,Male,Grade 99,None,,Guardian,+252 61 000 0099,,no,no
New Student,Male,Grade 1,None,,Guardian,+252 61 000 0099,,no,no
New Student,Male,Grade 1,None,,Guardian,+252 61 000 0099,,no,no
Old Student,Male,Grade 1,None,No Such Sponsor,Guardian,+252 61 000 0098,,no,no`,
      s,
    );
    expect(parsed[0]!.errors.join(" ")).toContain('Class "Grade 99" does not exist.');
    expect(parsed[1]!.errors).toEqual([]);
    expect(parsed[2]!.errors.join(" ")).toContain("Duplicate of another row");
    expect(parsed[3]!.errors.join(" ")).toContain('Sponsor "No Such Sponsor" does not exist.');
  });

  it("template has the header and example rows that parse cleanly", () => {
    const s = createSampleState();
    const text = studentsCSVTemplate(s);
    expect(text.split("\n")[0]).toBe(
      "fullName,gender,class,scholarship,sponsor,guardianName,phone,address,boarding,employeeSponsored",
    );
    const parsed = parseStudentsCSV(text, s);
    expect(parsed).toHaveLength(2);
    expect(parsed.every((r) => r.data)).toBe(true);
  });
});

describe("promotion", () => {
  it("nextAcademicYear advances a year range", () => {
    expect(nextAcademicYear("2026–2027")).toBe("2027–2028");
    expect(nextAcademicYear("2026-2027")).toBe("2027–2028");
    expect(nextAcademicYear("")).toBe("");
    expect(nextAcademicYear("2026")).toBe("2026");
  });

  it("acceptance: a class is promoted except the student marked repeat", () => {
    const s = createSampleState();
    const cls = s.classes[0]!;
    const target = s.classes[1]!;
    const inClass = s.students.filter((st) => st.classId === cls.id);
    expect(inClass.length).toBeGreaterThan(2);
    const repeat = inClass[0]!;
    const result = applyPromotion(s, {
      classId: cls.id,
      targetClassId: target.id,
      repeatIds: new Set([repeat.id]),
      newAcademicYear: "2027–2028",
      date: "2026-11-12",
    });
    expect(result.moved).toBe(inClass.length - 1);
    expect(result.repeated).toBe(1);
    expect(result.academicYear).toBe("2027–2028");
    const moved = result.students.filter(
      (st) => st.classId === target.id && inClass.some((x) => x.id === st.id),
    );
    expect(moved).toHaveLength(inClass.length - 1);
    // The repeat student stayed, with no new history.
    const stayed = result.students.find((st) => st.id === repeat.id)!;
    expect(stayed.classId).toBe(cls.id);
    expect(stayed.history ?? []).toHaveLength(0);
    // A moved student has a history entry recording the promotion.
    const one = moved[0]!;
    expect(one.history).toHaveLength(1);
    expect(one.history![0]!.text).toContain(`Promoted from ${cls.name} to ${target.name}`);
    expect(one.history![0]!.text).toContain("2027–2028");
    // Students in other classes are untouched.
    const other = result.students.find((st) => st.classId === s.classes[2]!.id)!;
    expect(other.history ?? []).toHaveLength(0);
  });
});
