import { alreadyInvoiced, compareStudentsByAdmissionNo, round2 } from "./school";
import type { AppState, Bus, Student } from "./types";

/** Students assigned to one bus. */
export function busStudents(s: AppState, busId: string): Student[] {
  return s.students.filter((st) => st.busId === busId).sort(compareStudentsByAdmissionNo);
}

/** How full a bus is. */
export function busFullness(
  s: AppState,
  bus: Bus,
): {
  assigned: number;
  capacity: number;
  pct: number;
  over: boolean;
} {
  const assigned = busStudents(s, bus.id).length;
  return {
    assigned,
    capacity: bus.capacity,
    pct: bus.capacity > 0 ? Math.round((assigned / bus.capacity) * 100) : 0,
    over: bus.capacity > 0 && assigned > bus.capacity,
  };
}

/** Stops from the free-text field (one per line, or comma-separated). */
export function stopsList(stops: string): string[] {
  return stops
    .split(/[\n,]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Synthetic service id for Bus Fee invoice lines (keeps the monthly duplicate
 *  check in alreadyInvoiced working: same bus + same month = skipped). */
export function busFeeServiceId(busId: string): string {
  return `bus-fee:${busId}`;
}

/**
 * Plan a Bus Fee batch invoice (§11): every student on the bus is charged the
 * monthly bus fee, except Full/Free-scholarship students when skipFull is set,
 * and students already charged for this bus this month are skipped.
 */
export function planBusFeeBatch(
  s: AppState,
  bus: Bus,
  date: string,
  opts?: { skipFull?: boolean; halfDiscount?: boolean },
): {
  bus: Bus;
  targets: Student[];
  duplicates: Set<string>;
  unitPrice: number;
  total: number;
} {
  const skipFull = opts?.skipFull ?? true;
  const halfDiscount = opts?.halfDiscount ?? true;
  const onBus = busStudents(s, bus.id);
  // Phase 38: deactivated/inactive students get no new batch invoices.
  const eligible = onBus.filter(
    (st) =>
      st.isActive !== false &&
      !(skipFull && (st.scholarship === "Full" || st.scholarship === "Free")),
  );
  const duplicates = alreadyInvoiced(
    s.invoices,
    busFeeServiceId(bus.id),
    date,
    eligible.map((st) => st.id),
  );
  const targets = eligible.filter((st) => !duplicates.has(st.id));
  const total = round2(
    targets.reduce((sum, st) => {
      const amount = bus.monthlyFee;
      return sum + (halfDiscount && st.scholarship === "Half" ? amount / 2 : amount);
    }, 0),
  );
  return { bus, targets, duplicates, unitPrice: bus.monthlyFee, total };
}
