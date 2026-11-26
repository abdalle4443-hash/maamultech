/**
 * Phase 7 (item 12) — invoicing dashboard (pure logic). The cards mirror the
 * Sanabil invoicing screen the user sent: Target (this month), Total Paid,
 * Full Paid, Partial Paid, Unpaid, Discount, Overall Balance, Uninvoiced.
 * All figures come from the existing invoices + payments; nothing new is stored.
 */
import { invoiceTotals, round2, summarizeInvoice } from "./school";
import type { AppState } from "./types";
import { isStudentActive } from "./report-card";

export interface InvoicingDashboard {
  month: string;
  /** Sum of this month's invoice totals. */
  target: number;
  /** Payments received this month. */
  totalPaid: number;
  /** Paid toward invoices now fully paid (this month's invoices). */
  fullPaid: number;
  fullPaidCount: number;
  /** Paid toward invoices still partly unpaid (this month's invoices). */
  partialPaid: number;
  partialPaidCount: number;
  /** Balance still owed on this month's invoices. */
  unpaid: number;
  unpaidCount: number;
  /** Discounts given on this month's invoices. */
  discount: number;
  /** Outstanding balance across ALL invoices, all time. */
  overallBalance: number;
  /** Active students who have never had an invoice. */
  uninvoiced: number;
  invoiceCount: number;
}

export function invoicingDashboard(state: AppState, month: string): InvoicingDashboard {
  const monthInvoices = (state.invoices ?? []).filter((i) => (i.date ?? "").startsWith(month));
  const monthPayments = (state.payments ?? []).filter((p) => (p.date ?? "").startsWith(month));
  const target = round2(monthInvoices.reduce((a, i) => a + invoiceTotals(i).total, 0));
  const totalPaid = round2(monthPayments.reduce((a, p) => a + p.amount, 0));
  let fullPaid = 0;
  let fullPaidCount = 0;
  let partialPaid = 0;
  let partialPaidCount = 0;
  let unpaid = 0;
  let unpaidCount = 0;
  let discount = 0;
  for (const inv of monthInvoices) {
    const summary = summarizeInvoice(inv, state.payments);
    discount = round2(discount + (invoiceTotals(inv).discount || 0));
    if (summary.status === "Paid") {
      fullPaid = round2(fullPaid + summary.paid);
      fullPaidCount += 1;
    } else {
      unpaid = round2(unpaid + summary.balance);
      unpaidCount += 1;
      if (summary.status === "Partial") {
        partialPaid = round2(partialPaid + summary.paid);
        partialPaidCount += 1;
      }
    }
  }
  const overallBalance = round2(
    (state.invoices ?? []).reduce(
      (a, i) => a + summarizeInvoice(i, state.payments).balance,
      0,
    ),
  );
  const invoicedStudentIds = new Set((state.invoices ?? []).map((i) => i.studentId));
  const uninvoiced = (state.students ?? []).filter(
    (s) => isStudentActive(s) && !invoicedStudentIds.has(s.id),
  ).length;
  return {
    month,
    target,
    totalPaid,
    fullPaid,
    fullPaidCount,
    partialPaid,
    partialPaidCount,
    unpaid,
    unpaidCount,
    discount,
    overallBalance,
    uninvoiced,
    invoiceCount: monthInvoices.length,
  };
}
