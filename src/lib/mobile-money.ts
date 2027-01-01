/**
 * Phase 20 pure logic: school mobile-money SMS reconciliation.
 *
 * The school's Zaad / eDahab / EVC Plus number receives fee payments and the
 * operator sends an SMS for each one. The admin pastes those SMS here; this
 * module parses them and matches incoming money to open student invoices by
 * guardian phone, amount and reference. Only an unambiguous exact match is
 * auto-applied — anything else waits for the admin to confirm. No React, no
 * database: unit-tested in src/test/mobile-money.test.ts, enforced again
 * server-side in backend.server.ts.
 */
import { round2, summarizeInvoice } from "./school";
import type { Invoice, Payment, PaymentMethod, Student } from "./types";

export type MobileMoneyProvider = "zaad" | "edahab" | "evc" | "unknown";
export type MobileMoneyDirection = "in" | "out" | "unknown";
export type MobileMoneyCurrency = "USD" | "SLSH";

export interface ParsedMobileMoneySms {
  provider: MobileMoneyProvider;
  direction: MobileMoneyDirection;
  amount: number | null;
  currency: MobileMoneyCurrency;
  /** Balance of the school number after the transaction, when the SMS says. */
  balanceAfter: number | null;
  /** The other party (payer when direction is "in"), normalised 252XXXXXXXXX. */
  counterpartyPhone: string | null;
  counterpartyName: string;
  /** Operator transaction reference (tixraac / ref), when present. */
  reference: string;
  /** Invoice number mentioned in the SMS (e.g. INV-0012), when present. */
  invoiceRef: string;
  /** yyyy-mm-dd when the SMS carries a date. */
  date: string | null;
  raw: string;
  /** Stable key so pasting the same SMS twice never double-counts. */
  dedupeKey: string;
}

export const PROVIDER_LABEL: Record<MobileMoneyProvider, string> = {
  zaad: "Zaad",
  edahab: "eDahab",
  evc: "EVC Plus",
  unknown: "Mobile money",
};

export function providerPaymentMethod(provider: MobileMoneyProvider): PaymentMethod {
  if (provider === "zaad") return "Zaad";
  if (provider === "edahab") return "E-Dahab";
  // EVC Plus is deliberately not a payment method in this build
  // (see student-sort.test.ts); its payments record as "Others".
  return "Others";
}

/** "063 784 1449" / "+252637841449" / "637841449" -> "252637841449". */
export function normalizePhone(value: string | null | undefined): string | null {
  const digits = (value ?? "").replace(/\D/g, "");
  if (!digits) return null;
  let national = digits;
  if (national.startsWith("252")) national = national.slice(3);
  if (national.startsWith("0")) national = national.slice(1);
  // Somali mobile numbers are 9 digits starting 6, 7 or 9.
  if (!/^[679]\d{8}$/.test(national)) return null;
  return `252${national}`;
}

function detectProvider(text: string): MobileMoneyProvider {
  const t = text.toLowerCase();
  if (/e-?dahab|edahab/.test(t)) return "edahab";
  if (/evc\s*plus|evcplus|hormuud/.test(t)) return "evc";
  if (/zaad|telesom/.test(t)) return "zaad";
  return "unknown";
}

const IN_PATTERNS = [
  /\bka heshay\b/i,
  /\bheshay\b/i,
  /\bhelay\b/i,
  /\blaguu soo diray\b/i,
  /\breceived\b/i,
  /\bcredited\b/i,
  /\bsoo gashay\b/i,
];
const OUT_PATTERNS = [
  /\bu dirtay\b/i,
  /\bdirtay\b/i,
  /\bbixisay\b/i,
  /\bsent\b/i,
  /\bpaid to\b/i,
  /\bdebited\b/i,
  /\bka baxday\b/i,
];

function detectDirection(text: string): MobileMoneyDirection {
  // Whichever verb appears first decides — an SMS can mention both
  // ("lacag aad dirtay ... haraagaagu waa ...").
  let inAt = Infinity;
  let outAt = Infinity;
  for (const re of IN_PATTERNS) {
    const m = text.match(re);
    if (m?.index !== undefined) inAt = Math.min(inAt, m.index);
  }
  for (const re of OUT_PATTERNS) {
    const m = text.match(re);
    if (m?.index !== undefined) outAt = Math.min(outAt, m.index);
  }
  if (inAt === Infinity && outAt === Infinity) return "unknown";
  return inAt < outAt ? "in" : "out";
}

interface AmountHit {
  value: number;
  currency: MobileMoneyCurrency;
  index: number;
  end: number;
}

