import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  classifyTransaction,
  expenseReport,
  groupUndecidedByPhone,
  moneyReport,
  moneyReportCsv,
  reportRange,
  scopeRuleFor,
  summarizeMobileMoney,
  type ReportableRow,
} from "@/lib/mobile-money";
import { canUseFinance } from "@/lib/permissions";

const payee = {
  id: "p1",
  name: "Mulkiilaha",
  phone: "252634444444",
  category: "rent" as const,
  expectedAmount: 200,
  dayOfMonth: 1,
};

describe("Phase 30 classification", () => {
  it("registered payee outgoing auto-classifies school + category, no notification", () => {
    const c = classifyTransaction({
      direction: "out",
      counterpartyPhone: "0634444444",
      payees: [payee],
    });
    expect(c).toMatchObject({ scope: "school", category: "rent", notify: false, registered: true });
  });

  it("water/internet payees keep their category", () => {
    for (const category of ["water", "internet", "electricity"] as const) {
      const c = classifyTransaction({
        direction: "out",
        counterpartyPhone: payee.phone,
        payees: [{ ...payee, category }],
      });
      expect(c.category).toBe(category);
      expect(c.scope).toBe("school");
    }
  });

  it("remembered number auto-classifies both ways, no notification", () => {
    const rules = [{ phone: "252635555555", scope: "personal" as const }];
    expect(scopeRuleFor("0635555555", rules)?.scope).toBe("personal");
    const c = classifyTransaction({
      direction: "in",
      counterpartyPhone: "0635555555",
      scopeRules: rules,
    });
    expect(c).toMatchObject({ scope: "personal", notify: false, reason: "remembered-number" });
    const school = classifyTransaction({
      direction: "out",
      counterpartyPhone: "0635555555",
      scopeRules: [{ phone: "252635555555", scope: "school" }],
    });
    expect(school.scope).toBe("school");
  });

  it("registered person (guardian/teacher) undecided + notification", () => {
    const c = classifyTransaction({
      direction: "in",
      counterpartyPhone: "0636666666",
      registeredPhones: [{ phone: "252636666666", name: "Waalid Axmed" }],
    });
    expect(c).toMatchObject({
      scope: "undecided",
      notify: true,
      registered: true,
      personName: "Waalid Axmed",
    });
  });

  it("unknown money is undecided + notification; auto-matched fee is school", () => {
    expect(
      classifyTransaction({ direction: "out", counterpartyPhone: "0637777777" }),
    ).toMatchObject({ scope: "undecided", notify: true, registered: false });
    expect(
      classifyTransaction({
        direction: "in",
        counterpartyPhone: "0637777777",
        autoMatchedPayment: true,
      }),
    ).toMatchObject({ scope: "school", notify: false });
    expect(
      classifyTransaction({ direction: "out", counterpartyPhone: "0637777777", autoSalary: true }),
    ).toMatchObject({ scope: "school", category: "salary", notify: false });
  });

  it("learned outgoing recipient is school with its category", () => {
    const c = classifyTransaction({
      direction: "out",
      counterpartyPhone: "0638888888",
      learnedRecipients: [{ phone: "252638888888", category: "electricity" }],
    });
    expect(c).toMatchObject({ scope: "school", category: "electricity", notify: false });
  });
});

const row = (over: Partial<ReportableRow>): ReportableRow => ({
  direction: "in",
  amount: 15,
  currency: "USD",
  category: null,
  status: "matched",
  date: "2027-01-01",
  createdAt: "2027-01-01T08:00:00Z",
  scope: "school",
  ...over,
});

