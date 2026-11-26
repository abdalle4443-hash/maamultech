import { invoiceTotals, round2, summarizeInvoice } from "./school";
import type {
  AppState,
  Asset,
  ChartAccount,
  ClosingPeriod,
  DepreciationRecord,
  JournalEntry,
} from "./types";

/**
 * Double-entry accounting (§12), built on the existing single-sided ledger
 * without changing it.
 *
 * The journal is the single source for the Trial Balance, P&L and Balance
 * Sheet. It has two parts:
 * - "auto" entries, derived from invoices, payments, payroll and bank
 *   transactions (never stored — they are recomputed from the data);
 * - stored entries: manual, depreciation and closing.
 *
 * Every entry is balanced (total debits = total credits). A payment and the
 * bank deposit of that same money are NEVER both income: a deposit is a
 * transfer (Dr Bank / Cr Cash), so the money is counted once.
 *
 * Accrual model: an invoice is Dr Unpaid fees / Cr Tuition income; the
 * payment is Dr Cash / Cr Unpaid fees. So "Unpaid fees" always equals what
 * students still owe, and income is recognised when invoiced, not when paid.
 */

/** The accounts the auto-posting needs, by name (codes are the school's own). */
export const STANDARD_ACCOUNTS: { code: string; name: string; type: ChartAccount["type"] }[] = [
  { code: "1000", name: "Cash on hand", type: "Asset" },
  { code: "1010", name: "Bank account", type: "Asset" },
  { code: "1500", name: "Accumulated depreciation", type: "Asset" },
  { code: "2000", name: "Unpaid fees (students owe)", type: "Asset" },
  { code: "3000", name: "Retained earnings", type: "Equity" },
  { code: "4000", name: "Tuition fee income", type: "Income" },
  { code: "4100", name: "Registration fee income", type: "Income" },
  { code: "5000", name: "Staff salaries", type: "Expense" },
  { code: "5100", name: "Supplies and stationery", type: "Expense" },
  { code: "5200", name: "Bank charges", type: "Expense" },
  { code: "5300", name: "Other expenses", type: "Expense" },
  { code: "5400", name: "Depreciation expense", type: "Expense" },
];

export function findAccountByName(
  accounts: ChartAccount[],
  name: string,
): ChartAccount | undefined {
  return accounts.find((a) => a.name.toLowerCase() === name.toLowerCase());
}

export function missingStandardAccounts(accounts: ChartAccount[]): typeof STANDARD_ACCOUNTS {
  return STANDARD_ACCOUNTS.filter((x) => !findAccountByName(accounts, x.name));
}

function monthOf(date: string): string {
  return date.slice(0, 7);
}

function line(
  accountId: string,
  debit: number,
  credit: number,
): { accountId: string; debit: number; credit: number } {
  return { accountId, debit: round2(debit), credit: round2(credit) };
}

