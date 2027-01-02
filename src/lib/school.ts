/**
 * Pure business rules for MaamulTech School Management.
 * No React, no storage — easy to test.
 */
import type {
  AttendanceStatus,
  BankAccount,
  BankTxn,
  Invoice,
  InvoiceLine,
  InvoiceStatus,
  Payment,
  Student,
} from "./types";
import { getFormatLanguage } from "./format";

/** Phase 37: validation messages in Arabic in the madrasa; English otherwise. */
const err = (en: string, ar: string) => (getFormatLanguage() === "ar" ? ar : en);

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function lineAmount(line: Pick<InvoiceLine, "quantity" | "unitPrice">): number {
  return round2((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0));
}

/** Numeric part of an admission number ("S-063" -> 63). Null when there is none. */
export function admissionNoValue(admissionNo: string | undefined): number | null {
  const m = (admissionNo ?? "").match(/(\d+)/);
  return m ? parseInt(m[1]!, 10) : null;
}

/** Order students by admission number (S-001, S-002, ...). Students without a
 *  number go last, ordered by name; ties fall back to name. */
export function compareStudentsByAdmissionNo(a: Student, b: Student): number {
  const na = admissionNoValue(a.admissionNo);
  const nb = admissionNoValue(b.admissionNo);
  if (na !== null && nb !== null) {
    return na - nb || a.fullName.localeCompare(b.fullName);
  }
  if (na !== null) return -1;
  if (nb !== null) return 1;
  return a.fullName.localeCompare(b.fullName);
}

/** A new array of students ordered by admission number. */
export function sortStudentsByAdmissionNo<T extends Student>(students: T[]): T[] {
  return [...students].sort(compareStudentsByAdmissionNo);
}

export function lineTax(line: Pick<InvoiceLine, "quantity" | "unitPrice" | "taxPct">): number {
  return round2((lineAmount(line) * (Number(line.taxPct) || 0)) / 100);
}

export interface InvoiceTotals {
  subTotal: number;
  discount: number;
  tax: number;
  total: number;
}

/** Total = Sub Total − Discount + Tax (never below zero). */
export function invoiceTotals(inv: Pick<Invoice, "lines" | "discount">): InvoiceTotals {
  const subTotal = round2(inv.lines.reduce((s, l) => s + lineAmount(l), 0));
  const tax = round2(inv.lines.reduce((s, l) => s + lineTax(l), 0));
  const discount = round2(Number(inv.discount) || 0);
  const total = round2(Math.max(0, subTotal - discount + tax));
  return { subTotal, discount, tax, total };
}

export function paidForInvoice(invoiceId: string, payments: Payment[]): number {
  return round2(
    payments.filter((p) => p.invoiceId === invoiceId).reduce((s, p) => s + p.amount, 0),
  );
}

export function invoiceStatus(total: number, paid: number): InvoiceStatus {
  if (paid <= 0) return total <= 0 ? "Paid" : "Unpaid";
  if (round2(paid) >= round2(total)) return "Paid";
  return "Partial";
}

export interface InvoiceSummary extends InvoiceTotals {
  paid: number;
  balance: number;
  status: InvoiceStatus;
}

export function summarizeInvoice(inv: Invoice, payments: Payment[]): InvoiceSummary {
  const totals = invoiceTotals(inv);
  const paid = paidForInvoice(inv.id, payments);
  const balance = round2(Math.max(0, totals.total - paid));
  return { ...totals, paid, balance, status: invoiceStatus(totals.total, paid) };
}

/** Returns an error message, or null when the payment may be recorded. */
export function validatePayment(amount: number, balance: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0)
    return err("Enter an amount greater than 0.", "أدخل مبلغاً أكبر من 0.");
  if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6)
    return err(
      "Amount can have at most 2 decimal places.",
      "يمكن أن يكون للمبلغ منزلتان عشريتان كحد أقصى.",
    );
  if (balance <= 0)
    return err("This invoice is already fully paid.", "هذه الفاتورة مدفوعة بالكامل من قبل.");
  if (round2(amount) > round2(balance))
    return err(
      `Overpayment is not allowed. The remaining balance is $${balance.toFixed(2)}.`,
      `الدفع الزائد غير مسموح. الرصيد المتبقي $${balance.toFixed(2)}.`,
    );
  return null;
}

export interface InvoiceDraft {
  studentId: string;
  address: string;
  date: string;
  requiredDate: string;
  lines: InvoiceLine[];
  discount: number;
}