function amountHits(text: string): AmountHit[] {
  const hits: AmountHit[] = [];
  const patterns: { re: RegExp; currency: MobileMoneyCurrency }[] = [
    { re: /\$\s?([\d][\d,]*(?:\.\d{1,2})?)/g, currency: "USD" },
    { re: /([\d][\d,]*(?:\.\d{1,2})?)\s*(?:USD|dollar)/gi, currency: "USD" },
    { re: /([\d][\d,]*(?:\.\d{1,2})?)\s*(?:SLSH|SL\.?\s?SH|shilling)/gi, currency: "SLSH" },
    { re: /(?:SLSH|SL\.?\s?SH)\s?([\d][\d,]*(?:\.\d{1,2})?)/gi, currency: "SLSH" },
  ];
  for (const { re, currency } of patterns) {
    for (const m of text.matchAll(re)) {
      const value = round2(parseFloat(m[1]!.replace(/,/g, "")));
      if (!(value > 0)) continue;
      hits.push({ value, currency, index: m.index!, end: m.index! + m[0].length });
    }
  }
  // De-duplicate overlapping hits ("$15 USD" matches two patterns).
  hits.sort((a, b) => a.index - b.index);
  return hits.filter(
    (h, i) => i === 0 || h.index >= hits[i - 1]!.end || h.value !== hits[i - 1]!.value,
  );
}

/** Amount that follows a label word ("haraagaagu waa $40", "khidmad $0.1"). */
function labelledAmount(text: string, labels: RegExp): AmountHit | null {
  const m = text.match(labels);
  if (!m || m.index === undefined) return null;
  const from = m.index + m[0].length;
  return (
    amountHits(text.slice(from, from + 40)).map((h) => ({
      ...h,
      index: h.index + from,
      end: h.end + from,
    }))[0] ?? null
  );
}

function parseDate(text: string): string | null {
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/);
  if (dmy) {
    const d = dmy[1]!.padStart(2, "0");
    const mo = dmy[2]!.padStart(2, "0");
    if (Number(mo) >= 1 && Number(mo) <= 12 && Number(d) >= 1 && Number(d) <= 31)
      return `${dmy[3]}-${mo}-${d}`;
  }
  const months: Record<string, string> = {
    jan: "01",
    feb: "02",
    mar: "03",
    apr: "04",
    may: "05",
    jun: "06",
    jul: "07",
    aug: "08",
    sep: "09",
    oct: "10",
    nov: "11",
    dec: "12",
  };
  const named = text.match(
    /\b(\d{1,2})[ -](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[ -](\d{4})\b/i,
  );
  if (named)
    return `${named[3]}-${months[named[2]!.slice(0, 3).toLowerCase()]}-${named[1]!.padStart(2, "0")}`;
  return null;
}

function simpleHash(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + text.charCodeAt(i), 31) >>> 0;
  }
  return `${h1.toString(16)}${h2.toString(16)}`;
}