/** Balanced auto entries derived from the school's own data. */
export function autoJournalEntries(s: AppState): JournalEntry[] {
  const acc = (name: string) => findAccountByName(s.chartAccounts, name);
  const cash = acc("Cash on hand");
  const bank = acc("Bank account");
  const unpaid = acc("Unpaid fees (students owe)");
  const income = acc("Tuition fee income");
  const salaries = acc("Staff salaries");
  const otherExpenses = acc("Other expenses");
  const entries: JournalEntry[] = [];
  const allDates = [
    ...s.invoices.map((i) => i.date),
    ...s.payments.map((p) => p.date),
    ...s.payrollRecords.map((r) => r.paidOn),
    ...s.bankTxns.map((t) => t.date),
  ].sort();
  const openingDate = allDates[0] ? `${monthOf(allDates[0])}-01` : null;

  // Opening bank balances: Dr Bank / Cr Retained earnings.
  const retained = acc("Retained earnings");
  if (openingDate && retained && bank) {
    for (const b of s.bankAccounts) {
      if (b.openingBalance > 0) {
        entries.push({
          id: `auto-open-${b.id}`,
          date: openingDate,
          month: monthOf(openingDate),
          description: `Opening balance — ${b.name}`,
          lines: [line(bank.id, b.openingBalance, 0), line(retained.id, 0, b.openingBalance)],
          source: "auto",
          refId: b.id,
          createdAt: "2026-01-01T00:00:00.000Z",
        });
      }
    }
  }

  for (const inv of s.invoices) {
    if (!unpaid || !income) break;
    const total = invoiceTotals(inv).total;
    if (!(total > 0)) continue;
    entries.push({
      id: `auto-inv-${inv.id}`,
      date: inv.date,
      month: monthOf(inv.date),
      description: `Invoice ${inv.number}`,
      lines: [line(unpaid.id, total, 0), line(income.id, 0, total)],
      source: "auto",
      refId: inv.id,
      createdAt: inv.createdAt,
    });
  }
  for (const p of s.payments) {
    if (!cash || !unpaid) break;
    entries.push({
      id: `auto-pay-${p.id}`,
      date: p.date,
      month: monthOf(p.date),
      description: `Payment ${p.number} (${p.method})`,
      lines: [line(cash.id, p.amount, 0), line(unpaid.id, 0, p.amount)],
      source: "auto",
      refId: p.id,
      createdAt: p.date,
    });
  }
  for (const r of s.payrollRecords) {
    if (!salaries || !cash) break;
    entries.push({
      id: `auto-sal-${r.id}`,
      date: r.paidOn,
      month: monthOf(r.paidOn),
      description: `Salary — ${r.month}`,
      lines: [line(salaries.id, r.amount, 0), line(cash.id, 0, r.amount)],
      source: "auto",
      refId: r.id,
      createdAt: r.paidOn,
    });
  }
  for (const t of s.bankTxns) {
    if (!bank || !cash) break;
    if (t.type === "Deposit") {
      entries.push({
        id: `auto-bank-${t.id}`,
        date: t.date,
        month: monthOf(t.date),
        description: `Bank deposit${t.note ? ` — ${t.note}` : ""}`,
        lines: [line(bank.id, t.amount, 0), line(cash.id, 0, t.amount)],
        source: "auto",
        refId: t.id,
        createdAt: t.date,
      });
    } else if (t.type === "Withdrawal") {
      if (t.isExpense === true && otherExpenses) {
        entries.push({
          id: `auto-bank-${t.id}`,
          date: t.date,
          month: monthOf(t.date),
          description: `Bank withdrawal (expense)${t.note ? ` — ${t.note}` : ""}`,
          lines: [line(otherExpenses.id, t.amount, 0), line(bank.id, 0, t.amount)],
          source: "auto",
          refId: t.id,
          createdAt: t.date,
        });
      } else {
        entries.push({
          id: `auto-bank-${t.id}`,
          date: t.date,
          month: monthOf(t.date),
          description: `Bank withdrawal${t.note ? ` — ${t.note}` : ""}`,
          lines: [line(cash.id, t.amount, 0), line(bank.id, 0, t.amount)],
          source: "auto",
          refId: t.id,
          createdAt: t.date,
        });
      }
    } else if (t.type === "Transfer" && t.toAccountId) {
      entries.push({
        id: `auto-bank-${t.id}`,
        date: t.date,
        month: monthOf(t.date),
        description: `Bank transfer${t.note ? ` — ${t.note}` : ""}`,
        lines: [line(bank.id, t.amount, 0), line(bank.id, 0, t.amount)],
        source: "auto",
        refId: t.id,
        createdAt: t.date,
      });
    }
  }
  return entries;
}

/** All journal entries, stored + auto, oldest first. */
export function allJournalEntries(s: AppState): JournalEntry[] {
  return [...s.journalEntries, ...autoJournalEntries(s)].sort((a, b) =>
    a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date),
  );
}

export interface AccountBalance {
  account: ChartAccount;
  debit: number;
  credit: number;
  /** Natural balance: debit − credit for Asset/Expense, credit − debit otherwise. */
  balance: number;
}

/** Per-account balances from entries up to (and including) a month, or all time. */
export function accountBalances(
  entries: JournalEntry[],
  accounts: ChartAccount[],
  upToMonth?: string,
): { rows: AccountBalance[]; totalDebit: number; totalCredit: number } {
  const byId = new Map<string, { debit: number; credit: number }>();
  for (const e of entries) {
    if (upToMonth && e.month > upToMonth) continue;
    for (const l of e.lines) {
      const cur = byId.get(l.accountId) ?? { debit: 0, credit: 0 };
      cur.debit = round2(cur.debit + l.debit);
      cur.credit = round2(cur.credit + l.credit);
      byId.set(l.accountId, cur);
    }
  }
  const rows: AccountBalance[] = accounts.map((account) => {
    const { debit, credit } = byId.get(account.id) ?? { debit: 0, credit: 0 };
    const balance =
      account.type === "Asset" || account.type === "Expense"
        ? round2(debit - credit)
        : round2(credit - debit);
    return { account, debit, credit, balance };
  });
  const totalDebit = round2(rows.reduce((a, r) => a + r.debit, 0));
  const totalCredit = round2(rows.reduce((a, r) => a + r.credit, 0));
  return { rows, totalDebit, totalCredit };
}

