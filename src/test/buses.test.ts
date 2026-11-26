import { describe, expect, it } from "vitest";

import { busFeeServiceId, busFullness, busStudents, planBusFeeBatch, stopsList } from "@/lib/buses";
import { createSampleState } from "@/lib/seed";
import type { Bus } from "@/lib/types";

function bus(overrides: Partial<Bus> = {}): Bus {
  return {
    id: "bus-test",
    name: "Bus 1",
    number: "A-123",
    driverName: "Ahmed Nur",
    driverPhone: "+252 61 000 0201",
    capacity: 30,
    route: "Hodan — Airport Road",
    stops: "Hodan\nKM4\nAirport Road",
    monthlyFee: 10,
    createdAt: "2026-11-12T00:00:00.000Z",
    ...overrides,
  };
}

describe("buses", () => {
  it("acceptance: a bus with capacity 30, 5 students assigned, Bus Fee charges all 5", () => {
    const s = createSampleState();
    const b = bus();
    s.buses = [b];
    const five = s.students.slice(0, 5);
    for (const st of five) {
      st.busId = b.id;
      st.scholarship = "None";
    }
    expect(busStudents(s, b.id)).toHaveLength(5);
    expect(busFullness(s, b)).toEqual({ assigned: 5, capacity: 30, pct: 17, over: false });

    const plan = planBusFeeBatch(s, b, "2026-11-12");
    expect(plan.targets).toHaveLength(5);
    expect(plan.duplicates.size).toBe(0);
    expect(plan.unitPrice).toBe(10);
    expect(plan.total).toBe(50);

    // The same bus + same month cannot be charged twice.
    const charged = plan.targets.map((st) => ({
      id: `inv-${st.id}`,
      number: "INV-1",
      studentId: st.id,
      address: "—",
      reference: "Batch invoice",
      location: "",
      date: "2026-11-12",
      requiredDate: "2026-11-26",
      lines: [
        {
          id: "l1",
          serviceId: busFeeServiceId(b.id),
          description: `Bus Fee — ${b.name}`,
          unit: "month",
          quantity: 1,
          unitPrice: 10,
          taxPct: 0,
        },
      ],
      discount: 0,
      batchId: "batch-1",
      createdAt: "2026-11-12T00:00:00.000Z",
    }));
    s.invoices = charged;
    const again = planBusFeeBatch(s, b, "2026-11-20");
    expect(again.targets).toHaveLength(0);
    expect(again.duplicates.size).toBe(5);
    // …but a new month charges them again.
    const nextMonth = planBusFeeBatch(s, b, "2026-12-05");
    expect(nextMonth.targets).toHaveLength(5);
  });

  it("half-scholarship students pay half the bus fee; full/free are skipped", () => {
    const s = createSampleState();
    const b = bus();
    s.buses = [b];
    const [a, c, d] = s.students;
    a!.busId = b.id;
    a!.scholarship = "Half";
    c!.busId = b.id;
    c!.scholarship = "Full";
    d!.busId = b.id;
    d!.scholarship = "Free";
    const plan = planBusFeeBatch(s, b, "2026-11-12");
    // Only the Half student is charged, at half price.
    expect(plan.targets).toHaveLength(1);
    expect(plan.total).toBe(5);
  });

  it("fullness reports over capacity", () => {
    const s = createSampleState();
    const b = bus({ capacity: 2 });
    s.buses = [b];
    s.students.slice(0, 3).forEach((st) => {
      st.busId = b.id;
    });
    expect(busFullness(s, b)).toEqual({ assigned: 3, capacity: 2, pct: 150, over: true });
  });

  it("stops split on newlines and commas", () => {
    expect(stopsList("Hodan\nKM4, Airport Road\n")).toEqual(["Hodan", "KM4", "Airport Road"]);
    expect(stopsList("")).toEqual([]);
  });

  it("the sample state ships with one bus and 5 students on it", () => {
    const s = createSampleState();
    expect(s.buses).toHaveLength(1);
    expect(s.buses[0]!.capacity).toBe(30);
    expect(busStudents(s, s.buses[0]!.id)).toHaveLength(5);
  });
});