/** Parse one SMS. Returns null when it carries no money amount at all. */
export function parseMobileMoneySms(rawInput: string): ParsedMobileMoneySms | null {
  const raw = rawInput.trim().replace(/\s+/g, " ");
  if (!raw) return null;

  const balanceHit = labelledAmount(raw, /haraaga(?:agu|aga|a)?(?:\s+waa)?|balance(?:\s+is)?/i);
  const feeHit = labelledAmount(raw, /khidmad\w*|fee/i);
  const excluded = [balanceHit, feeHit].filter(Boolean) as AmountHit[];
  const hits = amountHits(raw).filter(
    (h) => !excluded.some((e) => h.index < e.end && e.index < h.end),
  );
  if (!hits.length) return null;
  // The transaction amount is the first money figure that is not the
  // balance or the fee.
  const amountHit = hits[0]!;

  const phoneMatch = raw.match(/(?:\+?252|0)?[679]\d{8}\b/);
  const counterpartyPhone = phoneMatch ? normalizePhone(phoneMatch[0]) : null;

  let counterpartyName = "";
  if (phoneMatch?.index !== undefined) {
    const after = raw.slice(phoneMatch.index + phoneMatch[0].length);
    const nameMatch = after.match(
      /^\s*[-–]?\s*([A-Za-z][A-Za-z' ]{2,40}?)(?:\.|,| Haraaga| Taariikh| Tixraac|$)/,
    );
    if (nameMatch && !/haraaga|taariikh|tixraac/i.test(nameMatch[1]!))
      counterpartyName = nameMatch[1]!.trim();
  }

  const refMatch = raw.match(
    /(?:tixraac\w*|reference|ref|trx\s?id|transaction\s?id)[:#\s]*([A-Za-z0-9][A-Za-z0-9-]{2,})/i,
  );
  const invoiceMatch = raw.match(/\bINV-?\d{3,}\b/i);
  const provider = detectProvider(raw);
  const reference = refMatch?.[1] ?? "";

  return {
    provider,
    direction: detectDirection(raw),
    amount: amountHit.value,
    currency: amountHit.currency,
    balanceAfter: balanceHit?.value ?? null,
    counterpartyPhone,
    counterpartyName,
    reference,
    invoiceRef: invoiceMatch ? invoiceMatch[0].toUpperCase().replace(/^INV(\d)/, "INV-$1") : "",
    date: parseDate(raw),
    raw,
    dedupeKey: reference
      ? `${provider}:ref:${reference.toLowerCase()}`
      : `${provider}:sms:${simpleHash(raw.toLowerCase())}`,
  };
}

/**
 * Split a paste (one SMS or many) into individual messages. Blank lines
 * separate messages; without them, a new "[Zaad Service]"-style header or a
 * line that is a complete SMS on its own starts a new one.
 */
export function splitSmsPaste(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const chunks = trimmed
    .split(/\n\s*\n/)
    .map((c) => c.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const chunk of chunks) {
    const headerSplit = chunk
      .split(/\n(?=\s*\[(?:zaad|e-?dahab|evc))/i)
      .map((c) => c.trim())
      .filter(Boolean);
    for (const part of headerSplit) {
      const lines = part
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const eachLineIsSms = lines.length > 1 && lines.every((l) => parseMobileMoneySms(l) !== null);
      if (eachLineIsSms) out.push(...lines);
      else out.push(part);
    }
  }
  return out;
}

export function parseSmsPaste(text: string): ParsedMobileMoneySms[] {
  return splitSmsPaste(text)
    .map(parseMobileMoneySms)
    .filter((p): p is ParsedMobileMoneySms => p !== null);
}

/* -------------------------------- matching -------------------------------- */

export interface MatchCandidate {
  invoiceId: string;
  invoiceNumber: string;
  studentId: string;
  studentName: string;
  balance: number;
  /** Why this invoice is a candidate: phone / reference / amount. */
  reasons: string[];
}

export type MatchStatus = "auto" | "needs_confirm" | "unmatched";

export interface MatchResult {
  status: MatchStatus;
  invoiceId: string | null;
  candidates: MatchCandidate[];
  reason: string;
}

interface OpenInvoice {
  invoice: Invoice;
  student: Student | undefined;
  balance: number;
}

function openInvoices(
  students: Student[],
  invoices: Invoice[],
  payments: Payment[],
): OpenInvoice[] {
  const byId = new Map(students.map((s) => [s.id, s]));
  return invoices
    .map((invoice) => ({
      invoice,
      student: byId.get(invoice.studentId),
      balance: summarizeInvoice(invoice, payments).balance,
    }))
    .filter((o) => o.balance > 0);
}

/**
 * Match one incoming SMS to open invoices.
 * Auto-apply only when it cannot be wrong: a referenced invoice, or the
 * payer's phone leads to exactly one open invoice for exactly the amount
 * received. Partial payments, siblings sharing a phone, SLSH amounts and
 * amount-only guesses all wait for the admin.
 */
/** Phase 22: a payer phone the system has learned belongs to a student
 *  (their guardian). Learned from a matched/confirmed payment; one phone
 *  can be learned for several siblings. */
export interface LearnedGuardian {
  phone: string;
  studentId: string;
  guardianName?: string;
}

/** Phase 22: an outgoing recipient number the admin has categorized once
 *  (e.g. this number is the rent / electricity / a teacher's salary). */
export interface LearnedRecipient {
  phone: string;
  category: ExpenseCategory;
  employeeId?: string | null;
}

export function matchMobileMoneySms(
  txn: Pick<
    ParsedMobileMoneySms,
    "direction" | "amount" | "currency" | "counterpartyPhone" | "reference" | "invoiceRef" | "raw"
  >,
  students: Student[],
  invoices: Invoice[],
  payments: Payment[],
  learnedGuardians: LearnedGuardian[] = [],
): MatchResult {
  if (txn.direction !== "in" || !txn.amount)
    return { status: "unmatched", invoiceId: null, candidates: [], reason: "not-incoming" };

  const open = openInvoices(students, invoices, payments);
  const amount = round2(txn.amount);
  const phone = txn.counterpartyPhone;
  const refText = `${txn.invoiceRef} ${txn.reference} ${txn.raw}`.toLowerCase();

  const learnedStudentIds = new Set(
    learnedGuardians
      .filter((g) => phone && normalizePhone(g.phone) === phone)
      .map((g) => g.studentId),
  );
  const scored = open.map((o) => {
    const reasons: string[] = [];
    const studentPhone = normalizePhone(o.student?.phone);
    if (phone && studentPhone === phone) reasons.push("phone");
    if (learnedStudentIds.has(o.invoice.studentId)) reasons.push("learned-guardian");
    const number = (o.invoice.number ?? "").toLowerCase();
    const admission = (o.student?.admissionNo ?? "").toLowerCase();
    if (
      (number && refText.includes(number)) ||
      (o.invoice.reference && refText.includes(o.invoice.reference.toLowerCase())) ||
      (admission && admission.length >= 3 && refText.includes(admission))
    )
      reasons.push("reference");
    if (txn.currency === "USD" && round2(o.balance) === amount) reasons.push("amount");
    return { ...o, reasons };
  });

  const toCandidate = (o: (typeof scored)[number]): MatchCandidate => ({
    invoiceId: o.invoice.id,
    invoiceNumber: o.invoice.number,
    studentId: o.invoice.studentId,
    studentName: o.student?.fullName ?? "",
    balance: o.balance,
    reasons: o.reasons,
  });

  const byReference = scored.filter((o) => o.reasons.includes("reference"));
  const byPhone = scored.filter((o) => o.reasons.includes("phone"));
  const byLearned = scored.filter((o) => o.reasons.includes("learned-guardian"));
  const rank = (o: (typeof scored)[number]) =>
    o.reasons.includes("reference")
      ? 0
      : o.reasons.includes("learned-guardian")
        ? 1
        : o.reasons.includes("phone")
          ? 2
          : 3;
  const relevant = scored.filter((o) => o.reasons.length > 0).sort((a, b) => rank(a) - rank(b));
  const candidates = relevant.map(toCandidate);

  if (txn.currency !== "USD") {
    // Invoices are in USD; never guess an exchange rate.
    return {
      status: candidates.length ? "needs_confirm" : "unmatched",
      invoiceId: null,
      candidates,
      reason: "slsh-amount",
    };
  }

  if (byReference.length === 1 && amount <= round2(byReference[0]!.balance)) {
    return {
      status: "auto",
      invoiceId: byReference[0]!.invoice.id,
      candidates,
      reason: "reference",
    };
  }

  // Learned guardian: the payer number is known to belong to this
  // student/these siblings. Auto-pay when it cannot land on the wrong
  // child: one open invoice among the learned students (partial counts —
  // the money is theirs), or exactly one learned invoice for exactly
  // this amount. Two siblings both owing $15 stays for the admin.
  if (byLearned.length === 1 && amount <= round2(byLearned[0]!.balance)) {
    return {
      status: "auto",
      invoiceId: byLearned[0]!.invoice.id,
      candidates,
      reason: "learned-guardian",
    };
  }
  const learnedExact = byLearned.filter((o) => round2(o.balance) === amount);
  if (byLearned.length > 1 && learnedExact.length === 1) {
    return {
      status: "auto",
      invoiceId: learnedExact[0]!.invoice.id,
      candidates,
      reason: "learned-guardian",
    };
  }

  if (byPhone.length === 1 && round2(byPhone[0]!.balance) === amount) {
    return {
      status: "auto",
      invoiceId: byPhone[0]!.invoice.id,
      candidates,
      reason: "phone-amount",
    };
  }

  if (byPhone.length > 0 || byReference.length > 0 || byLearned.length > 0) {
    const first = byLearned[0] ?? byPhone[0] ?? byReference[0];
    const reason =
      byLearned.length > 1 || byPhone.length > 1
        ? "several-open-invoices"
        : amount > round2(first!.balance)
          ? "overpayment"
          : "partial-payment";
    return { status: "needs_confirm", invoiceId: null, candidates, reason };
  }

  const byAmountOnly = scored.filter((o) => o.reasons.includes("amount"));
  if (byAmountOnly.length > 0)
    return {
      status: "needs_confirm",
      invoiceId: null,
      candidates: byAmountOnly.map(toCandidate),
      reason: "amount-only",
    };

  return { status: "unmatched", invoiceId: null, candidates: [], reason: "no-match" };
}

/* --------------------------------- summary --------------------------------- */

export interface MobileMoneySummary {
  receivedUsd: number;
  sentUsd: number;
  receivedSlsh: number;
  sentSlsh: number;
  matchedCount: number;
  pendingCount: number;
  unmatchedCount: number;
  /** Latest known balance of the school number, per provider. */
  latestBalance: Partial<Record<MobileMoneyProvider, number>>;
}

export function summarizeMobileMoney(
  rows: {
    provider: MobileMoneyProvider;
    direction: MobileMoneyDirection;
    amount: number | null;
    currency: MobileMoneyCurrency;
    balanceAfter: number | null;
    status: string;
    createdAt: string;
    scope?: MoneyScope;
  }[],
): MobileMoneySummary {
  const sum: MobileMoneySummary = {
    receivedUsd: 0,
    sentUsd: 0,
    receivedSlsh: 0,
    sentSlsh: 0,
    matchedCount: 0,
    pendingCount: 0,
    unmatchedCount: 0,
    latestBalance: {},
  };
  // Phase 30: totals count school money only. Rows from before Phase 30
  // carry no scope in unit fixtures; server rows always do.
  rows = rows.filter((r) => (r.scope ?? "school") === "school");
  const newestFirst = [...rows].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const row of newestFirst) {
    if (row.balanceAfter !== null && sum.latestBalance[row.provider] === undefined)
      sum.latestBalance[row.provider] = row.balanceAfter;
  }
  for (const row of rows) {
    const amount = row.amount ?? 0;
    if (row.direction === "in") {
      if (row.currency === "USD") sum.receivedUsd = round2(sum.receivedUsd + amount);
      else sum.receivedSlsh = round2(sum.receivedSlsh + amount);
    } else if (row.direction === "out") {
      if (row.currency === "USD") sum.sentUsd = round2(sum.sentUsd + amount);
      else sum.sentSlsh = round2(sum.sentSlsh + amount);
    }
    if (row.status === "matched") sum.matchedCount++;
    else if (row.status === "needs_confirm") sum.pendingCount++;
    else if (row.status === "unmatched") sum.unmatchedCount++;
  }
  return sum;
}

/* ---------------- Phase 21: outgoing money, salary tick, reports -------- */

export type ExpenseCategory =
  "salary" | "rent" | "electricity" | "water" | "internet" | "transport" | "other";
export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  "salary",
  "rent",
  "electricity",
  "water",
  "internet",
  "transport",
  "other",
];
export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  salary: "Salary",
  rent: "Rent",
  electricity: "Electricity",
  water: "Water",
  internet: "Internet",
  transport: "Transport",
  other: "Other expense",
};

const CATEGORY_KEYWORDS: [ExpenseCategory, RegExp][] = [
  ["salary", /\bmushahar\w*|\bsalary\b|\bpayroll\b/i],
  ["rent", /\bkiro\b|\bkirada\b|\brent\b/i],
  ["electricity", /\bkoron\w*|\belectric\w*|\bnal\b/i],
  ["water", /\bbiyo\b|\bbiyaha\b|\bwater\b/i],
  ["internet", /\binternet\b|\bwifi\b|\bdata\b/i],
  ["transport", /\bgaadiid\w*|\bbas\b|\bbus\b|\btransport\w*|\bshidaal\b|\bfuel\b/i],
];

/** Guess an outgoing SMS's category from its words; null = admin chooses. */
export function suggestExpenseCategory(raw: string): ExpenseCategory | null {
  for (const [category, re] of CATEGORY_KEYWORDS) if (re.test(raw)) return category;
  return null;
}

export interface SalaryMatch {
  status: "auto" | "needs_confirm" | "unmatched";
  employeeId: string | null;
  candidates: { employeeId: string; fullName: string; salary: number; reasons: string[] }[];
  reason: string;
}

/**
 * Match an outgoing SMS to a teacher/staff salary. Auto-tick only when the
 * recipient phone is exactly one employee's AND the amount equals their
 * monthly salary AND no payroll record exists for that month yet.
 */
export function matchSalarySms(
  txn: Pick<
    ParsedMobileMoneySms,
    "direction" | "amount" | "currency" | "counterpartyPhone" | "date"
  >,
  employees: { id: string; fullName: string; phone: string; salary: number }[],
  payrollRecords: { employeeId: string; month: string }[],
  month: string,
  learnedEmployeeId?: string | null,
): SalaryMatch {
  if (txn.direction !== "out" || !txn.amount)
    return { status: "unmatched", employeeId: null, candidates: [], reason: "not-outgoing" };
  const amount = round2(txn.amount);
  // Phase 22: a number learned as this teacher's salary number counts
  // even when it is not the phone on their staff record.
  const byPhone = employees.filter(
    (e) =>
      (txn.counterpartyPhone && normalizePhone(e.phone) === txn.counterpartyPhone) ||
      (learnedEmployeeId && e.id === learnedEmployeeId),
  );
  const candidates = byPhone.map((e) => ({
    employeeId: e.id,
    fullName: e.fullName,
    salary: e.salary,
    reasons: [
      learnedEmployeeId && e.id === learnedEmployeeId ? "learned-recipient" : "phone",
      ...(txn.currency === "USD" && round2(e.salary) === amount ? ["amount"] : []),
    ],
  }));
  if (!byPhone.length)
    return { status: "unmatched", employeeId: null, candidates: [], reason: "no-employee-phone" };
  if (txn.currency !== "USD")
    return { status: "needs_confirm", employeeId: null, candidates, reason: "slsh-amount" };
  if (byPhone.length > 1)
    return { status: "needs_confirm", employeeId: null, candidates, reason: "several-employees" };
  const emp = byPhone[0]!;
  if (round2(emp.salary) !== amount)
    return { status: "needs_confirm", employeeId: null, candidates, reason: "amount-differs" };
  if (payrollRecords.some((r) => r.employeeId === emp.id && r.month === month))
    return { status: "needs_confirm", employeeId: null, candidates, reason: "already-recorded" };
  return { status: "auto", employeeId: emp.id, candidates, reason: "phone-salary" };
}

export interface ExpenseReportRow {
  category: ExpenseCategory | "uncategorized";
  count: number;
  totalUsd: number;
  totalSlsh: number;
}

/** Outgoing totals per category for one yyyy-mm month (ignored rows excluded). */
export function expenseReport(
  rows: {
    direction: MobileMoneyDirection;
    amount: number | null;
    currency: MobileMoneyCurrency;
    category: ExpenseCategory | null;
    status: string;
    date: string | null;
    createdAt: string;
    scope?: MoneyScope;
  }[],
  month: string,
): { rows: ExpenseReportRow[]; totalUsd: number; totalSlsh: number } {
  const byCat = new Map<string, ExpenseReportRow>();
  for (const row of rows) {
    if (row.direction !== "out" || row.status === "ignored") continue;
    if ((row.scope ?? "school") !== "school") continue;
    const when = row.date ?? row.createdAt.slice(0, 10);
    if (!when.startsWith(month)) continue;
    const key = row.category ?? "uncategorized";
    const entry = byCat.get(key) ?? {
      category: key as ExpenseReportRow["category"],
      count: 0,
      totalUsd: 0,
      totalSlsh: 0,
    };
    entry.count++;
    if (row.currency === "USD") entry.totalUsd = round2(entry.totalUsd + (row.amount ?? 0));
    else entry.totalSlsh = round2(entry.totalSlsh + (row.amount ?? 0));
    byCat.set(key, entry);
  }
  const order: (ExpenseCategory | "uncategorized")[] = [...EXPENSE_CATEGORIES, "uncategorized"];
  const list = order.filter((c) => byCat.has(c)).map((c) => byCat.get(c)!);
  return {
    rows: list,
    totalUsd: round2(list.reduce((a, r) => a + r.totalUsd, 0)),
    totalSlsh: round2(list.reduce((a, r) => a + r.totalSlsh, 0)),
  };
}

export interface DailySummary {
  date: string;
  receivedUsd: number;
  sentUsd: number;
  receivedSlsh: number;
  sentSlsh: number;
  count: number;
  unmatchedCount: number;
  latestBalance: Partial<Record<MobileMoneyProvider, number>>;
}

/** One day's in/out for the evening summary (ignored rows excluded). */
export function dailySummary(
  rows: {
    provider: MobileMoneyProvider;
    direction: MobileMoneyDirection;
    amount: number | null;
    currency: MobileMoneyCurrency;
    balanceAfter: number | null;
    status: string;
    date: string | null;
    createdAt: string;
    scope?: MoneyScope;
  }[],
  date: string,
): DailySummary {
  const day = rows.filter(
    (r) =>
      r.status !== "ignored" &&
      (r.scope ?? "school") === "school" &&
      (r.date ?? r.createdAt.slice(0, 10)) === date,
  );
  const sum = summarizeMobileMoney(day);
  return {
    date,
    receivedUsd: sum.receivedUsd,
    sentUsd: sum.sentUsd,
    receivedSlsh: sum.receivedSlsh,
    sentSlsh: sum.sentSlsh,
    count: day.length,
    unmatchedCount: day.filter((r) => r.status === "unmatched" || r.status === "needs_confirm")
      .length,
    latestBalance: sum.latestBalance,
  };
}

/** Providers whose latest known balance is below the admin's threshold. */
export function lowBalanceAlerts(
  latestBalance: Partial<Record<MobileMoneyProvider, number>>,
  thresholdUsd: number | null,
): { provider: MobileMoneyProvider; balance: number; threshold: number }[] {
  if (!thresholdUsd || thresholdUsd <= 0) return [];
  return (Object.entries(latestBalance) as [MobileMoneyProvider, number][])
    .filter(([, balance]) => balance < thresholdUsd)
    .map(([provider, balance]) => ({ provider, balance, threshold: thresholdUsd }));
}

/** Incoming money still unmatched/needs-confirm older than `days` — warn. */
export function unmatchedWarnings<
  T extends { direction: MobileMoneyDirection; status: string; createdAt: string },
>(rows: T[], nowIso: string, days = 2): T[] {
  const cutoff = new Date(nowIso).getTime() - days * 86_400_000;
  return rows.filter(
    (r) =>
      r.direction === "in" &&
      (r.status === "unmatched" || r.status === "needs_confirm") &&
      new Date(r.createdAt).getTime() < cutoff,
  );
}

/**
 * Phase 22: category for an outgoing SMS. A recipient number the admin
 * has categorized before wins over keyword guessing — the landlord's
 * number is rent every month, whatever words the SMS carries.
 */
export function resolveExpenseCategory(
  raw: string,
  counterpartyPhone: string | null,
  learnedRecipients: LearnedRecipient[] = [],
): { category: ExpenseCategory | null; learned: LearnedRecipient | null } {
  const learned =
    learnedRecipients.find(
      (r) => counterpartyPhone && normalizePhone(r.phone) === counterpartyPhone,
    ) ?? null;
  if (learned) return { category: learned.category, learned };
  return { category: suggestExpenseCategory(raw), learned: null };
}

/* ------------- Phase 30: school vs personal, payees, reports ------------- */

/** Whose money is this? Only "school" counts in history/totals/reports. */
export type MoneyScope = "school" | "personal" | "undecided";
export const MONEY_SCOPES: MoneyScope[] = ["school", "personal", "undecided"];

/** A registered payee: rent landlord, electricity, water, internet… */
export interface RegisteredPayee {
  id: string;
  name: string;
  phone: string;
  category: ExpenseCategory;
  expectedAmount: number | null;
  dayOfMonth: number | null;
}

/** "Remember this number": future money from/to it auto-classifies. */
export interface ScopeRule {
  phone: string;
  scope: Exclude<MoneyScope, "undecided">;
  personName?: string;
}

export interface Classification {
  scope: MoneyScope;
  /** Category forced by a payee / learned recipient, when any. */
  category: ExpenseCategory | null;
  /** A notification must ask the manager: school or personal? */
  notify: boolean;
  /** Counterparty is already registered (guardian/teacher/payee/learned). */
  registered: boolean;
  personName: string;
  reason:
    | "auto-matched-payment"
    | "auto-salary"
    | "registered-payee"
    | "remembered-number"
    | "learned-recipient"
    | "registered-person"
    | "undecided";
}

/**
 * Decide school/personal for one transaction. Order matters:
 * a remembered "personal" number blocks auto-matching upstream (the caller
 * checks scopeRuleFor first); an exact auto-matched fee/salary is school by
 * definition; a registered payee is school + their category with no
 * notification; a remembered number keeps its scope; a learned outgoing
 * recipient was categorised by the admin before, so it is school.
 * Everything else is undecided and notifies — the manager answers
 * "Mid dugsi" or "Mid shaqsi" and it moves into (or out of) history.
 */
export function classifyTransaction(input: {
  direction: MobileMoneyDirection;
  counterpartyPhone: string | null;
  counterpartyName?: string;
  autoMatchedPayment?: boolean;
  autoSalary?: boolean;
  payees?: RegisteredPayee[];
  scopeRules?: ScopeRule[];
  learnedGuardians?: LearnedGuardian[];
  learnedRecipients?: LearnedRecipient[];
  /** Phones of people in the system: guardians, teachers/staff. */
  registeredPhones?: { phone: string; name: string }[];
}): Classification {
  const phone = input.counterpartyPhone ? normalizePhone(input.counterpartyPhone) : null;
  const same = (other: string | null | undefined) => !!phone && normalizePhone(other) === phone;
  const payee =
    input.direction === "out" ? (input.payees ?? []).find((p) => same(p.phone)) : undefined;
  const rule = (input.scopeRules ?? []).find((r) => same(r.phone));
  const guardian = (input.learnedGuardians ?? []).find((g) => same(g.phone));
  const recipient =
    input.direction === "out"
      ? (input.learnedRecipients ?? []).find((r) => same(r.phone))
      : undefined;
  const registeredPerson = (input.registeredPhones ?? []).find((r) => same(r.phone));
  const personName =
    payee?.name ||
    rule?.personName ||
    guardian?.guardianName ||
    registeredPerson?.name ||
    input.counterpartyName ||
    "";
  const registered = !!(payee || rule || guardian || recipient || registeredPerson);

  if (input.autoMatchedPayment)
    return {
      scope: "school",
      category: null,
      notify: false,
      registered: true,
      personName,
      reason: "auto-matched-payment",
    };
  if (input.autoSalary)
    return {
      scope: "school",
      category: "salary",
      notify: false,
      registered: true,
      personName,
      reason: "auto-salary",
    };
  if (payee)
    return {
      scope: "school",
      category: payee.category,
      notify: false,
      registered: true,
      personName,
      reason: "registered-payee",
    };
  if (rule)
    return {
      scope: rule.scope,
      category: recipient?.category ?? null,
      notify: false,
      registered: true,
      personName,
      reason: "remembered-number",
    };
  if (recipient)
    return {
      scope: "school",
      category: recipient.category,
      notify: false,
      registered: true,
      personName,
      reason: "learned-recipient",
    };
  return {
    scope: "undecided",
    category: null,
    notify: true,
    registered,
    personName,
    reason: registered ? "registered-person" : "undecided",
  };
}

/** The remembered scope for a number, if the manager chose "remember". */
export function scopeRuleFor(phone: string | null, rules: ScopeRule[] = []): ScopeRule | null {
  const normalized = phone ? normalizePhone(phone) : null;
  if (!normalized) return null;
  return rules.find((r) => normalizePhone(r.phone) === normalized) ?? null;
}

export type ReportPeriod = "daily" | "weekly" | "monthly";

export interface MoneyReport {
  period: ReportPeriod;
  /** Inclusive yyyy-mm-dd range. */
  from: string;
  to: string;
  receivedUsd: number;
  sentUsd: number;
  netUsd: number;
  receivedSlsh: number;
  sentSlsh: number;
  netSlsh: number;
  count: number;
  /** Incoming fee money (school scope). */
  feesUsd: number;
  feesSlsh: number;
  /** Outgoing by category, plus "uncategorized". */
  byCategory: ExpenseReportRow[];
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Daily = anchor day; weekly = Mon–Sun week containing anchor; monthly = its month. */
export function reportRange(period: ReportPeriod, anchorIso: string): { from: string; to: string } {
  const anchor = new Date(`${anchorIso.slice(0, 10)}T00:00:00Z`);
  if (period === "daily") return { from: isoDay(anchor), to: isoDay(anchor) };
  if (period === "monthly") {
    const from = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), 1));
    const to = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 0));
    return { from: isoDay(from), to: isoDay(to) };
  }
  const dow = (anchor.getUTCDay() + 6) % 7; // Monday = 0
  const from = new Date(anchor.getTime() - dow * 86_400_000);
  const to = new Date(from.getTime() + 6 * 86_400_000);
  return { from: isoDay(from), to: isoDay(to) };
}