/** Trial Balance: every account with a balance, debits = credits by construction.
 *  Closing entries are included: after a year is closed its income/expense
 *  accounts show zero and Retained earnings carries the net. */
export function trialBalance(s: AppState, month: string): ReturnType<typeof accountBalances> {
  return accountBalances(allJournalEntries(s), s.chartAccounts, month);
}

/** Profit & Loss for a month range, from the journal (closing entries excluded). */
export function profitAndLossFromJournal(
  s: AppState,
  fromMonth: string,
  toMonth: string,
): {
  income: number;
  expenses: number;
  net: number;
  byAccount: { name: string; type: string; amount: number }[];
} {
  const entries = allJournalEntries(s).filter(
    (e) => e.source !== "closing" && e.month >= fromMonth && e.month <= toMonth,
  );
  const { rows } = accountBalances(entries, s.chartAccounts);
  const byAccount: { name: string; type: string; amount: number }[] = [];
  let income = 0;
  let expenses = 0;
  for (const r of rows) {
    if (r.account.type === "Income" && r.balance !== 0) {
      income = round2(income + r.balance);
      byAccount.push({ name: r.account.name, type: "Income", amount: r.balance });
    }
    if (r.account.type === "Expense" && r.balance !== 0) {
      expenses = round2(expenses + r.balance);
      byAccount.push({ name: r.account.name, type: "Expense", amount: r.balance });
    }
  }
  return { income, expenses, net: round2(income - expenses), byAccount };
}

/** Balance Sheet as of a month: Assets = Liabilities + Equity. */
export function balanceSheet(
  s: AppState,
  asOfMonth: string,
): {
  assets: number;
  liabilities: number;
  equity: number;
  balanced: boolean;
  detail: { name: string; amount: number }[];
} {
  const { rows } = accountBalances(allJournalEntries(s), s.chartAccounts, asOfMonth);
  const detail: { name: string; amount: number }[] = [];
  let assets = 0;
  let liabilities = 0;
  for (const r of rows) {
    if (r.account.type === "Asset") {
      // Accumulated depreciation is a contra-asset: its credit balance reduces assets.
      const amount =
        r.account.name.toLowerCase() === "accumulated depreciation" ? -r.balance : r.balance;
      assets = round2(assets + amount);
      detail.push({ name: r.account.name, amount });
    }
    if (r.account.type === "Liability") {
      liabilities = round2(liabilities + r.balance);
      detail.push({ name: r.account.name, amount: r.balance });
    }
  }
  // Equity = Retained earnings balance + the net of periods not yet closed.
  const retainedRow = rows.find((r) => r.account.name.toLowerCase() === "retained earnings");
  const retained = retainedRow ? retainedRow.balance : 0;
  const closedYears = s.closingPeriods.map((c) => c.year).sort();
  const lastClosed = closedYears.filter((y) => `${y}-12` <= asOfMonth).pop();
  const currentFrom = lastClosed ? `${Number(lastClosed) + 1}-01` : "0000-01";
  const current = profitAndLossFromJournal(s, currentFrom, asOfMonth);
  const equity = round2(retained + current.net);
  detail.push({ name: "Retained earnings", amount: retained });
  detail.push({ name: "Current net (unclosed periods)", amount: current.net });
  return {
    assets,
    liabilities,
    equity,
    balanced: Math.abs(round2(assets - liabilities - equity)) < 0.01,
    detail,
  };
}

/** Straight-line monthly depreciation: purchase value × annual rate ÷ 12. */
export function monthlyDepreciation(asset: Asset): number {
  const rate = asset.depreciationRatePct ?? 0;
  if (!(asset.value > 0) || !(rate > 0)) return 0;
  return round2((asset.value * rate) / 100 / 12);
}

/** Book value = purchase value − all depreciation posted so far. */
export function bookValue(asset: Asset, records: DepreciationRecord[]): number {
  const posted = records.filter((r) => r.assetId === asset.id).reduce((a, r) => a + r.amount, 0);
  return round2(Math.max(0, asset.value - posted));
}

export function isYearClosed(s: AppState, year: string): boolean {
  return s.closingPeriods.some((c) => c.year === year);
}

