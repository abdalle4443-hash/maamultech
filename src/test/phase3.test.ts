import { describe, expect, it } from "vitest";

import { flagForStudent, studentWarning } from "@/lib/attendance-depth";
import { employeeFeeServiceId, planEmployeeFeeBatch } from "@/lib/employee-fee";
import { createSampleState } from "@/lib/seed";
import { supplierSummary } from "@/lib/supplier-balances";
import type { Service } from "@/lib/types";

function service(overrides: Partial<Service> = {}): Service {
  return {
    id: "sv-test",
    name: "Monthly fee",
    categoryId: "sc1",
    defaultPrice: 20,
    unit: "month",
    ...overrides,
  };
}

describe("phase 3: employee sponsored fee", () => {
  it("charges only employee-sponsored students, skips Full/Free and already-invoiced", () => {
    const s = createSampleState();
    const sv = service();
    s.services = [sv];
    const sponsored = s.students.slice(0, 3);
    for (const st of sponsored) {
      st.employeeSponsored = true;
      st.scholarship = "None";
    }
    sponsored[1]!.scholarship = "Full";
    // One student already charged this month.
    s.invoices.push({
      id: "inv-x",
      number: "INV-9001",
      studentId: sponsored[2]!.id,
      address: "—",
      reference: "Batch invoice",
      location: "",
      date: "2026-11-05",
      requiredDate: "2026-11-19",
      lines: [
        {
          id: "l-x",
          serviceId: employeeFeeServiceId(sv.id),
          description: `Employee sponsored Fee — ${sv.name}`,
          unit: "month",
          quantity: 1,
          unitPrice: 20,
          taxPct: 0,
        },
      ],
      discount: 0,
      batchId: "b-x",
      createdAt: "2026-11-05T00:00:00.000Z",
    });
    const plan = planEmployeeFeeBatch(s, sv, "2026-11-12");
    expect(plan.targets.map((st) => st.id)).toEqual([sponsored[0]!.id]);
    expect(plan.duplicates.has(sponsored[2]!.id)).toBe(true);
    expect(plan.total).toBe(20);
    expect(employeeFeeServiceId(sv.id)).not.toBe(sv.id);
  });

  it("half-scholarship students pay half", () => {
    const s = createSampleState();
    const sv = service();
    s.services = [sv];
    const two = s.students.slice(0, 2);
    for (const st of two) {
      st.employeeSponsored = true;
      st.scholarship = "None";
    }
    two[1]!.scholarship = "Half";
    const plan = planEmployeeFeeBatch(s, sv, "2026-11-12");
    expect(plan.total).toBe(30);
  });
});

describe("phase 3: automatic student warning", () => {
  it("flags a 3-day absence streak", () => {
    const s = createSampleState();
    const st = s.students[0]!;
    const classId = st.classId;
    s.attendance = ["2026-11-09", "2026-11-10", "2026-11-11"].map((date, i) => ({
      id: `att-${i}`,
      classId,
      date,
      entries: { [st.id]: "Absent" as const },
      savedAt: `${date}T00:00:00.000Z`,
    }));
    const flag = studentWarning(s, st.id);
    expect(flag?.reason).toBe("absence-streak");
    expect(flag?.detail).toContain("3 days in a row");
  });

  it("flags low attendance below the configured threshold", () => {
    const s = createSampleState();
    const st = s.students[0]!;
    const classId = st.classId;
    // Non-consecutive absences: 50% attendance, no 3-day streak.
    const marks: ("Present" | "Absent")[] = ["Present", "Absent", "Present", "Absent"];
    s.attendance = ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12"].map((date, i) => ({
      id: `att-${i}`,
      classId,
      date,
      entries: { [st.id]: marks[i]! },
      savedAt: `${date}T00:00:00.000Z`,
    }));
    // 50% attendance, below the 75% default.
    expect(flagForStudent(s, st)?.reason).toBe("low-attendance");
    // Raise the bar to 20% and the warning disappears.
    s.attendanceSettings.lowAttendanceWarningPct = 20;
    expect(flagForStudent(s, st)).toBeNull();
  });

  it("returns null for a clean student", () => {
    const s = createSampleState();
    const st = s.students[0]!;
    s.attendance = [
      {
        id: "att-0",
        classId: st.classId,
        date: "2026-11-12",
        entries: { [st.id]: "Present" as const },
        savedAt: "2026-11-12T00:00:00.000Z",
      },
    ];
    expect(studentWarning(s, st.id)).toBeNull();
  });
});

describe("phase 3: supplier balances", () => {
  it("ordered / received / paid / to-pay math", () => {
    const s = createSampleState();
    const sup1 = s.suppliers.find((x) => x.id === "sup1")!;
    // po1 (sup1, $85, Received) is in the sample data; po2 belongs to sup2.
    const sum = supplierSummary(s, sup1);
    expect(sum.ordered).toBe(85);
    expect(sum.received).toBe(85);
    expect(sum.paid).toBe(0);
    expect(sum.toPay).toBe(85);
    s.supplierPayments = [
      {
        id: "sp-1",
        supplierId: "sup1",
        amount: 35,
        method: "Cash",
        date: "2026-11-12",
        note: "",
        createdAt: "2026-11-12T00:00:00.000Z",
      },
    ];
    expect(supplierSummary(s, sup1).toPay).toBe(50);
  });
});

describe("phase 3: sample data", () => {
  it("ships one contract, one GRN and one employee advance", () => {
    const s = createSampleState();
    expect(s.contracts).toHaveLength(1);
    expect(s.contracts[0]!.employeeId).toBe("e1");
    expect(s.contracts[0]!.type).toBe("Permanent");
    expect(s.goodsReceivedNotes).toHaveLength(1);
    expect(s.goodsReceivedNotes[0]!.purchaseOrderId).toBe("po1");
    expect(s.purchaseOrders.find((p) => p.id === "po1")?.status).toBe("Received");
    expect(s.extraPayments).toHaveLength(1);
    expect(s.extraPayments[0]!.kind).toBe("Employee Advance");
  });
});