export function validateInvoice(d: InvoiceDraft): string[] {
  const errors: string[] = [];
  if (!d.studentId) errors.push(err("Choose a student.", "اختر طالباً."));
  if (!d.address.trim()) errors.push(err("Address is required.", "العنوان مطلوب."));
  if (!d.date) errors.push(err("Invoice date is required.", "تاريخ الفاتورة مطلوب."));
  if (d.requiredDate && d.date && d.requiredDate < d.date)
    errors.push(
      err(
        "Required date cannot be before the invoice date.",
        "لا يمكن أن يكون تاريخ الاستحقاق قبل تاريخ الفاتورة.",
      ),
    );
  const lines = d.lines.filter((l) => l.description.trim() || l.serviceId);
  if (lines.length === 0)
    errors.push(err("Add at least one invoice line.", "أضف بند فاتورة واحداً على الأقل."));
  lines.forEach((l, i) => {
    if (!(l.quantity > 0))
      errors.push(
        err(
          `Line ${i + 1}: quantity must be more than 0.`,
          `البند ${i + 1}: يجب أن تكون الكمية أكبر من 0.`,
        ),
      );
    if (!(l.unitPrice >= 0))
      errors.push(
        err(
          `Line ${i + 1}: unit price cannot be negative.`,
          `البند ${i + 1}: لا يمكن أن يكون سعر الوحدة سالباً.`,
        ),
      );
    if (!(l.taxPct >= 0 && l.taxPct <= 100))
      errors.push(
        err(
          `Line ${i + 1}: tax % must be 0–100.`,
          `البند ${i + 1}: يجب أن تكون الضريبة % بين 0 و100.`,
        ),
      );
  });
  const t = invoiceTotals({ lines, discount: d.discount });
  if (d.discount < 0)
    errors.push(err("Discount cannot be negative.", "لا يمكن أن يكون الخصم سالباً."));
  if (d.discount > t.subTotal + t.tax)
    errors.push(
      err(
        "Discount cannot be more than the invoice amount.",
        "لا يمكن أن يكون الخصم أكثر من مبلغ الفاتورة.",
      ),
    );
  if (lines.length > 0 && t.total <= 0)
    errors.push(
      err("Invoice total must be more than $0.", "يجب أن يكون مجموع الفاتورة أكثر من $0."),
    );
  return errors;
}

/**
 * Next sequential number, e.g. INV-0005. `floor` is the highest number ever
 * issued for this prefix (kept in AppState.counters), so a number is never
 * reused after the latest record is deleted.
 */
export function nextNumber(prefix: string, existing: string[], width = 4, floor = 0): string {
  const max = existing.reduce(
    (m, n) => {
      const v = parseInt(n.replace(`${prefix}-`, ""), 10);
      return Number.isFinite(v) && v > m ? v : m;
    },
    Math.max(0, Number(floor) || 0),
  );
  return `${prefix}-${String(max + 1).padStart(width, "0")}`;
}

export function numberValue(prefix: string, value: string): number {
  const v = parseInt(value.replace(`${prefix}-`, ""), 10);
  return Number.isFinite(v) ? v : 0;
}

/**
 * Issues the next number for `prefix` and returns the updated counters. Use it
 * inside `update()` so the counter and the new record are saved together.
 */
export function issueNumber(
  counters: Record<string, number> | undefined,
  prefix: string,
  existing: string[],
  width = 4,
): { number: string; counters: Record<string, number> } {
  const current = counters ?? {};
  const number = nextNumber(prefix, existing, width, current[prefix] ?? 0);
  return { number, counters: { ...current, [prefix]: numberValue(prefix, number) } };
}

export function countStatuses(entries: Record<string, AttendanceStatus>) {
  const c = { Present: 0, Absent: 0, Late: 0, Excused: 0 };
  Object.values(entries).forEach((s) => (c[s] += 1));
  return c;
}

/**
 * Cumulative attendance % for one student across attendance records.
 * Present and Late count as attended; approved Excused absences are excluded
 * from the denominator. Returns null when no countable days are recorded.
 */
export function attendancePercentage(
  records: { entries: Record<string, AttendanceStatus> }[],
  studentId: string,
): number | null {
  let attended = 0;
  let total = 0;
  for (const record of records) {
    const status = record.entries[studentId];
    if (!status) continue;
    if (status === "Excused") continue;
    total += 1;
    if (status === "Present" || status === "Late") attended += 1;
  }
  if (total === 0) return null;
  return Math.round((attended / total) * 100);
}

/**
 * Employees whose role is a teacher (English "teacher" or Somali "macallin").
 * Registered teachers appear in the timetable picker and staff attendance.
 */
export function isTeacherEmployee(employee: { role: string }): boolean {
  return /teacher|macallin/i.test(employee.role);
}

