import { todayISO } from "./format";
import type { AppState, Sponsor, Student } from "./types";

/**
 * Sponsor finances (§9). All figures are computed from the stored records —
 * nothing is stored as a balance, so the numbers can never drift out of sync.
 *
 * Definitions (shown on the Sponsor Balances page):
 * - promised (per period) = sum over ACTIVE promises of amount × students.
 * - paid (total) = sponsor payments + invoice payments made by the sponsor.
 * - outstanding = promised − paid (floored at 0; the excess shows as credit).
 * - deposited = all deposits; used = the part of sponsor invoice payments drawn
 *   from the deposit; remaining credit = deposited − used.
 */

export function isPromiseActive(
  p: { startDate: string; endDate: string },
  asOf: string = todayISO(),
): boolean {
  return p.startDate <= asOf && asOf <= p.endDate;
}

/** Commitment of one promise per period: amount per student × students. */
export function promiseCommitment(p: { amount: number; studentIds: string[] }): number {
  return p.amount * p.studentIds.length;
}

export interface SponsorSummary {
  promised: number;
  paid: number;
  outstanding: number;
  credit: number;
  deposited: number;
  usedDeposit: number;
  remainingCredit: number;
}

export function sponsorSummary(
  s: AppState,
  sponsorId: string,
  asOf: string = todayISO(),
): SponsorSummary {
  const promised = s.sponsorPromises
    .filter((p) => p.sponsorId === sponsorId && isPromiseActive(p, asOf))
    .reduce((a, p) => a + promiseCommitment(p), 0);
  const directPaid = s.sponsorPayments
    .filter((p) => p.sponsorId === sponsorId)
    .reduce((a, p) => a + p.amount, 0);
  const invoicePaid = s.payments
    .filter((p) => p.sponsorId === sponsorId)
    .reduce((a, p) => a + p.amount, 0);
  const paid = directPaid + invoicePaid;
  const deposited = s.sponsorDeposits
    .filter((d) => d.sponsorId === sponsorId)
    .reduce((a, d) => a + d.amount, 0);
  const usedDeposit = s.payments
    .filter((p) => p.sponsorId === sponsorId)
    .reduce((a, p) => a + (p.fromDeposit ?? 0), 0);
  return {
    promised,
    paid,
    outstanding: Math.max(0, promised - paid),
    credit: Math.max(0, paid - promised),
    deposited,
    usedDeposit,
    remainingCredit: Math.max(0, deposited - usedDeposit),
  };
}

/** How much of a sponsor's deposit is still available to draw from. */
export function remainingDeposit(s: AppState, sponsorId: string): number {
  return sponsorSummary(s, sponsorId).remainingCredit;
}

/**
 * Split an invoice payment by a sponsor into the part drawn from the deposit
 * and the part paid directly (new money). The deposit is used first.
 */
export function splitDepositDraw(
  s: AppState,
  sponsorId: string,
  amount: number,
): { fromDeposit: number; direct: number } {
  const available = remainingDeposit(s, sponsorId);
  const fromDeposit = Math.min(amount, available);
  return { fromDeposit, direct: amount - fromDeposit };
}

/** Sponsors that still owe money this period, largest outstanding first. */
export function openSponsors(
  s: AppState,
  asOf: string = todayISO(),
): {
  sponsor: Sponsor;
  summary: SponsorSummary;
}[] {
  return s.sponsors
    .map((sponsor) => ({ sponsor, summary: sponsorSummary(s, sponsor.id, asOf) }))
    .filter((x) => x.summary.outstanding > 0)
    .sort((a, b) => b.summary.outstanding - a.summary.outstanding);
}

export interface StudentSponsorSummary {
  student: Student;
  sponsor: Sponsor | null;
  /** Active promise covering this student, if any. */
  promise: { amount: number; period: string } | null;
  /** What the sponsor has paid for this student (invoice payments only). */
  paidForStudent: number;
}

/** Per-student view: who pays for this student and how much. */
export function studentSponsorSummary(
  s: AppState,
  studentId: string,
  asOf: string = todayISO(),
): StudentSponsorSummary | null {
  const student = s.students.find((x) => x.id === studentId);
  if (!student) return null;
  const sponsor = s.sponsors.find((x) => x.id === student.sponsorId) ?? null;
  const promise =
    s.sponsorPromises.find(
      (p) =>
        p.sponsorId === student.sponsorId &&
        p.studentIds.includes(studentId) &&
        isPromiseActive(p, asOf),
    ) ?? null;
  const paidForStudent = s.payments
    .filter((p) => p.sponsorId === student.sponsorId)
    .filter((p) => s.invoices.find((i) => i.id === p.invoiceId)?.studentId === studentId)
    .reduce((a, p) => a + p.amount, 0);
  return {
    student,
    sponsor,
    promise: promise ? { amount: promise.amount, period: promise.period } : null,
    paidForStudent,
  };
}

/** Students grouped for the sponsored-students view. */
export function sponsoredStudents(s: AppState): {
  all: Student[];
  charity: Student[];
  boarding: Student[];
  employeeSponsored: Student[];
} {
  const all = s.students.filter((st) => st.sponsorId);
  const charity = all.filter(
    (st) => s.sponsors.find((x) => x.id === st.sponsorId)?.type === "Charity",
  );
  const boarding = all.filter((st) => st.boarding);
  const employeeSponsored = all.filter((st) => st.employeeSponsored);
  return { all, charity, boarding, employeeSponsored };
}
