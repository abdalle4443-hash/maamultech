import { busFeeServiceId, busStudents } from "./buses";
import { alreadyInvoicedAny, round2 } from "./school";
import type { AppState, Bus, InvoiceLine, Service, Student } from "./types";

/** Find a service by name, ignoring case and surrounding spaces. */
export function findServiceByName(s: AppState, name: string): Service | undefined {
  const wanted = name.trim().toLowerCase();
  return s.services.find((x) => x.name.trim().toLowerCase() === wanted);
}

/**
 * Default school-fee service for a combined batch: "Lacag Bille" when the
 * school has a service with that name, otherwise the first service.
 */
export function defaultSchoolFeeService(s: AppState): Service | undefined {
  return findServiceByName(s, "Lacag Bille") ?? s.services[0];
}

/**
 * Default bus-fee service for a combined batch: "Lacag Buss" when the school
 * has a service with that name, otherwise the first service.
 */
export function defaultBusFeeService(s: AppState): Service | undefined {
  return findServiceByName(s, "Lacag Buss") ?? s.services[0];
}

/**
 * The two lines of one combined invoice: the school fee line and the bus fee
 * line. Prices are the services' default prices unless the caller passes
 * edited ones. The bus's own monthlyFee (Buses page) is NOT used here — the
 * combined invoice always uses the two SERVICE prices.
 */
export function combinedInvoiceLines(
  schoolService: Service,
  busService: Service,
  schoolPrice: number,
  busPrice: number,
): Omit<InvoiceLine, "id">[] {
  return [
    {
      serviceId: schoolService.id,
      description: schoolService.name,
      unit: schoolService.unit,
      quantity: 1,
      unitPrice: round2(schoolPrice),
      taxPct: 0,
    },
    {
      serviceId: busService.id,
      description: busService.name,
      unit: busService.unit,
      quantity: 1,
      unitPrice: round2(busPrice),
      taxPct: 0,
    },
  ];
}

/**
 * Plan a combined batch invoice (Phase 12): ONE invoice per student on the
 * bus with TWO lines — the school fee service (e.g. Lacag Bille $12) and the
 * bus fee service (e.g. Lacag Buss $3), $15 in total. Full/Free-scholarship
 * students are skipped when asked, Half-scholarship students pay half of the
 * combined total, and a student already charged this month for EITHER service
 * — or for the same bus via the Bus Fee batch — is skipped, so the batch can
 * never double-charge anyone.
 */
export function planCombinedFeeBatch(
  s: AppState,
  bus: Bus,
  schoolService: Service,
  busService: Service,
  date: string,
  opts: {
    skipFull?: boolean;
    halfDiscount?: boolean;
    schoolPrice?: number;
    busPrice?: number;
  } = {},
): {
  bus: Bus;
  schoolService: Service;
  busService: Service;
  targets: Student[];
  duplicates: Set<string>;
  schoolPrice: number;
  busPrice: number;
  unitPrice: number;
  total: number;
} {
  const skipFull = opts.skipFull ?? true;
  const halfDiscount = opts.halfDiscount ?? true;
  const schoolPrice = opts.schoolPrice ?? schoolService.defaultPrice;
  const busPrice = opts.busPrice ?? busService.defaultPrice;
  const onBus = busStudents(s, bus.id);
  // Phase 38: deactivated/inactive students get no new batch invoices.
  const eligible = onBus.filter(
    (st) =>
      st.isActive !== false &&
      !(skipFull && (st.scholarship === "Full" || st.scholarship === "Free")),
  );
  const duplicates = alreadyInvoicedAny(
    s.invoices,
    [schoolService.id, busService.id, busFeeServiceId(bus.id)],
    date,
    eligible.map((st) => st.id),
  );
  const targets = eligible.filter((st) => !duplicates.has(st.id));
  const unitPrice = round2(schoolPrice + busPrice);
  const total = round2(
    targets.reduce(
      (sum, st) => sum + (halfDiscount && st.scholarship === "Half" ? unitPrice / 2 : unitPrice),
      0,
    ),
  );
  return {
    bus,
    schoolService,
    busService,
    targets,
    duplicates,
    schoolPrice,
    busPrice,
    unitPrice,
    total,
  };
}