export function accountBalance(account: BankAccount, txns: BankTxn[]): number {
  let b = account.openingBalance;
  for (const t of txns) {
    if (t.type === "Deposit" && t.accountId === account.id) b += t.amount;
    if (t.type === "Withdrawal" && t.accountId === account.id) b -= t.amount;
    if (t.type === "Transfer") {
      if (t.accountId === account.id) b -= t.amount;
      if (t.toAccountId === account.id) b += t.amount;
    }
  }
  return round2(b);
}

/** One row of the money ledger. */
export interface LedgerEntry {
  id: string;
  date: string;
  kind:
    | "Payment in"
    | "Salary paid"
    | "Expense paid from bank"
    | "Bank deposit"
    | "Bank withdrawal"
    | "Bank transfer";
  description: string;
  /** Money in (+) or out (−). For internal bank movements this is the amount
   *  moved, signed for information only. */
  amount: number;
  /** True for money merely moved between cash and bank. These are listed but are
   *  NOT counted as income or expense, otherwise the same money would be
   *  counted twice (e.g. a payment and the deposit of that payment). */
  internal: boolean;
}

export interface LedgerSummary {
  entries: LedgerEntry[];
  moneyIn: number;
  moneyOut: number;
  net: number;
}

/**
 * Every money movement in one chronological list (newest first).
 *
 * Income = payments received. Expenses = salaries paid + bank withdrawals that
 * were marked as an expense. Bank deposits, ordinary withdrawals and transfers
 * only move money between cash and bank, so they are shown but excluded from the
 * totals. Purchase orders are a promise to buy, not a payment, so they are left out.
 */
export function buildLedger(s: {
  payments: Payment[];
  invoices: Invoice[];
  students: Student[];
  bankTxns: BankTxn[];
  bankAccounts: BankAccount[];
  payrollRecords: {
    id: string;
    employeeId: string;
    month: string;
    amount: number;
    paidOn: string;
    note: string;
  }[];
  employees: { id: string; fullName: string }[];
}): LedgerSummary {
  const entries: LedgerEntry[] = [];
  for (const p of s.payments) {
    const inv = s.invoices.find((i) => i.id === p.invoiceId);
    const st = inv ? s.students.find((x) => x.id === inv.studentId) : undefined;
    entries.push({
      id: `pay-${p.id}`,
      date: p.date,
      kind: "Payment in",
      description: `${p.number}${inv ? ` · ${inv.number}` : ""}${st ? ` · ${st.fullName}` : ""} · ${p.method}`,
      amount: round2(p.amount),
      internal: false,
    });
  }
  for (const t of s.bankTxns) {
    const acc = s.bankAccounts.find((a) => a.id === t.accountId);
    const note = t.note ? ` · ${t.note}` : "";
    if (t.type === "Deposit") {
      entries.push({
        id: `bnk-${t.id}`,
        date: t.date,
        kind: "Bank deposit",
        description: `Deposit to ${acc?.name ?? "bank"}${note}`,
        amount: round2(t.amount),
        internal: true,
      });
    } else if (t.type === "Withdrawal") {
      const expense = t.isExpense === true;
      entries.push({
        id: `bnk-${t.id}`,
        date: t.date,
        kind: expense ? "Expense paid from bank" : "Bank withdrawal",
        description: `${expense ? "Expense from" : "Withdrawal from"} ${acc?.name ?? "bank"}${note}`,
        amount: round2(-t.amount),
        internal: !expense,
      });
    } else {
      const to = s.bankAccounts.find((a) => a.id === t.toAccountId);
      entries.push({
        id: `bnk-${t.id}`,
        date: t.date,
        kind: "Bank transfer",
        description: `Transfer ${acc?.name ?? "bank"} → ${to?.name ?? "another account"}${note}`,
        amount: round2(-t.amount),
        internal: true,
      });
    }
  }
  for (const r of s.payrollRecords) {
    const emp = s.employees.find((e) => e.id === r.employeeId);
    entries.push({
      id: `sal-${r.id}`,
      date: r.paidOn,
      kind: "Salary paid",
      description: `Salary ${r.month} · ${emp?.fullName ?? "Unknown staff"}${r.note ? ` · ${r.note}` : ""}`,
      amount: round2(-r.amount),
      internal: false,
    });
  }
  entries.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const counted = entries.filter((e) => !e.internal);
  const moneyIn = round2(counted.filter((e) => e.amount > 0).reduce((a, e) => a + e.amount, 0));
  const moneyOut = round2(-counted.filter((e) => e.amount < 0).reduce((a, e) => a + e.amount, 0));
  return { entries, moneyIn, moneyOut, net: round2(moneyIn - moneyOut) };
}

