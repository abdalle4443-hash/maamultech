import { describe, expect, it } from "vitest";

import {
  alreadyInvoiced,
  balancesWithout,
  issueNumber,
  nextNumber,
  validateInvoiceAgainstPayments,
  validatePaymentEdit,
} from "@/lib/school";
import type { BankAccount, BankTxn, Invoice } from "@/lib/types";

describe("numbering", () => {
  it("nextNumber continues after the highest existing number", () => {
    expect(nextNumber("INV", ["INV-0001", "INV-0003"])).toBe("INV-0004");
    expect(nextNumber("S", [], 3)).toBe("S-001");
  });

  it("never reuses a number after the latest record is deleted", () => {
    const first = issueNumber({}, "INV", ["INV-0001", "INV-0002", "INV-0003"]);
    expect(first.number).toBe("INV-0004");
    // INV-0004 is deleted again: only 0001..0003 remain, but the counter remembers 4.
    const second = issueNumber(first.counters, "INV", ["INV-0001", "INV-0002", "INV-0003"]);
    expect(second.number).toBe("INV-0005");
  });

  it("falls back to existing numbers when there is no counter yet (old data)", () => {
    expect(issueNumber(undefined, "PAY", ["PAY-0009"]).number).toBe("PAY-0010");
  });
});

describe("payment and invoice guards", () => {
  it("validatePaymentEdit blocks overpayment and bad amounts", () => {
    expect(validatePaymentEdit(30, 100, 70)).toBeNull();
    expect(validatePaymentEdit(31, 100, 70)).toMatch(/Overpayment/);
    expect(validatePaymentEdit(0, 100, 0)).toMatch(/greater than 0/);
    expect(validatePaymentEdit(1.005, 100, 0)).toMatch(/2 decimal/);
  });

  it("an invoice cannot be edited below what was already paid", () => {
    expect(validateInvoiceAgainstPayments(40, 50)).toMatch(/already paid/);
    expect(validateInvoiceAgainstPayments(50, 50)).toBeNull();
    expect(validateInvoiceAgainstPayments(10, 0)).toBeNull();
  });
});

describe("batch invoice duplicate protection", () => {
  const inv = (id: string, studentId: string, date: string, serviceId: string | null): Invoice => ({
    id,
    number: id,
    studentId,
    address: "x",
    reference: "",
    location: "",
    date,
    requiredDate: date,
    lines: [
      {
        id: "l",
        serviceId,
        description: "Tuition",
        unit: "month",
        quantity: 1,
        unitPrice: 30,
        taxPct: 0,
      },
    ],
    discount: 0,
    batchId: null,
    createdAt: date,
  });

  it("flags students already invoiced for the same service in the same month", () => {
    const invoices = [
      inv("a", "s1", "2026-11-02", "sv1"),
      inv("b", "s2", "2026-10-02", "sv1"),
      inv("c", "s3", "2026-11-05", "sv2"),
    ];
    const hit = alreadyInvoiced(invoices, "sv1", "2026-11-20", ["s1", "s2", "s3", "s4"]);
    expect([...hit]).toEqual(["s1"]);
  });
});

describe("bank deletion guard", () => {
  it("shows the balance an account would have without a transaction", () => {
    const acc: BankAccount[] = [
      { id: "b1", name: "Main", bankName: "B", accountNo: "1", openingBalance: 0 },
    ];
    const txns: BankTxn[] = [
      {
        id: "d",
        type: "Deposit",
        accountId: "b1",
        toAccountId: null,
        amount: 100,
        date: "2026-11-01",
        note: "",
      },
      {
        id: "w",
        type: "Withdrawal",
        accountId: "b1",
        toAccountId: null,
        amount: 60,
        date: "2026-11-02",
        note: "",
      },
    ];
    expect(balancesWithout(acc, txns, "d")[0]?.balance).toBe(-60);
    expect(balancesWithout(acc, txns, "w")[0]?.balance).toBe(100);
  });
});