export interface ReportableRow {
  direction: MobileMoneyDirection;
  amount: number | null;
  currency: MobileMoneyCurrency;
  category: ExpenseCategory | null;
  status: string;
  date: string | null;
  createdAt: string;
  scope?: MoneyScope;
}

/** School-only report for a day / week / month. Personal+undecided excluded. */
export function moneyReport(
  rows: ReportableRow[],
  period: ReportPeriod,
  anchorIso: string,
): MoneyReport {
  const { from, to } = reportRange(period, anchorIso);
  const inRange = rows.filter((r) => {
    if (r.status === "ignored" || (r.scope ?? "school") !== "school") return false;
    const when = r.date ?? r.createdAt.slice(0, 10);
    return when >= from && when <= to;
  });
  const report: MoneyReport = {
    period,
    from,
    to,
    receivedUsd: 0,
    sentUsd: 0,
    netUsd: 0,
    receivedSlsh: 0,
    sentSlsh: 0,
    netSlsh: 0,
    count: inRange.length,
    feesUsd: 0,
    feesSlsh: 0,
    byCategory: [],
  };
  const byCat = new Map<string, ExpenseReportRow>();
  for (const row of inRange) {
    const amount = row.amount ?? 0;
    if (row.direction === "in") {
      if (row.currency === "USD") {
        report.receivedUsd = round2(report.receivedUsd + amount);
        report.feesUsd = round2(report.feesUsd + amount);
      } else {
        report.receivedSlsh = round2(report.receivedSlsh + amount);
        report.feesSlsh = round2(report.feesSlsh + amount);
      }
    } else if (row.direction === "out") {
      if (row.currency === "USD") report.sentUsd = round2(report.sentUsd + amount);
      else report.sentSlsh = round2(report.sentSlsh + amount);
      const key = row.category ?? "uncategorized";
      const entry =
        byCat.get(key) ??
        ({ category: key, count: 0, totalUsd: 0, totalSlsh: 0 } as ExpenseReportRow);
      entry.count++;
      if (row.currency === "USD") entry.totalUsd = round2(entry.totalUsd + amount);
      else entry.totalSlsh = round2(entry.totalSlsh + amount);
      byCat.set(key, entry);
    }
  }
  report.netUsd = round2(report.receivedUsd - report.sentUsd);
  report.netSlsh = round2(report.receivedSlsh - report.sentSlsh);
  const order: (ExpenseCategory | "uncategorized")[] = [...EXPENSE_CATEGORIES, "uncategorized"];
  report.byCategory = order.filter((c) => byCat.has(c)).map((c) => byCat.get(c)!);
  return report;
}

