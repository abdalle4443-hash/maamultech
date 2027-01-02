import { alreadyInvoiced, compareStudentsByAdmissionNo, round2 } from "./school";
import type { AppState, Service, Student } from "./types";

/** Distinct service id so the monthly duplicate check treats the employee
 *  sponsored fee as its own fee type (mirrors the Bus Fee pattern, §11). */
export function employeeFeeServiceId(serviceId: string): string {
  return `employee-fee:${serviceId}`;
}

/** Students whose fees are paid by their employer. */
export function employeeSponsoredStudents(s: AppState): Student[] {
  return s.students.filter((st) => st.employeeSponsored).sort(compareStudentsByAdmissionNo);
}

/** Plan an Employee sponsored Fee batch (Phase 3): charge one service to every
 *  employee-sponsored student, skipping Full/Free scholarships when asked and
 *  anyone already charged for that service this month. */
export function planEmployeeFeeBatch(
  s: AppState,
  service: Service,
  date: string,
  opts: { skipFull?: boolean; halfDiscount?: boolean } = {},
): {
  targets: Student[];
  duplicates: Set<string>;
  unitPrice: number;
  total: number;
} {
  const skipFull = opts.skipFull ?? true;
  const halfDiscount = opts.halfDiscount ?? true;
  // Phase 38: deactivated/inactive students get no new batch invoices.
  const eligible = employeeSponsoredStudents(s).filter(
    (st) =>
      st.isActive !== false &&
      !(skipFull && (st.scholarship === "Full" || st.scholarship === "Free")),
  );
  const duplicates = alreadyInvoiced(
    s.invoices,
    employeeFeeServiceId(service.id),
    date,
    eligible.map((st) => st.id),
  );
  const targets = eligible.filter((st) => !duplicates.has(st.id));
  const unitPrice = service.defaultPrice;
  const total = round2(
    targets.reduce(
      (a, st) => a + (halfDiscount && st.scholarship === "Half" ? unitPrice / 2 : unitPrice),
      0,
    ),
  );
  return { targets, duplicates, unitPrice, total };
}
