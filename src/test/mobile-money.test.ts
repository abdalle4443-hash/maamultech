import { describe, expect, it } from "vitest";

import {
  matchMobileMoneySms,
  normalizePhone,
  parseMobileMoneySms,
  parseSmsPaste,
  summarizeMobileMoney,
} from "@/lib/mobile-money";
import type { Invoice, Payment, Student } from "@/lib/types";

const student = (id: string, phone: string, admissionNo = ""): Student => ({
  id,
  admissionNo,
  fullName: `Student ${id}`,
  gender: "Male",
  classId: "c1",
  scholarship: "None",
  sponsorId: null,
  guardianName: "Waalid",
  phone,
  address: "",
  createdAt: "2026-12-01",
});

const invoice = (id: string, studentId: string, total: number, number = id): Invoice => ({
  id,
  number,
  studentId,
  address: "",
  reference: "",
  location: "",
  date: "2026-12-01",
  requiredDate: "",
  lines: [
    {
      id: `${id}-l`,
      serviceId: null,
      description: "Fee",
      unit: "",
      quantity: 1,
      unitPrice: total,
      taxPct: 0,
    },
  ],
  discount: 0,
  batchId: null,
  createdAt: "2026-12-01",
});

describe("normalizePhone", () => {
  it("normalises local and international forms", () => {
    expect(normalizePhone("063 784 1449")).toBe("252637841449");
    expect(normalizePhone("+252637841449")).toBe("252637841449");
    expect(normalizePhone("637841449")).toBe("252637841449");
    expect(normalizePhone("")).toBeNull();
    expect(normalizePhone("123")).toBeNull();
  });
});

describe("parseMobileMoneySms", () => {
  it("parses a Zaad incoming SMS", () => {
    const p = parseMobileMoneySms(
      "[Zaad Service] Waxaad $15 ka heshay 0637841449 AXMED Cali. Haraagaagu waa $240.50. Taariikh: 31/12/2026. Tixraac: ZD123456",
    )!;
    expect(p.provider).toBe("zaad");
    expect(p.direction).toBe("in");
    expect(p.amount).toBe(15);
    expect(p.currency).toBe("USD");
    expect(p.balanceAfter).toBe(240.5);
    expect(p.counterpartyPhone).toBe("252637841449");
    expect(p.reference).toBe("ZD123456");
    expect(p.date).toBe("2026-12-31");
    expect(p.dedupeKey).toBe("zaad:ref:zd123456");
  });

  it("parses eDahab outgoing and excludes the fee from the amount", () => {
    const p = parseMobileMoneySms(
      "eDahab: Waxaad $20 u dirtay 0651234567. Khidmad $0.20. Haraagaaga waa $80.",
    )!;
    expect(p.provider).toBe("edahab");
    expect(p.direction).toBe("out");
    expect(p.amount).toBe(20);
    expect(p.balanceAfter).toBe(80);
  });

  it("parses EVC Plus with an invoice reference", () => {
    const p = parseMobileMoneySms(
      "[-EVCPlus-] $15 ayaad ka heshay 0615551234 INV-0012. Haraagaaga waa $115.",
    )!;
    expect(p.provider).toBe("evc");
    expect(p.direction).toBe("in");
    expect(p.invoiceRef).toBe("INV-0012");
  });

  it("parses SLSH amounts", () => {
    const p = parseMobileMoneySms(
      "Zaad: Waxaad 130,000 SLSH ka heshay 0631112222. Haraagaagu waa 500,000 SLSH.",
    )!;
    expect(p.currency).toBe("SLSH");
    expect(p.amount).toBe(130000);
    expect(p.balanceAfter).toBe(500000);
  });

  it("returns null for text without money", () => {
    expect(parseMobileMoneySms("Assalamu alaikum, berri fasalku waa fasax.")).toBeNull();
  });

  it("splits a paste of several SMS", () => {
    const rows = parseSmsPaste(
      "[Zaad Service] Waxaad $15 ka heshay 0637841449. Haraagaagu waa $100.\n\n" +
        "[Zaad Service] Waxaad $15 ka heshay 0639998888. Haraagaagu waa $115.",
    );
    expect(rows).toHaveLength(2);
    expect(rows[1]!.balanceAfter).toBe(115);
  });
});

