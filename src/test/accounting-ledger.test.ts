import { describe, expect, it } from "vitest";

import { buildLedger, profitAndLoss } from "@/lib/school";
import { createEmptyState } from "@/lib/seed";
import type { BankTxn, Payment } from "@/lib/types";

function sample() {
  const s = createEmptyState();
  s.students = [
    {
      id: "s1",
      admissionNo: "S-001",
      fullName: "Test Student",
      gender: "Male",
      classId: "c1",
      scholarship: "None",
      sponsorId: null,
      guardianName: "Guardian",
      phone: "+252",
      address: "X",
      createdAt: "2026-01-01",
    },
  ];
  s.invoices = [
    {
      id: "inv1",
      number: "INV-0001",
      studentId: "s1",
      address: "X",
      reference: "",
      location: "",
      date: "2026-11-01",
      requiredDate: "2026-11-15",
      lines: [],
      discount: 0,
      batchId: null,
      createdAt: "2026-01-01",
    },
  ];
  s.payments = [
    {
      id: "p1",
      number: "PAY-0001",
      invoiceId: "inv1",
      amount: 30,
      method: "Cash",
      date: "2026-11-02",
      reference: "",
      note: "",
      createdAt: "2026-01-01",
    },
  ];
  s.bankAccounts = [
    { id: "b1", name: "Main", bankName: "Bank", accountNo: "1", openingBalance: 0 },
  ];
  s.employees = [
    {
      id: "e1",
      fullName: "Test Teacher",
      role: "Teacher",
      phone: "",
      salary: 250,
      startDate: "2026-01-01",
    },
  ];
  s.payrollRecords = [
    { id: "pr1", employeeId: "e1", month: "2026-11", amount: 250, paidOn: "2026-11-05", note: "" },
  ];
  return s;
}

describe("buildLedger", () => {
  it("does not count bank deposits or plain withdrawals as income/expense", () => {
    const s = sample();
    s.bankTxns = [
      {
        id: "t1",
        type: "Deposit",
        accountId: "b1",
        toAccountId: null,
        amount: 30,
        date: "2026-11-02",
        note: "banked the payment",
      },
      {
        id: "t2",
        type: "Withdrawal",
        accountId: "b1",
        toAccountId: null,
        amount: 10,
        date: "2026-11-03",
        note: "",
      },
    ];
    const ledger = buildLedger(s);
    expect(ledger.entries).toHaveLength(4);
    // Payment (30) and the deposit of that same money (30) must not both count.
    expect(ledger.moneyIn).toBe(30);
    expect(ledger.moneyOut).toBe(250);
    expect(ledger.net).toBe(-220);
    expect(
      ledger.entries
        .filter((e) => e.internal)
        .map((e) => e.kind)
        .sort(),
    ).toEqual(["Bank deposit", "Bank withdrawal"]);
  });

  it("counts a withdrawal marked as an expense", () => {
    const s = sample();
    s.bankTxns = [
      {
        id: "t1",
        type: "Withdrawal",
        accountId: "b1",
        toAccountId: null,
        amount: 10,
        date: "2026-11-03",
        note: "chalk",
        isExpense: true,
      },
    ];
    const ledger = buildLedger(s);
    expect(ledger.moneyOut).toBe(260);
    expect(ledger.entries.find((e) => e.kind === "Expense paid from bank")?.internal).toBe(false);
  });

  it("is newest first and empty with no movements", () => {
    const s = sample();
    expect(buildLedger(s).entries[0]?.kind).toBe("Salary paid");
    const empty = buildLedger(createEmptyState());
    expect(empty.entries).toHaveLength(0);
    expect(empty.net).toBe(0);
  });
});

describe("profitAndLoss", () => {
  it("income is payments; expenses are salaries plus withdrawals marked as expense", () => {
    const payments: Payment[] = [
      {
        id: "p1",
        number: "PAY-0001",
        invoiceId: "inv1",
        amount: 50,
        method: "Cash",
        date: "2026-11-02",
        reference: "",
        note: "",
        createdAt: "2026-01-01",
      },
    ];
    const payroll = [{ amount: 250 }, { amount: 100 }];
    const bankTxns: BankTxn[] = [
      {
        id: "t1",
        type: "Withdrawal",
        accountId: "b1",
        toAccountId: null,
        amount: 20,
        date: "2026-11-03",
        note: "",
        isExpense: true,
      },
      {
        id: "t3",
        type: "Withdrawal",
        accountId: "b1",
        toAccountId: null,
        amount: 70,
        date: "2026-11-03",
        note: "cash out",
      },
      {
        id: "t2",
        type: "Deposit",
        accountId: "b1",
        toAccountId: null,
        amount: 500,
        date: "2026-11-03",
        note: "",
      },
    ];
    const pnl = profitAndLoss(payments, payroll, bankTxns);
    expect(pnl.income).toBe(50);
    expect(pnl.salariesPaid).toBe(350);
    expect(pnl.bankExpenses).toBe(20);
    expect(pnl.expenses).toBe(370);
    expect(pnl.net).toBe(-320);
  });
});
