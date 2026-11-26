import { round2 } from "./school";
import type { AppState, Supplier } from "./types";

/** What the school owes one supplier (Phase 3 — Sanabil Supplier Balances).
 *  Ordered = all purchase orders; Received = orders whose goods arrived
 *  (a GRN exists / status Received); Paid = supplier payments recorded;
 *  To pay = received goods not yet paid for. */
export function supplierSummary(
  s: AppState,
  supplier: Supplier,
): { ordered: number; received: number; paid: number; toPay: number } {
  const orders = s.purchaseOrders.filter((p) => p.supplierId === supplier.id);
  const ordered = round2(orders.reduce((a, p) => a + p.amount, 0));
  const received = round2(
    orders.filter((p) => p.status === "Received").reduce((a, p) => a + p.amount, 0),
  );
  const paid = round2(
    s.supplierPayments
      .filter((p) => p.supplierId === supplier.id)
      .reduce((a, p) => a + p.amount, 0),
  );
  return { ordered, received, paid, toPay: round2(Math.max(0, received - paid)) };
}