describe("matchMobileMoneySms", () => {
  const students = [student("s1", "0637841449", "S-001"), student("s2", "0637841449", "S-002")];
  const invoices = [invoice("i1", "s1", 15, "INV-0001")];
  const payments: Payment[] = [];

  it("auto-matches phone + exact amount to the only open invoice", () => {
    const txn = parseMobileMoneySms(
      "[Zaad] Waxaad $15 ka heshay 0637841449. Haraagaagu waa $100.",
    )!;
    const m = matchMobileMoneySms(txn, students, invoices, payments);
    expect(m.status).toBe("auto");
    expect(m.invoiceId).toBe("i1");
  });

  it("needs confirmation when siblings share a phone and both owe", () => {
    const both = [...invoices, invoice("i2", "s2", 15, "INV-0002")];
    const txn = parseMobileMoneySms(
      "[Zaad] Waxaad $15 ka heshay 0637841449. Haraagaagu waa $100.",
    )!;
    const m = matchMobileMoneySms(txn, students, both, payments);
    expect(m.status).toBe("needs_confirm");
    expect(m.candidates).toHaveLength(2);
  });

  it("needs confirmation for a partial payment", () => {
    const txn = parseMobileMoneySms(
      "[Zaad] Waxaad $10 ka heshay 0637841449. Haraagaagu waa $100.",
    )!;
    const m = matchMobileMoneySms(txn, students, invoices, payments);
    expect(m.status).toBe("needs_confirm");
    expect(m.reason).toBe("partial-payment");
  });

  it("auto-matches by invoice reference even from another phone", () => {
    const txn = parseMobileMoneySms(
      "EVCPlus: $15 ayaad ka heshay 0615551234 INV-0001. Haraagaaga waa $15.",
    )!;
    const m = matchMobileMoneySms(txn, students, invoices, payments);
    expect(m.status).toBe("auto");
    expect(m.invoiceId).toBe("i1");
  });

  it("never auto-matches SLSH against a USD invoice", () => {
    const txn = parseMobileMoneySms("Zaad: Waxaad 130,000 SLSH ka heshay 0637841449.")!;
    const m = matchMobileMoneySms(txn, students, invoices, payments);
    expect(m.status).toBe("needs_confirm");
    expect(m.reason).toBe("slsh-amount");
  });

  it("ignores outgoing money", () => {
    const txn = parseMobileMoneySms("[Zaad] Waxaad $15 u dirtay 0637841449. Haraagaagu waa $85.")!;
    expect(matchMobileMoneySms(txn, students, invoices, payments).status).toBe("unmatched");
  });

  it("amount-only is a suggestion, never auto", () => {
    const txn = parseMobileMoneySms(
      "[Zaad] Waxaad $15 ka heshay 0630001112. Haraagaagu waa $100.",
    )!;
    const m = matchMobileMoneySms(txn, students, invoices, payments);
    expect(m.status).toBe("needs_confirm");
    expect(m.reason).toBe("amount-only");
  });
});

describe("summarizeMobileMoney", () => {
  it("totals in/out and keeps the latest balance per provider", () => {
    const s = summarizeMobileMoney([
      {
        provider: "zaad",
        direction: "in",
        amount: 15,
        currency: "USD",
        balanceAfter: 100,
        status: "matched",
        createdAt: "2026-12-31T08:00:00Z",
      },
      {
        provider: "zaad",
        direction: "in",
        amount: 15,
        currency: "USD",
        balanceAfter: 115,
        status: "needs_confirm",
        createdAt: "2026-12-31T09:00:00Z",
      },
      {
        provider: "zaad",
        direction: "out",
        amount: 20,
        currency: "USD",
        balanceAfter: 95,
        status: "unmatched",
        createdAt: "2026-12-31T10:00:00Z",
      },
    ]);
    expect(s.receivedUsd).toBe(30);
    expect(s.sentUsd).toBe(20);
    expect(s.latestBalance.zaad).toBe(95);
    expect(s.matchedCount).toBe(1);
    expect(s.pendingCount).toBe(1);
  });
});

import {
  dailySummary,
  expenseReport,
  lowBalanceAlerts,
  matchSalarySms,
  suggestExpenseCategory,
  unmatchedWarnings,
} from "@/lib/mobile-money";

describe("phase21 outgoing", () => {
  const emp = [{ id: "e1", fullName: "Macallin Axmed", phone: "0637841449", salary: 150 }];
  const out = (amount: number, phone = "252637841449") => ({
    direction: "out" as const, amount, currency: "USD" as const,
    counterpartyPhone: phone, date: "2026-12-31",
  });
  it("suggests categories from Somali keywords", () => {
    expect(suggestExpenseCategory("mushaharka bisha")).toBe("salary");
    expect(suggestExpenseCategory("kirada guriga")).toBe("rent");
    expect(suggestExpenseCategory("korontada")).toBe("electricity");
    expect(suggestExpenseCategory("gaadiidka ardayda")).toBe("transport");
    expect(suggestExpenseCategory("wax kale")).toBeNull();
  });
  it("auto-ticks salary only phone+exact salary+not recorded", () => {
    expect(matchSalarySms(out(150), emp, [], "2026-12").status).toBe("auto");
    expect(matchSalarySms(out(140), emp, [], "2026-12").reason).toBe("amount-differs");
    expect(matchSalarySms(out(150), emp, [{ employeeId: "e1", month: "2026-12" }], "2026-12").reason).toBe("already-recorded");
    expect(matchSalarySms(out(150, "252610000000"), emp, [], "2026-12").status).toBe("unmatched");
  });
  it("expense report, daily summary, alerts, stale warnings", () => {
    const rows = [
      { provider: "zaad" as const, direction: "out" as const, amount: 150, currency: "USD" as const, balanceAfter: 40, status: "matched", category: "salary" as const, date: "2026-12-31", createdAt: "2026-12-31T10:00:00Z" },
      { provider: "zaad" as const, direction: "out" as const, amount: 50, currency: "USD" as const, balanceAfter: 40, status: "unmatched", category: null, date: "2026-12-31", createdAt: "2026-12-31T11:00:00Z" },
      { provider: "zaad" as const, direction: "in" as const, amount: 15, currency: "USD" as const, balanceAfter: 55, status: "unmatched", category: null, date: "2026-12-28", createdAt: "2026-12-28T11:00:00Z" },
    ];
    const rep = expenseReport(rows, "2026-12");
    expect(rep.totalUsd).toBe(200);
    expect(rep.rows.find((r) => r.category === "salary")?.totalUsd).toBe(150);
    expect(rep.rows.find((r) => r.category === "uncategorized")?.totalUsd).toBe(50);
    const day = dailySummary(rows, "2026-12-31");
    expect(day.sentUsd).toBe(200); expect(day.receivedUsd).toBe(0);
    expect(lowBalanceAlerts({ zaad: 40 }, 100)).toHaveLength(1);
    expect(lowBalanceAlerts({ zaad: 40 }, null)).toHaveLength(0);
    expect(unmatchedWarnings(rows, "2026-12-31T12:00:00Z")).toHaveLength(1);
  });
});

