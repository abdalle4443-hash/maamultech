import { describe, expect, it } from "vitest";

import { assertWritable, canReadWorkspace, changedKeys } from "@/lib/permissions";
import { createEmptyState, createSampleState } from "@/lib/seed";
import { validateState } from "@/lib/state-validation";

describe("role permissions (enforced on the server)", () => {
  it("lets a cashier change payments but not students or school settings", () => {
    const prev = createEmptyState();
    const withPayment = {
      ...prev,
      payments: [
        {
          id: "p",
          number: "PAY-0001",
          invoiceId: "i",
          amount: 1,
          method: "Cash" as const,
          date: "2026-11-01",
          reference: "",
          note: "",
          createdAt: "x",
        },
      ],
      counters: { PAY: 1 },
    };
    expect(assertWritable("cashier", prev, withPayment)).toEqual(["payments", "counters"]);
    const wiped = { ...createSampleState(), students: [] };
    expect(() => assertWritable("cashier", createSampleState(), wiped)).toThrow(/permission/);
    expect(() =>
      assertWritable("cashier", prev, { ...prev, school: { ...prev.school, name: "Hacked" } }),
    ).toThrow(/school/);
  });

  it("lets a teacher change attendance and exams only", () => {
    const prev = createEmptyState();
    expect(() =>
      assertWritable("teacher", prev, {
        ...prev,
        attendance: [{ id: "a", classId: "c", date: "d", entries: {}, savedAt: "s" }],
      }),
    ).not.toThrow();
    expect(() =>
      assertWritable("teacher", prev, {
        ...prev,
        payments: [
          {
            id: "p",
            number: "x",
            invoiceId: "i",
            amount: 1,
            method: "Cash",
            date: "d",
            reference: "",
            note: "",
            createdAt: "c",
          },
        ],
      }),
    ).toThrow(/permission/);
  });

  it("lets the school admin change everything, gives parents read-only access, and blocks student writes", () => {
    expect(() =>
      assertWritable("school_admin", createSampleState(), createEmptyState()),
    ).not.toThrow();
    expect(() => assertWritable("parent", createEmptyState(), createSampleState())).toThrow(
      /permission/,
    );
    expect(canReadWorkspace("parent")).toBe(true);
    expect(canReadWorkspace("student")).toBe(true);
    expect(canReadWorkspace("cashier")).toBe(true);
    expect(() => assertWritable("student", createEmptyState(), createSampleState())).toThrow(
      /permission/,
    );
  });

  it("reports no change for identical data", () => {
    const state = createSampleState();
    expect(changedKeys(state, structuredClone(state))).toEqual([]);
  });
});

describe("validateState", () => {
  it("accepts a real workspace", () => {
    expect(() => validateState(createSampleState())).not.toThrow();
    expect(() => validateState(createEmptyState())).not.toThrow();
  });

  it("rejects wrong shapes", () => {
    expect(() => validateState(null)).toThrow(/Invalid/);
    expect(() => validateState({})).toThrow(/version/);
    expect(() => validateState({ ...createEmptyState(), students: "no" })).toThrow(/list/);
    expect(() => validateState({ ...createEmptyState(), students: [{ name: "no id" }] })).toThrow(
      /id/,
    );
    expect(() => validateState({ ...createEmptyState(), school: null })).toThrow(/missing/);
  });
});