describe("Phase 30 school-only totals, history data and reports", () => {
  const rows: ReportableRow[] = [
    row({ amount: 100 }),
    row({ amount: 50, scope: "personal" }),
    row({ amount: 25, scope: "undecided", status: "unmatched" }),
    row({ direction: "out", amount: 200, category: "rent" }),
    row({ direction: "out", amount: 30, category: "water" }),
    row({ direction: "out", amount: 999, category: "rent", scope: "personal" }),
    row({
      direction: "out",
      amount: 263.1,
      category: null,
      scope: "undecided",
      status: "unmatched",
    }),
  ];

  it("summary counts school only", () => {
    const s = summarizeMobileMoney(
      rows.map((r) => ({ ...r, provider: "zaad" as const, balanceAfter: null })),
    );
    expect(s.receivedUsd).toBe(100);
    expect(s.sentUsd).toBe(230);
  });

  it("expense report counts school only", () => {
    const e = expenseReport(rows, "2027-01");
    expect(e.totalUsd).toBe(230);
    expect(e.rows.map((r) => r.category)).toEqual(["rent", "water"]);
  });

  it("daily/weekly/monthly ranges and school-only report", () => {
    // 2027-01-01 is a Friday; its Mon-Sun week is 2026-12-28..2027-01-03.
    expect(reportRange("daily", "2027-01-01")).toEqual({ from: "2027-01-01", to: "2027-01-01" });
    expect(reportRange("weekly", "2027-01-01")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(reportRange("monthly", "2027-01-15")).toEqual({ from: "2027-01-01", to: "2027-01-31" });
    for (const period of ["daily", "weekly", "monthly"] as const) {
      const r = moneyReport(rows, period, "2027-01-01");
      expect(r.receivedUsd).toBe(100);
      expect(r.sentUsd).toBe(230);
      expect(r.netUsd).toBe(-130);
      expect(r.feesUsd).toBe(100);
      expect(r.count).toBe(3);
      expect(r.byCategory.map((c) => c.category)).toEqual(["rent", "water"]);
    }
    expect(moneyReportCsv(moneyReport(rows, "monthly", "2027-01-01"))).toContain("rent,200,0,1");
  });

  it("backlog groups by number for bulk classification", () => {
    const groups = groupUndecidedByPhone([
      { counterpartyPhone: "252631111111", amount: 10, currency: "USD" as const },
      { counterpartyPhone: "0631111111", amount: 5, currency: "USD" as const },
      { counterpartyPhone: "252632222222", amount: 7000, currency: "SLSH" as const },
    ]);
    expect(groups[0]).toMatchObject({ phone: "252631111111", count: 2, totalUsd: 15 });
    expect(groups[1]).toMatchObject({ count: 1, totalSlsh: 7000 });
  });
});

describe("Phase 30 RBAC + paste UI removed", () => {
  it("finance roles only: teacher/parent/student cannot use notifications/payees/reports", () => {
    expect(canUseFinance("school_admin")).toBe(true);
    expect(canUseFinance("cashier")).toBe(true);
    for (const role of ["teacher", "parent", "student", null, undefined, "user"])
      expect(canUseFinance(role)).toBe(false);
  });

  it("server endpoints enforce finance role and paste UI is gone", () => {
    const server = readFileSync("src/lib/backend.server.ts", "utf8");
    for (const fn of [
      "postgresClassifyMobileMoney",
      "postgresUpdateMoneyNotification",
      "postgresSaveMobileMoneyPayee",
      "postgresDeleteMobileMoneyPayee",
    ]) {
      const at = server.indexOf(`export const ${fn}`);
      expect(at).toBeGreaterThan(-1);
      expect(server.slice(at, at + 600)).toContain("requireFinanceRole(user.role)");
    }
    const page = readFileSync("src/routes/_school/mobile-money.tsx", "utf8");
    expect(page).not.toContain("Paste payment SMS");
    expect(page).not.toContain("importMobileMoneySms");
    expect(page).toContain("Money notifications");
    expect(page).toContain("Registered payees");
    // Backend ingest stays: phone app still forwards SMS.
    expect(server).toContain("importMobileMoneySmsForSchool");
    expect(page).toContain("Phone app (automatic SMS)");
  });
});
