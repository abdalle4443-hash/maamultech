import { describe, expect, it } from "vitest";
import { createSampleState } from "@/lib/seed";

describe("MaamulTech demo workspace", () => {
  it("creates 300 fictional students and matching sample invoices", () => {
    const sample = createSampleState();
    expect(sample.students).toHaveLength(300);
    expect(sample.classes).toHaveLength(12);
    expect(sample.invoices).toHaveLength(300);
    expect(sample.attendance[0]?.entries).toBeDefined();
    expect(sample.exams.length).toBeGreaterThan(0);
    expect(sample.bankAccounts.length).toBeGreaterThan(0);
  });

  it("keeps every demo student assigned to an existing class", () => {
    const sample = createSampleState();
    const classIds = new Set(sample.classes.map((classRoom) => classRoom.id));
    expect(sample.students.every((student) => classIds.has(student.classId))).toBe(true);
  });
});