/** CSV of one report (summary + category breakdown). */
export function moneyReportCsv(report: MoneyReport): string {
  const lines = [
    `MaamulTech mobile-money report,${report.period},${report.from},${report.to}`,
    "item,USD,SLSH,count",
    `received,${report.receivedUsd},${report.receivedSlsh},`,
    `sent,${report.sentUsd},${report.sentSlsh},`,
    `net,${report.netUsd},${report.netSlsh},${report.count}`,
    `fees received,${report.feesUsd},${report.feesSlsh},`,
    ...report.byCategory.map((r) => `${r.category},${r.totalUsd},${r.totalSlsh},${r.count}`),
  ];
  return lines.join("\n") + "\n";
}

/** Group undecided transactions by number for bulk classification. */
export function groupUndecidedByPhone<
  T extends {
    counterpartyPhone: string | null;
    amount: number | null;
    currency: MobileMoneyCurrency;
  },
>(rows: T[]): { phone: string; count: number; totalUsd: number; totalSlsh: number; rows: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const phone = normalizePhone(row.counterpartyPhone) ?? "unknown";
    groups.set(phone, [...(groups.get(phone) ?? []), row]);
  }
  return [...groups.entries()]
    .map(([phone, group]) => ({
      phone,
      count: group.length,
      totalUsd: round2(
        group.filter((r) => r.currency === "USD").reduce((a, r) => a + (r.amount ?? 0), 0),
      ),
      totalSlsh: round2(
        group.filter((r) => r.currency === "SLSH").reduce((a, r) => a + (r.amount ?? 0), 0),
      ),
      rows: group,
    }))
    .sort((a, b) => b.count - a.count);
}
