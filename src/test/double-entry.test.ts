import { describe, expect, it } from "vitest";

import {
  STANDARD_ACCOUNTS,
  accountBalances,
  allJournalEntries,
  balanceSheet,
  bookValue,
  closeYear,
  monthlyDepreciation,
  profitAndLossFromJournal,
  reopenYear,
  runDepreciation,
  trialBalance,
} from "@/lib/double-entry";
import { createEmptyState } from "@/lib/seed";
import type { AppState } from "@/lib/types";

function stateWithAccounts(): AppState {
  const s = createEmptyState();
  s.chartAccounts = STANDARD_ACCOUNTS.map((a) => ({
    id: `ca-${a.code}`,
    code: a.code,
    name: a.name,
    type: a.type,
  }));
  return s;
}

function invoice(id: string, studentId: string, date: string, amount: number) {
  return {
    id,
    number: `INV-${id}`,
    studentId,
    address: "—",
    reference: "Test",
    location: "",
    date,
    requiredDate: date,
    lines: [
      {
        id: `l-${id}`,
        serviceId: "svc1",
        description: "Tuition",
        unit: "month",
        quantity: 1,
        unitPrice: amount,
        taxPct: 0,
      },
    ],
    discount: 0,
    batchId: null,
    createdAt: date,
  };
}

