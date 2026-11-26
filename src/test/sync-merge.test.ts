import { describe, expect, it } from "vitest";

import { mergeStates } from "@/lib/sync";
import { createEmptyState } from "@/lib/seed";
import type { AppState, Invoice, Payment, Student } from "@/lib/types";

const student = (id: string, no: string, name = id): Student => ({
  id,
  admissionNo: no,
  fullName: name,
  gender: "Male",
  classId: "c1",
  scholarship: "None",
  sponsorId: null,
  guardianName: "g",
  phone: "",
  address: "a",
  createdAt: "2026-01-01",
});
const invoice = (id: string, number: string): Invoice => ({
  id,
  number,
  studentId: "s1",
  address: "a",
  reference: "",
  location: "",
  date: "2026-11-01",
  requiredDate: "2026-11-15",
  lines: [],
  discount: 0,
  batchId: null,
  createdAt: "2026-11-01",
});
const payment = (id: string, number: string, amount = 10): Payment => ({
  id,
  number,
  invoiceId: "i1",
  amount,
  method: "Cash",
  date: "2026-11-02",
  reference: "",
  note: "",
  createdAt: "2026-11-02",
});
const withState = (patch: Partial<AppState>): AppState => ({ ...createEmptyState(), ...patch });

describe("mergeStates (two devices editing at once)", () => {
  it("keeps payments recorded on both devices instead of overwriting", () => {
    const base = withState({
      invoices: [invoice("i1", "INV-0001")],
      payments: [payment("p0", "PAY-0001")],
      counters: { PAY: 1, INV: 1 },
    });
    const laptop = withState({
      ...base,
      payments: [...base.payments, payment("p1", "PAY-0002")],
      counters: { PAY: 2, INV: 1 },
    });
    const phone = withState({
      ...base,
      payments: [...base.payments, payment("p2", "PAY-0003")],
      counters: { PAY: 3, INV: 1 },
    });
    // The phone saved first, so the server holds `phone`; the laptop now merges.
    const { state } = mergeStates(base, laptop, phone);
    expect(state.payments.map((p) => p.id).sort()).toEqual(["p0", "p1", "p2"]);
    expect(state.counters["PAY"]).toBe(3);
  });

  it("renumbers when both devices issued the same invoice number", () => {
    const base = withState({ counters: { INV: 1 }, invoices: [invoice("i0", "INV-0001")] });
    const remote = withState({
      ...base,
      invoices: [...base.invoices, invoice("iR", "INV-0002")],
      counters: { INV: 2 },
    });
    const local = withState({
      ...base,
      invoices: [...base.invoices, invoice("iL", "INV-0002")],
      counters: { INV: 2 },
    });
    const { state, renumbered } = mergeStates(base, local, remote);
    const numbers = state.invoices.map((i) => i.number);
    expect(new Set(numbers).size).toBe(numbers.length);
    expect(state.invoices.find((i) => i.id === "iR")?.number).toBe("INV-0002"); // the server's stays
    expect(state.invoices.find((i) => i.id === "iL")?.number).toBe("INV-0003");
    expect(renumbered).toEqual([{ list: "invoices", from: "INV-0002", to: "INV-0003" }]);
  });

  it("applies local edits and deletions on top of remote changes", () => {
    const base = withState({
      students: [student("s1", "S-001", "Old"), student("s2", "S-002"), student("s3", "S-003")],
      counters: { S: 3 },
    });
    const local = withState({
      ...base,
      students: [student("s1", "S-001", "Edited locally"), student("s3", "S-003")],
    }); // edit s1, delete s2
    const remote = withState({
      ...base,
      students: [...base.students, student("s4", "S-004")],
      counters: { S: 4 },
    }); // other device added s4
    const { state } = mergeStates(base, local, remote);
    expect(state.students.map((s) => s.id).sort()).toEqual(["s1", "s3", "s4"]);
    expect(state.students.find((s) => s.id === "s1")?.fullName).toBe("Edited locally");
  });

  it("takes remote changes to records this device did not touch", () => {
    const base = withState({ students: [student("s1", "S-001", "Old")] });
    const local = withState({ ...base });
    const remote = withState({ ...base, students: [student("s1", "S-001", "Renamed remotely")] });
    expect(mergeStates(base, local, remote).state.students[0]?.fullName).toBe("Renamed remotely");
  });

  it("does not duplicate attendance for the same class and day", () => {
    const rec = (id: string, savedAt: string) => ({
      id,
      classId: "c1",
      date: "2026-11-02",
      entries: {},
      savedAt,
    });
    const base = withState({});
    const local = withState({ attendance: [rec("a1", "2026-11-02T08:00:00Z")] });
    const remote = withState({ attendance: [rec("a2", "2026-11-02T09:00:00Z")] });
    const { state } = mergeStates(base, local, remote);
    expect(state.attendance).toHaveLength(1);
    expect(state.attendance[0]?.id).toBe("a2");
  });

  it("merges timetable lessons and staff attendance as school workspace records", () => {
    const base = withState({});
    const lesson = {
      id: "lesson-1",
      classId: "c1",
      academicYear: "2026/2027",
      term: "Term 1",
      day: "Sunday",
      period: 1,
      subjectId: "sub1",
      teacherId: "t1",
      room: "A1",
    };
    const staffRow = {
      id: "staff-att-1",
      employeeId: "t1",
      date: "2026-11-09",
      status: "Present" as const,
      note: "",
      savedAt: "2026-11-09T07:00:00Z",
    };
    const local = withState({ ...base, timetable: [lesson] });
    const remote = withState({ ...base, staffAttendance: [staffRow] });
    const { state } = mergeStates(base, local, remote);
    expect(state.timetable).toEqual([lesson]);
    expect(state.staffAttendance).toEqual([staffRow]);
  });

  it("local school info wins only when it was changed locally", () => {
    const base = withState({ school: { name: "A", address: "", phone: "", email: "" } });
    const local = withState({ school: { name: "A", address: "", phone: "", email: "" } });
    const remote = withState({ school: { name: "B", address: "", phone: "", email: "" } });
    expect(mergeStates(base, local, remote).state.school.name).toBe("B");
    const edited = withState({ school: { name: "Mine", address: "", phone: "", email: "" } });
    expect(mergeStates(base, edited, remote).state.school.name).toBe("Mine");
  });
});