/** Post one month of depreciation. Pure — returns the record + journal entry, or an error. */
export function runDepreciation(
  s: AppState,
  assetId: string,
  month: string,
): { record: DepreciationRecord; entry: JournalEntry } | { error: string } {
  const asset = s.assets.find((a) => a.id === assetId);
  if (!asset) return { error: "no-asset" };
  if (isYearClosed(s, month.slice(0, 4))) return { error: "closed" };
  const amount = monthlyDepreciation(asset);
  if (!(amount > 0)) return { error: "no-rate" };
  if (s.depreciationRecords.some((r) => r.assetId === assetId && r.month === month)) {
    return { error: "already-run" };
  }
  const expenseAcc = findAccountByName(s.chartAccounts, "Depreciation expense");
  const accumAcc = findAccountByName(s.chartAccounts, "Accumulated depreciation");
  if (!expenseAcc || !accumAcc) return { error: "no-accounts" };
  const capped = Math.min(amount, bookValue(asset, s.depreciationRecords));
  if (!(capped > 0)) return { error: "fully-depreciated" };
  const now = new Date().toISOString();
  const entry: JournalEntry = {
    id: `dep-${asset.id}-${month}`,
    date: `${month}-01`,
    month,
    description: `Depreciation — ${asset.name} (${month})`,
    lines: [line(expenseAcc.id, capped, 0), line(accumAcc.id, 0, capped)],
    source: "depreciation",
    refId: asset.id,
    createdAt: now,
  };
  const record: DepreciationRecord = {
    id: `dep-rec-${asset.id}-${month}`,
    assetId: asset.id,
    month,
    amount: capped,
    bookValueAfter: round2(bookValue(asset, s.depreciationRecords) - capped),
    journalEntryId: entry.id,
    createdAt: now,
  };
  return { record, entry };
}

/** Close a financial year. Pure — returns the closing entries + period, or an error. */
export function closeYear(
  s: AppState,
  year: string,
): { entries: JournalEntry[]; period: ClosingPeriod } | { error: string } {
  if (isYearClosed(s, year)) return { error: "already-closed" };
  const retainedAcc = findAccountByName(s.chartAccounts, "Retained earnings");
  if (!retainedAcc) return { error: "no-accounts" };
  const pnl = profitAndLossFromJournal(s, `${year}-01`, `${year}-12`);
  const entries: JournalEntry[] = [];
  const now = new Date().toISOString();
  const date = `${year}-12-31`;
  // Only this year's balances are closed: cumulative balances would close a
  // previous year's income a second time.
  const { rows } = accountBalances(
    allJournalEntries(s).filter(
      (e) => e.source !== "closing" && e.month >= `${year}-01` && e.month <= `${year}-12`,
    ),
    s.chartAccounts,
  );
  for (const r of rows) {
    if (r.account.type === "Income" && r.balance !== 0) {
      // Close the income account: Dr Income / Cr Retained earnings.
      entries.push({
        id: `close-${year}-inc-${r.account.id}`,
        date,
        month: `${year}-12`,
        description: `Closing — ${r.account.name} (${year})`,
        lines: [line(r.account.id, r.balance, 0), line(retainedAcc.id, 0, r.balance)],
        source: "closing",
        createdAt: now,
      });
    }
    if (r.account.type === "Expense" && r.balance !== 0) {
      // Close the expense account: Dr Retained earnings / Cr Expense.
      entries.push({
        id: `close-${year}-exp-${r.account.id}`,
        date,
        month: `${year}-12`,
        description: `Closing — ${r.account.name} (${year})`,
        lines: [line(retainedAcc.id, r.balance, 0), line(r.account.id, 0, r.balance)],
        source: "closing",
        createdAt: now,
      });
    }
  }
  const period: ClosingPeriod = {
    id: `close-${year}`,
    year,
    closedAt: now,
    retainedEarnings: pnl.net,
    note: `Net ${pnl.net >= 0 ? "profit" : "loss"} ${pnl.net} carried to Retained earnings.`,
  };
  return { entries, period };
}

/** Reopen a closed year: removes the period and its closing entries. */
export function reopenYear(
  s: AppState,
  year: string,
): { journalEntries: JournalEntry[]; closingPeriods: ClosingPeriod[] } {
  return {
    journalEntries: s.journalEntries.filter(
      (e) => !(e.source === "closing" && e.month === `${year}-12`),
    ),
    closingPeriods: s.closingPeriods.filter((c) => c.year !== year),
  };
}