describe("double-entry accounting", () => {
  it("acceptance: asset, one month of depreciation, trial balance balances, P&L shows it", () => {
    const s = stateWithAccounts();
    s.assets = [
      {
        id: "as1",
        name: "Office laptop",
        category: "Computer",
        location: "Office",
        condition: "Good",
        value: 1200,
        purchaseDate: "2026-01-15",
        depreciationRatePct: 20,
        createdAt: "2026-01-15",
      },
    ];
    expect(monthlyDepreciation(s.assets[0]!)).toBe(20);
    const run = runDepreciation(s, "as1", "2026-11");
    expect("error" in run).toBe(false);
    if ("error" in run) return;
    expect(run.record.amount).toBe(20);
    expect(run.record.bookValueAfter).toBe(1180);
    expect(bookValue(s.assets[0]!, [run.record])).toBe(1180);
    // The depreciation entry itself is balanced.
    const debits = run.entry.lines.reduce((a, l) => a + l.debit, 0);
    const credits = run.entry.lines.reduce((a, l) => a + l.credit, 0);
    expect(debits).toBe(credits);
    expect(debits).toBe(20);

    s.journalEntries = [run.entry];
    s.depreciationRecords = [run.record];
    const tb = trialBalance(s, "2026-11");
    expect(tb.totalDebit).toBe(tb.totalCredit);
    expect(tb.totalDebit).toBe(20);
    const pnl = profitAndLossFromJournal(s, "2026-11", "2026-11");
    expect(pnl.income).toBe(0);
    expect(pnl.expenses).toBe(20);
    expect(pnl.net).toBe(-20);

    // Running the same month twice is refused.
    expect(runDepreciation(s, "as1", "2026-11")).toEqual({ error: "already-run" });
    // An asset with no rate cannot be depreciated.
    s.assets.push({
      id: "as2",
      name: "Desk",
      category: "Furniture",
      location: "Class",
      condition: "Good",
      value: 100,
      createdAt: "2026-01-01",
    });
    expect(runDepreciation(s, "as2", "2026-11")).toEqual({ error: "no-rate" });
  });

  it("invoice + payment: unpaid fees rise then clear, income counted once, deposit is a transfer", () => {
    const s = stateWithAccounts();
    s.students = [
      {
        id: "st1",
        admissionNo: "S-001",
        fullName: "Test Student",
        gender: "Male",
        classId: "c1",
        scholarship: "None",
        sponsorId: null,
        guardianName: "Guardian",
        phone: "+252 61 000 0001",
        address: "—",
        createdAt: "2026-01-01",
      },
    ];
    s.invoices = [invoice("inv1", "st1", "2026-11-05", 100)];
    s.payments = [
      {
        id: "pay1",
        number: "PAY-001",
        invoiceId: "inv1",
        date: "2026-11-10",
        amount: 100,
        method: "Cash",
        reference: "",
        note: "",
        createdAt: "2026-11-10",
      },
    ];
    // The payment is then deposited in the bank: a transfer, not new income.
    s.bankAccounts = [
      { id: "ba1", name: "Main", bankName: "Bank", accountNo: "001", openingBalance: 0 },
    ];
    s.bankTxns = [
      {
        id: "bt1",
        type: "Deposit",
        accountId: "ba1",
        toAccountId: null,
        amount: 100,
        date: "2026-11-11",
        note: "Deposit of the cash payment",
      },
    ];

    const entries = allJournalEntries(s);
    expect(entries).toHaveLength(3); // invoice + payment + deposit
    const tb = trialBalance(s, "2026-11");
    expect(tb.totalDebit).toBe(tb.totalCredit);
    expect(tb.totalDebit).toBe(300); // 100 invoice + 100 payment + 100 deposit transfer
    const { rows } = accountBalances(entries, s.chartAccounts);
    const byName = (n: string) => rows.find((r) => r.account.name === n)!;
    expect(byName("Tuition fee income").balance).toBe(100); // counted ONCE
    expect(byName("Unpaid fees (students owe)").balance).toBe(0); // invoiced then paid
    expect(byName("Cash on hand").balance).toBe(0); // received then deposited
    expect(byName("Bank account").balance).toBe(100);
    const pnl = profitAndLossFromJournal(s, "2026-11", "2026-11");
    expect(pnl.income).toBe(100);
    expect(pnl.net).toBe(100);
  });

  it("balance sheet balances with an opening bank balance", () => {
    const s = stateWithAccounts();
    s.bankAccounts = [
      { id: "ba1", name: "Main", bankName: "Bank", accountNo: "001", openingBalance: 500 },
    ];
    s.students = [
      {
        id: "st1",
        admissionNo: "S-001",
        fullName: "Test Student",
        gender: "Male",
        classId: "c1",
        scholarship: "None",
        sponsorId: null,
        guardianName: "Guardian",
        phone: "+252 61 000 0001",
        address: "—",
        createdAt: "2026-01-01",
      },
    ];
    s.invoices = [invoice("inv1", "st1", "2026-11-05", 100)];
    s.payments = [
      {
        id: "pay1",
        number: "PAY-001",
        invoiceId: "inv1",
        date: "2026-11-10",
        amount: 60,
        method: "Cash",
        reference: "",
        note: "",
        createdAt: "2026-11-10",
      },
    ];
    s.payrollRecords = [
      { id: "pr1", employeeId: "e1", month: "2026-11", amount: 40, paidOn: "2026-11-20", note: "" },
    ];
    const bs = balanceSheet(s, "2026-11");
    expect(bs.balanced).toBe(true);
    // Assets: bank 500 + cash (60 − 40) + unpaid 40 = 560.
    expect(bs.assets).toBe(560);
    // Equity: retained 500 (opening) + net (100 income − 40 salary) = 560.
    expect(bs.equity).toBe(560);
    expect(bs.liabilities).toBe(0);
  });

  it("closing a year moves the net to retained earnings and locks the year", () => {
    const s = stateWithAccounts();
    s.students = [
      {
        id: "st1",
        admissionNo: "S-001",
        fullName: "Test Student",
        gender: "Male",
        classId: "c1",
        scholarship: "None",
        sponsorId: null,
        guardianName: "Guardian",
        phone: "+252 61 000 0001",
        address: "—",
        createdAt: "2026-01-01",
      },
    ];
    s.invoices = [invoice("inv1", "st1", "2026-11-05", 100)];
    s.payrollRecords = [
      { id: "pr1", employeeId: "e1", month: "2026-11", amount: 30, paidOn: "2026-11-20", note: "" },
    ];
    const closed = closeYear(s, "2026");
    expect("error" in closed).toBe(false);
    if ("error" in closed) return;
    expect(closed.period.retainedEarnings).toBe(70); // 100 − 30
    expect(closed.entries.length).toBeGreaterThan(0);
    for (const e of closed.entries) {
      const d = e.lines.reduce((a, l) => a + l.debit, 0);
      const c = e.lines.reduce((a, l) => a + l.credit, 0);
      expect(d).toBe(c);
    }
    s.journalEntries = closed.entries;
    s.closingPeriods = [closed.period];
    // After the close the trial balance still balances, and the income and
    // expense accounts are zero for that year.
    const tb = trialBalance(s, "2026-12");
    expect(tb.totalDebit).toBe(tb.totalCredit);
    const { rows } = accountBalances(allJournalEntries(s), s.chartAccounts, "2026-12");
    expect(rows.find((r) => r.account.name === "Tuition fee income")!.balance).toBe(0);
    expect(rows.find((r) => r.account.name === "Staff salaries")!.balance).toBe(0);
    expect(rows.find((r) => r.account.name === "Retained earnings")!.balance).toBe(70);
    // The balance sheet still balances after the close.
    expect(balanceSheet(s, "2026-12").balanced).toBe(true);
    // A second close is refused, and depreciation in the closed year is blocked.
    expect(closeYear(s, "2026")).toEqual({ error: "already-closed" });
    s.assets = [
      {
        id: "as1",
        name: "Laptop",
        category: "Computer",
        location: "Office",
        condition: "Good",
        value: 1200,
        purchaseDate: "2026-01-15",
        depreciationRatePct: 20,
        createdAt: "2026-01-15",
      },
    ];
    expect(runDepreciation(s, "as1", "2026-11")).toEqual({ error: "closed" });
    // Reopening removes the closing entries and the lock.
    const reopened = reopenYear(s, "2026");
    expect(reopened.closingPeriods).toHaveLength(0);
    expect(reopened.journalEntries.filter((e) => e.source === "closing")).toHaveLength(0);
  });
});
