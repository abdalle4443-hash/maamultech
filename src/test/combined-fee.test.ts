import { describe, expect, it } from "vitest";

import { busFeeServiceId } from "@/lib/buses";
import {
  combinedInvoiceLines,
  defaultBusFeeService,
  defaultSchoolFeeService,
  findServiceByName,
  planCombinedFeeBatch,
} from "@/lib/combined-fee";
import { alreadyInvoicedAny } from "@/lib/school";
import { createSampleState } from "@/lib/seed";
import type { AppState, Bus, Invoice } from "@/lib/types";

function stateWithLacagServices() {
  const s = createSampleState();
  s.invoices = [];
  s.services = [
    { id: "sv-bille", categoryId: "cat1", name: "Lacag Bille", unit: "month", defaultPrice: 12 },
    { id: "sv-buss", categoryId: "cat1", name: "Lacag Buss", unit: "month", defaultPrice: 3 },
  ];
  return s;
}

function bus(): Bus {
  return {
    id: "bus-test",
    name: "Bus 1",
    number: "A-123",
    driverName: "Ahmed Nur",
    driverPhone: "+252 61 000 0201",
    capacity: 30,
    route: "Hodan — Airport Road",
    stops: "Hodan\nKM4",
    monthlyFee: 300,
    createdAt: "2026-11-12T00:00:00.000Z",
  };
}

function invoiceFor(
  s: AppState,
  studentId: string,
  serviceId: string,
  date: string,
  description: string,
): Invoice {
  return {
    id: `inv-${studentId}-${serviceId}`,
    number: "INV-1",
    studentId,
    address: "—",
    reference: "Batch invoice",
    location: "",
    date,
    requiredDate: "2026-11-26",
    lines: [
      {
        id: "l1",
        serviceId,
        description,
        unit: "month",
        quantity: 1,
        unitPrice: 12,
        taxPct: 0,
      },
    ],
    discount: 0,
    batchId: "batch-1",
    createdAt: "2026-11-12T00:00:00.000Z",
  };
}

