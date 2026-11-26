import { describe, expect, it } from "vitest";

import { invoicingDashboard } from "@/lib/invoicing-dashboard";
import { createEmptyState } from "@/lib/seed";
import type { AppState } from "@/lib/types";

function state(): AppState {
  const s = createEmptyState();
  s.students = [
    { id: "s1", admissionNo: "S-001", fullName: "Amina", gender: "Female", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G1", phone: "1", address: "", createdAt: "" },
    { id: "s2", admissionNo: "S-002", fullName: "Bilal", gender: "Male", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G2", phone: "2", address: "", createdAt: "" },
    { id: "s3", admissionNo: "S-003", fullName: "Cali", gender: "Male", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G3", phone: "3", address: "", createdAt: "" },
  ];
  const lines = (amount: number) => [
    { id: "l1", serviceId: null, description: "Fees", unit: "month", quantity: 1, unitPrice: amount, taxPct: 0 },
  ];
  s.invoices = [
    { id: "i1", number: "INV-1", studentId: "s1", address: "", reference: "", location: "", date: "2026-11-05", requiredDate: "2026-11-30", lines: lines(100), discount: 0, batchId: null, createdAt: "" },
    { id: "i2", number: "INV-2", studentId: "s2", address: "", reference: "", location: "", date: "2026-11-05", requiredDate: "2026-11-30", lines: lines(50), discount: 10, batchId: null, createdAt: "" },
    { id: "i3", number: "INV-3", studentId: "s1", address: "", reference: "", location: "", date: "2026-10-05", requiredDate: "2026-10-30", lines: lines(200), discount: 0, batchId: null, createdAt: "" },
  ];
  s.payments = [
    { id: "p1", number: "PAY-1", invoiceId: "i1", amount: 100, method: "Cash", date: "2026-11-06", reference: "", note: "", createdAt: "" },
    { id: "p2", number: "PAY-2", invoiceId: "i2", amount: 15, method: "Zaad", date: "2026-11-07", reference: "", note: "", createdAt: "" },
  ];
  return s;
}

describe("invoicing dashboard", () => {
  it("computes the Sanabil-style cards for the month", () => {
    const d = invoicingDashboard(state(), "2026-11");
    expect(d.target).toBe(140); // 100 + (50 - 10 discount)
    expect(d.totalPaid).toBe(115);
    expect(d.fullPaid).toBe(100);
    expect(d.fullPaidCount).toBe(1);
    expect(d.partialPaid).toBe(15);
    expect(d.partialPaidCount).toBe(1);
    expect(d.unpaid).toBe(25); // i2 balance 40 - 15
    expect(d.unpaidCount).toBe(1);
    expect(d.discount).toBe(10);
    expect(d.overallBalance).toBe(225); // 25 (Nov) + 200 (Oct, unpaid)
    expect(d.uninvoiced).toBe(1); // s3 never invoiced
    expect(d.invoiceCount).toBe(2);
  });
});
