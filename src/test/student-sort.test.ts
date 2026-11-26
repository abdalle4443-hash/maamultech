import { describe, expect, it } from "vitest";

import { admissionNoValue, sortStudentsByAdmissionNo } from "@/lib/school";
import { PAYMENT_METHODS } from "@/lib/types";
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

describe("admission-number ordering", () => {
  it("reads the numeric part of an admission number", () => {
    expect(admissionNoValue("S-063")).toBe(63);
    expect(admissionNoValue("S-001")).toBe(1);
    expect(admissionNoValue("ABC")).toBeNull();
    expect(admissionNoValue(undefined)).toBeNull();
  });

  it("orders numerically, not alphabetically (S-002 before S-010)", () => {
    const sorted = sortStudentsByAdmissionNo([
      student("a", "S-010", "Zebra"),
      student("b", "S-002", "Apple"),
      student("c", "S-001", "Mango"),
    ]);
    expect(sorted.map((s) => s.admissionNo)).toEqual(["S-001", "S-002", "S-010"]);
  });

  it("puts students without a number last, ordered by name", () => {
    const sorted = sortStudentsByAdmissionNo([
      student("a", "", "Zebra"),
      student("b", "S-001", "Mango"),
      student("c", "", "Apple"),
    ]);
    expect(sorted.map((s) => s.fullName)).toEqual(["Mango", "Apple", "Zebra"]);
  });

  it("does not mutate the input array", () => {
    const input = [student("a", "S-002", "B"), student("b", "S-001", "A")];
    sortStudentsByAdmissionNo(input);
    expect(input[0]!.admissionNo).toBe("S-002");
  });
});

describe("payment methods", () => {
  it("offers E-Dahab instead of EVC Plus", () => {
    expect(PAYMENT_METHODS).toEqual(["Cash", "E-Dahab", "Zaad", "Bank", "Others"]);
    expect(PAYMENT_METHODS).not.toContain("EVC Plus");
  });
});