import { resolveExpenseCategory } from "@/lib/mobile-money";

describe("phase22 guardian learning", () => {
  const students = [student("s1", "0631111111", "S-001"), student("s2", "0632222222", "S-002")];
  const invoices = [invoice("i1", "s1", 15, "INV-0001"), invoice("i2", "s2", 15, "INV-0002")];
  // Guardian pays from a number that is NOT on the student record.
  const learned = [{ phone: "252639999999", studentId: "s1", guardianName: "Hooyo" }];
  const sms = (amount: number) =>
    parseMobileMoneySms(`[Zaad] Waxaad $${amount} ka heshay 0639999999. Haraagaagu waa $100.`)!;

  it("auto-pays the learned guardian's student, even a partial payment", () => {
    const full = matchMobileMoneySms(sms(15), students, invoices, [], learned);
    expect(full.status).toBe("auto");
    expect(full.invoiceId).toBe("i1");
    expect(full.reason).toBe("learned-guardian");
    const partial = matchMobileMoneySms(sms(10), students, invoices, [], learned);
    expect(partial.status).toBe("auto");
    expect(partial.invoiceId).toBe("i1");
  });

  it("without learning the same payment is only an amount guess", () => {
    expect(matchMobileMoneySms(sms(15), students, invoices, []).reason).toBe("amount-only");
  });

  it("siblings: exact amount for one learned child auto-pays, both owing $15 waits", () => {
    const both = [...learned, { phone: "252639999999", studentId: "s2" }];
    const ambiguous = matchMobileMoneySms(sms(15), students, invoices, [], both);
    expect(ambiguous.status).toBe("needs_confirm");
    expect(ambiguous.candidates[0]!.reasons).toContain("learned-guardian");
    const different = [invoice("i1", "s1", 15, "INV-0001"), invoice("i2", "s2", 12, "INV-0002")];
    const exact = matchMobileMoneySms(sms(12), students, different, [], both);
    expect(exact.status).toBe("auto");
    expect(exact.invoiceId).toBe("i2");
  });

  it("overpayment and SLSH still wait for the admin", () => {
    expect(matchMobileMoneySms(sms(20), students, invoices, [], learned).status).toBe(
      "needs_confirm",
    );
    const slsh = parseMobileMoneySms("Zaad: Waxaad 130,000 SLSH ka heshay 0639999999.")!;
    const m = matchMobileMoneySms(slsh, students, invoices, [], learned);
    expect(m.status).toBe("needs_confirm");
    expect(m.candidates[0]!.studentId).toBe("s1");
  });
});

describe("phase22 recipient category learning", () => {
  const learned = [
    { phone: "252637777777", category: "rent" as const, employeeId: null },
    { phone: "252636666666", category: "salary" as const, employeeId: "e1" },
  ];
  it("learned number wins over keywords; unknown falls back to keywords", () => {
    expect(
      resolveExpenseCategory("korontada bisha", "252637777777", learned).category,
    ).toBe("rent");
    expect(resolveExpenseCategory("kirada", "252630000000", learned).category).toBe("rent");
    expect(resolveExpenseCategory("wax kale", "252630000000", learned).category).toBeNull();
  });
  it("learned salary number ticks payroll even off the staff record", () => {
    const emp = [{ id: "e1", fullName: "Macallin Axmed", phone: "0637841449", salary: 150 }];
    const txn = {
      direction: "out" as const,
      amount: 150,
      currency: "USD" as const,
      counterpartyPhone: "252636666666",
      date: "2027-01-01",
    };
    expect(matchSalarySms(txn, emp, [], "2027-01", "e1").status).toBe("auto");
    expect(matchSalarySms(txn, emp, [], "2027-01").status).toBe("unmatched");
    expect(
      matchSalarySms({ ...txn, amount: 100 }, emp, [], "2027-01", "e1").reason,
    ).toBe("amount-differs");
  });
});
