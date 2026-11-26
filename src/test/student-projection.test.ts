import { describe, expect, it } from "vitest";

import { projectStudentWorkspace } from "@/lib/role-projections";
import { createSampleState } from "@/lib/seed";

describe("student workspace projection", () => {
  it("returns only the linked student's profile, learning and fee records", () => {
    const state = createSampleState();
    const target = state.students[0];
    const other = state.students[1];
    if (!target || !other) throw new Error("Sample data must include at least two students.");
    const projected = projectStudentWorkspace(state, [target.id]);

    expect(projected.students.map((student) => student.id)).toEqual([target.id]);
    expect(projected.students[0]).toMatchObject({
      guardianName: "",
      phone: "",
      address: "",
      sponsorId: null,
    });
    expect(
      projected.attendance.every((record) =>
        Object.keys(record.entries).every((id) => id === target.id),
      ),
    ).toBe(true);
    expect(
      projected.exams.every((exam) => Object.keys(exam.marks).every((id) => id === target.id)),
    ).toBe(true);
    expect(projected.invoices.every((invoice) => invoice.studentId === target.id)).toBe(true);
    const invoiceIds = new Set(projected.invoices.map((invoice) => invoice.id));
    expect(projected.payments.every((payment) => invoiceIds.has(payment.invoiceId))).toBe(true);
    expect(projected.students.some((student) => student.id === other.id)).toBe(false);
    expect(projected.employees).toEqual([]);
    expect(projected.bankAccounts).toEqual([]);
  });

  it("returns no student records when the account has no explicit link", () => {
    const projected = projectStudentWorkspace(createSampleState(), []);
    expect(projected.students).toEqual([]);
    expect(projected.invoices).toEqual([]);
    expect(projected.payments).toEqual([]);
  });
});