export interface ProfitAndLoss {
  income: number;
  salariesPaid: number;
  bankExpenses: number;
  expenses: number;
  net: number;
}

/** Simple profit & loss from recorded movements only. Income is payments
 *  collected; expenses are salaries paid plus bank withdrawals marked as an
 *  expense. Deposits and plain withdrawals/transfers are not income or expense. */
export function profitAndLoss(
  payments: Payment[],
  payroll: { amount: number }[],
  bankTxns: BankTxn[],
): ProfitAndLoss {
  const income = round2(payments.reduce((a, p) => a + p.amount, 0));
  const salariesPaid = round2(payroll.reduce((a, r) => a + r.amount, 0));
  const bankExpenses = round2(
    bankTxns
      .filter((t) => t.type === "Withdrawal" && t.isExpense === true)
      .reduce((a, t) => a + t.amount, 0),
  );
  const expenses = round2(salariesPaid + bankExpenses);
  return { income, salariesPaid, bankExpenses, expenses, net: round2(income - expenses) };
}

/** Bank balance of every account if `removeId` were deleted. Used to refuse a
 *  deletion that would leave an account with a negative balance. */
export function balancesWithout(
  accounts: BankAccount[],
  txns: BankTxn[],
  removeId: string,
): { account: BankAccount; balance: number }[] {
  const rest = txns.filter((t) => t.id !== removeId);
  return accounts.map((account) => ({ account, balance: accountBalance(account, rest) }));
}

/** Returns an error message, or null when an existing payment may be changed to `amount`. */
export function validatePaymentEdit(
  amount: number,
  invoiceTotal: number,
  paidByOthers: number,
): string | null {
  if (!Number.isFinite(amount) || amount <= 0)
    return err("Enter an amount greater than 0.", "أدخل مبلغاً أكبر من 0.");
  if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6)
    return err(
      "Amount can have at most 2 decimal places.",
      "يمكن أن يكون للمبلغ منزلتان عشريتان كحد أقصى.",
    );
  const room = round2(invoiceTotal - paidByOthers);
  if (round2(amount) > room)
    return err(
      `Overpayment is not allowed. The most this payment can be is $${room.toFixed(2)}.`,
      `الدفع الزائد غير مسموح. أقصى ما يمكن أن تكون هذه الدفعة $${room.toFixed(2)}.`,
    );
  return null;
}

/** An invoice that already has payments may not be edited below what was paid. */
export function validateInvoiceAgainstPayments(total: number, paid: number): string | null {
  if (paid > 0 && round2(total) < round2(paid)) {
    return err(
      `The new total ($${round2(total).toFixed(2)}) is less than the $${round2(paid).toFixed(2)} already paid on this invoice.`,
      `المجموع الجديد ($${round2(total).toFixed(2)}) أقل من $${round2(paid).toFixed(2)} المدفوع من قبل في هذه الفاتورة.`,
    );
  }
  return null;
}

/**
 * Students who already have an invoice for the same service in the same month.
 * Batch invoicing skips them so running the same batch twice (double click,
 * second device) cannot invoice a student twice.
 */
export function alreadyInvoiced(
  invoices: Invoice[],
  serviceId: string,
  date: string,
  studentIds: string[],
): Set<string> {
  const month = date.slice(0, 7);
  const wanted = new Set(studentIds);
  const hit = new Set<string>();
  for (const inv of invoices) {
    if (!wanted.has(inv.studentId) || inv.date.slice(0, 7) !== month) continue;
    if (inv.lines.some((l) => l.serviceId === serviceId)) hit.add(inv.studentId);
  }
  return hit;
}

/**
 * Students who already have an invoice for ANY of the given services in the
 * same month. A combined invoice carries two service ids, so the batch must
 * skip a student charged for either one — otherwise running the combined
 * batch after a single-service batch would double-charge them.
 */
export function alreadyInvoicedAny(
  invoices: Invoice[],
  serviceIds: string[],
  date: string,
  studentIds: string[],
): Set<string> {
  const hit = new Set<string>();
  for (const serviceId of serviceIds) {
    for (const id of alreadyInvoiced(invoices, serviceId, date, studentIds)) {
      hit.add(id);
    }
  }
  return hit;
}

export function grade(pct: number): string {
  if (pct >= 90) return "A";
  if (pct >= 80) return "B";
  if (pct >= 70) return "C";
  if (pct >= 60) return "D";
  if (pct >= 50) return "E";
  return "F";
}
