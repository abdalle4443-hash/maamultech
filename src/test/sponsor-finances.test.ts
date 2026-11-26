import { describe, expect, it } from "vitest";

import {
  isPromiseActive,
  openSponsors,
  promiseCommitment,
  remainingDeposit,
  splitDepositDraw,
  sponsoredStudents,
  sponsorSummary,
  studentSponsorSummary,
} from "@/lib/sponsor-finances";
import { createSampleState } from "@/lib/seed";

describe("sponsor finances", () => {
  it("acceptance: $20/month × 2 students = $40 promised; $25 paid → $15 outstanding", () => {
    const s = createSampleState();
    const summary = sponsorSummary(s, "sp1");
    expect(summary.promised).toBe(40);
    expect(summary.paid).toBe(25);
    expect(summary.outstanding).toBe(15);
    expect(summary.credit).toBe(0);
    expect(summary.deposited).toBe(100);
    expect(summary.usedDeposit).toBe(0);
    expect(summary.remainingCredit).toBe(100);
  });

  it("an invoice paid by the sponsor draws the deposit down", () => {
    const s = createSampleState();
    const student = s.students.find(
      (st) => st.sponsorId === "sp1" && s.invoices.some((i) => i.studentId === st.id),
    )!;
    const invoice = s.invoices.find((i) => i.studentId === student.id)!;
    // A $30 invoice payment by the sponsor, drawn from the $100 deposit.
    s.payments.push({
      id: "pay-sponsor-test",
      number: "PAY-TEST",
      invoiceId: invoice.id,
      amount: 30,
      method: "Cash",
      date: "2026-11-12",
      reference: "",
      note: "",
      sponsorId: "sp1",
      fromDeposit: 30,
      createdAt: new Date().toISOString(),
    });
    const summary = sponsorSummary(s, "sp1");
    expect(summary.usedDeposit).toBe(30);
    expect(summary.remainingCredit).toBe(70);
    expect(remainingDeposit(s, "sp1")).toBe(70);
    // The invoice payment also counts toward what the sponsor paid.
    expect(summary.paid).toBe(55);
    expect(summary.outstanding).toBe(0);
    expect(summary.credit).toBe(15);
  });

  it("splitDepositDraw uses the deposit first, then direct money", () => {
    const s = createSampleState();
    expect(splitDepositDraw(s, "sp1", 30)).toEqual({ fromDeposit: 30, direct: 0 });
    expect(splitDepositDraw(s, "sp1", 120)).toEqual({ fromDeposit: 100, direct: 20 });
    expect(splitDepositDraw(s, "no-such-sponsor", 10)).toEqual({ fromDeposit: 0, direct: 10 });
  });

  it("inactive promises do not count toward promised", () => {
    const s = createSampleState();
    expect(isPromiseActive({ startDate: "2026-01-01", endDate: "2026-06-30" }, "2026-11-12")).toBe(
      false,
    );
    expect(isPromiseActive({ startDate: "2026-01-01", endDate: "2026-12-31" }, "2026-11-12")).toBe(
      true,
    );
    s.sponsorPromises[0]!.endDate = "2026-01-31";
    expect(sponsorSummary(s, "sp1").promised).toBe(0);
  });

  it("promise commitment is amount × students", () => {
    expect(promiseCommitment({ amount: 20, studentIds: ["a", "b"] })).toBe(40);
    expect(promiseCommitment({ amount: 20, studentIds: [] })).toBe(0);
  });

  it("openSponsors lists only sponsors that still owe, largest first", () => {
    const s = createSampleState();
    const open = openSponsors(s);
    expect(open.map((x) => x.sponsor.id)).toContain("sp1");
    expect(open.every((x) => x.summary.outstanding > 0)).toBe(true);
    // A sponsor with no promises or payments owes nothing.
    expect(open.map((x) => x.sponsor.id)).not.toContain("sp2");
  });

  it("per-student view shows the sponsor, promise and what was paid for them", () => {
    const s = createSampleState();
    const student = s.students.find((st) => st.sponsorId === "sp1")!;
    const view = studentSponsorSummary(s, student.id)!;
    expect(view.sponsor?.id).toBe("sp1");
    expect(view.promise).toEqual({ amount: 20, period: "Monthly" });
    expect(view.paidForStudent).toBe(0);
    expect(studentSponsorSummary(s, "no-such-student")).toBeNull();
  });

  it("sponsored-students view groups charity, boarding and employee-sponsored", () => {
    const s = createSampleState();
    const groups = sponsoredStudents(s);
    expect(groups.all.length).toBeGreaterThan(0);
    expect(groups.all.every((st) => st.sponsorId)).toBe(true);
    expect(groups.charity.every((st) => st.sponsorId === "sp1")).toBe(true);
    expect(groups.boarding).toEqual([]);
    expect(groups.employeeSponsored).toEqual([]);
    // Flag one sponsored student as boarding + employee-sponsored and it appears in both.
    const sponsored = s.students.find((st) => st.sponsorId)!;
    sponsored.boarding = true;
    sponsored.employeeSponsored = true;
    const after = sponsoredStudents(s);
    expect(after.boarding).toContain(sponsored);
    expect(after.employeeSponsored).toContain(sponsored);
  });
});