describe("combined batch invoice (Phase 12)", () => {
  it("defaults to the Lacag Bille and Lacag Buss services by name", () => {
    const s = stateWithLacagServices();
    expect(findServiceByName(s, "lacag bille")?.id).toBe("sv-bille");
    expect(findServiceByName(s, "LACAG BUSS")?.id).toBe("sv-buss");
    expect(defaultSchoolFeeService(s)?.id).toBe("sv-bille");
    expect(defaultBusFeeService(s)?.id).toBe("sv-buss");

    // Without those names, the first service is the default.
    const plain = createSampleState();
    expect(defaultSchoolFeeService(plain)?.id).toBe(plain.services[0]!.id);
    expect(defaultBusFeeService(plain)?.id).toBe(plain.services[0]!.id);
  });

  it("acceptance: 5 bus students each get ONE invoice of $15 (two lines $12 + $3)", () => {
    const s = stateWithLacagServices();
    const b = bus();
    s.buses = [b];
    const five = s.students.slice(0, 5);
    for (const st of five) {
      st.busId = b.id;
      st.scholarship = "None";
    }
    const schoolService = defaultSchoolFeeService(s)!;
    const busService = defaultBusFeeService(s)!;

    const plan = planCombinedFeeBatch(s, b, schoolService, busService, "2026-11-12");
    expect(plan.targets).toHaveLength(5);
    expect(plan.duplicates.size).toBe(0);
    expect(plan.schoolPrice).toBe(12);
    expect(plan.busPrice).toBe(3);
    expect(plan.unitPrice).toBe(15);
    expect(plan.total).toBe(75);

    // The invoice itself carries two lines totalling $15.
    const lines = combinedInvoiceLines(schoolService, busService, 12, 3);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.serviceId).toBe("sv-bille");
    expect(lines[0]!.unitPrice).toBe(12);
    expect(lines[1]!.serviceId).toBe("sv-buss");
    expect(lines[1]!.unitPrice).toBe(3);
    expect(lines.reduce((a, l) => a + l.quantity * l.unitPrice, 0)).toBe(15);
  });

  it("edited prices change the combined total", () => {
    const s = stateWithLacagServices();
    const b = bus();
    s.buses = [b];
    const two = s.students.slice(0, 2);
    for (const st of two) {
      st.busId = b.id;
      st.scholarship = "None";
    }
    const plan = planCombinedFeeBatch(s, b, defaultSchoolFeeService(s)!, defaultBusFeeService(s)!, "2026-11-12", {
      schoolPrice: 20,
      busPrice: 5,
    });
    expect(plan.unitPrice).toBe(25);
    expect(plan.total).toBe(50);
  });

  it("duplicate guard: a student already invoiced for EITHER service this month is skipped", () => {
    const s = stateWithLacagServices();
    const b = bus();
    s.buses = [b];
    const [a, c, d, e, f] = s.students;
    for (const st of [a, c, d, e, f]) {
      st!.busId = b.id;
      st!.scholarship = "None";
    }
    // a already has the school fee, c already has the bus fee, d was charged
    // via the Bus Fee batch for the same bus — all three must be skipped.
    s.invoices = [
      invoiceFor(s, a!.id, "sv-bille", "2026-11-05", "Lacag Bille"),
      invoiceFor(s, c!.id, "sv-buss", "2026-11-05", "Lacag Buss"),
      invoiceFor(s, d!.id, busFeeServiceId(b.id), "2026-11-05", `Bus Fee — ${b.name}`),
      // e was invoiced last month — that must NOT block this month.
      invoiceFor(s, e!.id, "sv-bille", "2026-10-05", "Lacag Bille"),
    ];
    const plan = planCombinedFeeBatch(
      s,
      b,
      defaultSchoolFeeService(s)!,
      defaultBusFeeService(s)!,
      "2026-11-12",
    );
    expect(plan.duplicates.size).toBe(3);
    expect(plan.targets.map((st) => st.id).sort()).toEqual([e!.id, f!.id].sort());
    expect(plan.total).toBe(30);
  });

  it("running the combined batch twice charges nobody the second time", () => {
    const s = stateWithLacagServices();
    const b = bus();
    s.buses = [b];
    const five = s.students.slice(0, 5);
    for (const st of five) {
      st.busId = b.id;
      st.scholarship = "None";
    }
    const schoolService = defaultSchoolFeeService(s)!;
    const busService = defaultBusFeeService(s)!;
    const plan = planCombinedFeeBatch(s, b, schoolService, busService, "2026-11-12");
    expect(plan.targets).toHaveLength(5);

    // Simulate the created combined invoices (two lines each).
    s.invoices = plan.targets.map((st) => ({
      id: `inv-${st.id}`,
      number: "INV-1",
      studentId: st.id,
      address: "—",
      reference: "Batch invoice",
      location: "",
      date: "2026-11-12",
      requiredDate: "2026-11-26",
      lines: combinedInvoiceLines(schoolService, busService, 12, 3).map((l, i) => ({
        ...l,
        id: `l${i}`,
      })),
      discount: 0,
      batchId: "batch-1",
      createdAt: "2026-11-12T00:00:00.000Z",
    }));
    const again = planCombinedFeeBatch(s, b, schoolService, busService, "2026-11-20");
    expect(again.targets).toHaveLength(0);
    expect(again.duplicates.size).toBe(5);
    // …but a new month charges them again.
    const nextMonth = planCombinedFeeBatch(s, b, schoolService, busService, "2026-12-05");
    expect(nextMonth.targets).toHaveLength(5);
  });

  it("half-scholarship students pay half the combined total; full/free are skipped", () => {
    const s = stateWithLacagServices();
    const b = bus();
    s.buses = [b];
    const [a, c, d] = s.students;
    a!.busId = b.id;
    a!.scholarship = "Half";
    c!.busId = b.id;
    c!.scholarship = "Full";
    d!.busId = b.id;
    d!.scholarship = "Free";
    const plan = planCombinedFeeBatch(
      s,
      b,
      defaultSchoolFeeService(s)!,
      defaultBusFeeService(s)!,
      "2026-11-12",
    );
    // Only the Half student is charged, at half of $15.
    expect(plan.targets).toHaveLength(1);
    expect(plan.total).toBe(7.5);
  });

  it("alreadyInvoicedAny matches any of the given services in the same month", () => {
    const s = stateWithLacagServices();
    const [a, c] = s.students;
    s.invoices = [
      invoiceFor(s, a!.id, "sv-bille", "2026-11-05", "Lacag Bille"),
      invoiceFor(s, c!.id, "sv-other", "2026-11-05", "Other"),
    ];
    const hit = alreadyInvoicedAny(s.invoices, ["sv-bille", "sv-buss"], "2026-11-12", [
      a!.id,
      c!.id,
    ]);
    expect([...hit].sort()).toEqual([a!.id].sort());
  });
});
