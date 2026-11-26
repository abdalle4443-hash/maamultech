import { createFileRoute } from "@tanstack/react-router";
import { Plus, Printer, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  Notice,
  PageShell,
  SampleNotice,
  TableWrap,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  STANDARD_ACCOUNTS,
  allJournalEntries,
  balanceSheet,
  bookValue,
  closeYear,
  isYearClosed,
  missingStandardAccounts,
  monthlyDepreciation,
  profitAndLossFromJournal,
  reopenYear,
  runDepreciation,
  trialBalance,
} from "@/lib/double-entry";
import { formatDate, money, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { accountBalance, buildLedger, profitAndLoss, round2, summarizeInvoice } from "@/lib/school";
import { update, useAppState } from "@/lib/store";
import { ACCOUNT_TYPES, PAYMENT_METHODS, type AccountType } from "@/lib/types";

export const Route = createFileRoute("/_school/accounting")({
  head: () => pageHead("Accounting", "Money ledger, profit and loss, and the chart of accounts."),
  component: AccountingPage,
});

function AccountingPage() {
  const s = useAppState();
  const sum = useMemo(() => {
    const invs = s.invoices.map((i) => summarizeInvoice(i, s.payments));
    return {
      invoiced: round2(invs.reduce((a, i) => a + i.total, 0)),
      collected: round2(s.payments.reduce((a, p) => a + p.amount, 0)),
      owed: round2(invs.reduce((a, i) => a + i.balance, 0)),
      bank: round2(s.bankAccounts.reduce((a, b) => a + accountBalance(b, s.bankTxns), 0)),
      salaries: round2(s.employees.reduce((a, e) => a + e.salary, 0)),
      byMethod: PAYMENT_METHODS.map((m) => ({
        m,
        total: round2(s.payments.filter((p) => p.method === m).reduce((a, p) => a + p.amount, 0)),
      })),
    };
  }, [s]);

  const ledger = useMemo(() => buildLedger(s), [s]);
  const pnl = useMemo(() => profitAndLoss(s.payments, s.payrollRecords, s.bankTxns), [s]);

  const stats = [
    ["Total invoiced", sum.invoiced],
    ["Collected", sum.collected],
    ["Still owed", sum.owed],
    ["Bank balances", sum.bank],
    ["Monthly salaries", sum.salaries],
  ] as const;

  return (
    <PageShell
      module="accounting"
      description="A quick summary worked out from invoices, payments, banking and HR — plus the money ledger."
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> Print
        </Button>
      }
    >
      <SampleNotice />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {stats.map(([label, v]) => (
          <Card key={label} className="p-3 sm:p-4">
            <div className="text-xs font-semibold text-muted-foreground">{label}</div>
            <div className="mt-1 text-lg font-extrabold">{money(v)}</div>
          </Card>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Collected by payment method</CardTitle>
          <ul className="divide-y">
            {sum.byMethod.map(({ m, total }) => (
              <li key={m} className="flex justify-between py-2 text-sm">
                <span>{m}</span>
                <span className="font-bold">{money(total)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <CardTitle>Profit &amp; loss (recorded only)</CardTitle>
          <ul className="divide-y text-sm">
            <li className="flex justify-between py-2">
              <span>Income — payments collected</span>
              <span className="font-bold">{money(pnl.income)}</span>
            </li>
            <li className="flex justify-between py-2">
              <span>Expenses — salaries paid</span>
              <span className="font-bold">{money(pnl.salariesPaid)}</span>
            </li>
            <li className="flex justify-between py-2">
              <span>Expenses — paid from the bank</span>
              <span className="font-bold">{money(pnl.bankExpenses)}</span>
            </li>
            <li className="flex justify-between py-2">
              <span>Total expenses</span>
              <span className="font-bold">{money(pnl.expenses)}</span>
            </li>
            <li className="flex justify-between py-2">
              <span className="font-bold">Net (income − expenses)</span>
              <span className={`font-extrabold ${pnl.net < 0 ? "text-destructive" : ""}`}>
                {money(pnl.net)}
              </span>
            </li>
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">
            Based only on payments, salary records and bank withdrawals marked as an expense.
            Deposits and plain withdrawals just move money between cash and bank, so they are not
            income or expense.
          </p>
        </Card>
      </div>
      <Card>
        <CardTitle>Money ledger ({ledger.entries.length})</CardTitle>
        <div className="mb-3 flex flex-wrap gap-4 text-sm">
          <span>
            Money in: <strong className="text-success">{money(ledger.moneyIn)}</strong>
          </span>
          <span>
            Money out: <strong className="text-destructive">{money(ledger.moneyOut)}</strong>
          </span>
          <span>
            Net: <strong>{money(ledger.net)}</strong>
          </span>
        </div>
        {ledger.entries.length === 0 ? (
          <EmptyState>No money movements recorded yet.</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>Date</th>
                <th>Movement</th>
                <th>Description</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {ledger.entries.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap">{formatDate(e.date)}</td>
                  <td className="whitespace-nowrap">
                    {e.kind}
                    {e.internal ? " (not counted)" : ""}
                  </td>
                  <td>{e.description}</td>
                  <td
                    className={`whitespace-nowrap text-right font-bold ${e.internal ? "text-muted-foreground" : e.amount >= 0 ? "text-success" : "text-destructive"}`}
                  >
                    {e.amount >= 0 ? "+" : "−"}
                    {money(Math.abs(e.amount))}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          Money in = payments received. Money out = salaries paid + bank withdrawals marked as an
          expense. Bank deposits, plain withdrawals and transfers are listed in grey but not
          counted, so the same money is never counted twice. Purchase orders are not listed: an
          order is a promise to buy, not a payment.
        </p>
      </Card>
      <FinancialReports />
      <DepreciationCard />
      <JournalCard />
      <ClosingCard />
      <ChartOfAccounts />
    </PageShell>
  );
}

function ChartOfAccounts() {
  const s = useAppState();
  const [f, setF] = useState({ code: "", name: "", type: ACCOUNT_TYPES[0] as AccountType });

  function add(e: FormEvent) {
    e.preventDefault();
    if (!f.code.trim() || !f.name.trim()) {
      toast.error("Enter an account code and name.");
      return;
    }
    if (s.chartAccounts.some((a) => a.code === f.code.trim())) {
      toast.error(`Account code "${f.code.trim()}" already exists.`);
      return;
    }
    update((x) => ({
      ...x,
      chartAccounts: [
        ...x.chartAccounts,
        {
          id: `ca-${Date.now().toString(36)}`,
          code: f.code.trim(),
          name: f.name.trim(),
          type: f.type,
        },
      ],
    }));
    setF({ code: "", name: "", type: ACCOUNT_TYPES[0] as AccountType });
    toast.success("Account added");
  }

  return (
    <Card>
      <CardTitle>Chart of accounts ({s.chartAccounts.length})</CardTitle>
      <Notice className="mb-3">
        The accounts used by the double-entry journal below. The standard accounts (Cash, Bank,
        Unpaid fees, Tuition income, Salaries, Depreciation, Retained earnings…) are added from the
        Financial reports card.
      </Notice>
      <form
        onSubmit={add}
        className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-[100px_1fr_160px_auto]"
      >
        <Input
          className="h-10"
          placeholder="Code"
          aria-label="Account code"
          value={f.code}
          onChange={(e) => setF({ ...f, code: e.target.value })}
        />
        <Input
          className="h-10"
          placeholder="Account name"
          aria-label="Account name"
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
        <NativeSelect
          aria-label="Account type"
          value={f.type}
          onChange={(e) => setF({ ...f, type: e.target.value as (typeof ACCOUNT_TYPES)[number] })}
        >
          {ACCOUNT_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" className="h-10">
          <Plus /> Add account
        </Button>
      </form>
      {s.chartAccounts.length === 0 ? (
        <EmptyState>No accounts yet.</EmptyState>
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>Code</th>
              <th>Account</th>
              <th>Type</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {s.chartAccounts.map((a) => (
              <tr key={a.id}>
                <td className="font-mono">{a.code}</td>
                <td className="font-semibold">{a.name}</td>
                <td>{a.type}</td>
                <td>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-destructive"
                    aria-label={`Delete account ${a.name}`}
                    onClick={() => {
                      if (!window.confirm(`Delete account "${a.name}"?`)) return;
                      update((x) => ({
                        ...x,
                        chartAccounts: x.chartAccounts.filter((v) => v.id !== a.id),
                      }));
                    }}
                  >
                    <Trash2 />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
    </Card>
  );
}

/* ------------------------- Financial reports (§12) ------------------------- */

function FinancialReports() {
  const s = useAppState();
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const missing = missingStandardAccounts(s.chartAccounts);
  const tb = useMemo(() => trialBalance(s, month), [s, month]);
  const pnl = useMemo(
    () => profitAndLossFromJournal(s, `${month.slice(0, 4)}-01`, month),
    [s, month],
  );
  const bs = useMemo(() => balanceSheet(s, month), [s, month]);

  function addStandardAccounts() {
    update((x) => ({
      ...x,
      chartAccounts: [
        ...x.chartAccounts,
        ...missingStandardAccounts(x.chartAccounts).map((a) => ({
          id: `ca-${a.code}`,
          code: a.code,
          name: a.name,
          type: a.type,
        })),
      ],
    }));
    toast.success("Standard accounts added");
  }

  return (
    <Card>
      <CardTitle>Financial reports (double-entry)</CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        The journal is built from invoices, payments, salaries and bank transactions, plus manual
        entries, depreciation and closing entries. Every entry balances (debits = credits). A
        payment and the bank deposit of that same money are never both income — a deposit is a
        transfer between Cash and Bank.
      </p>
      {missing.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-sm">
            Missing accounts for the reports: {missing.map((a) => a.name).join(", ")}.
          </span>
          <Button size="sm" variant="outline" onClick={addStandardAccounts}>
            Add standard accounts
          </Button>
        </div>
      )}
      <Field label="Month">
        <Input
          className="h-10 max-w-44"
          type="month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
        />
      </Field>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div>
          <h3 className="mb-2 text-sm font-bold">Trial Balance — up to {month}</h3>
          {tb.rows.filter((r) => r.debit !== 0 || r.credit !== 0).length === 0 ? (
            <EmptyState>No journal entries yet.</EmptyState>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>Account</th>
                  <th className="text-right">Debit</th>
                  <th className="text-right">Credit</th>
                </tr>
              </thead>
              <tbody>
                {tb.rows
                  .filter((r) => r.debit !== 0 || r.credit !== 0)
                  .map((r) => (
                    <tr key={r.account.id}>
                      <td>
                        {r.account.name}{" "}
                        <span className="text-xs text-muted-foreground">({r.account.type})</span>
                      </td>
                      <td className="text-right">
                        {r.account.type === "Asset" || r.account.type === "Expense"
                          ? money(Math.max(0, r.balance))
                          : "—"}
                      </td>
                      <td className="text-right">
                        {r.account.type === "Asset" || r.account.type === "Expense"
                          ? "—"
                          : money(Math.max(0, r.balance))}
                      </td>
                    </tr>
                  ))}
                <tr className="font-extrabold">
                  <td>Total</td>
                  <td className="text-right">{money(tb.totalDebit)}</td>
                  <td className="text-right">{money(tb.totalCredit)}</td>
                </tr>
              </tbody>
            </TableWrap>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            {tb.totalDebit === tb.totalCredit
              ? "Debits = credits ✓"
              : "Debits do NOT equal credits — check the journal."}
          </p>
        </div>
        <div className="space-y-4">
          <div>
            <h3 className="mb-2 text-sm font-bold">
              Profit &amp; Loss — {month.slice(0, 4)} up to {month}
            </h3>
            <ul className="divide-y text-sm">
              <li className="flex justify-between py-2">
                <span>Income</span>
                <span className="font-bold">{money(pnl.income)}</span>
              </li>
              <li className="flex justify-between py-2">
                <span>Expenses</span>
                <span className="font-bold">{money(pnl.expenses)}</span>
              </li>
              <li className="flex justify-between py-2">
                <span className="font-bold">Net</span>
                <span className={`font-extrabold ${pnl.net < 0 ? "text-destructive" : ""}`}>
                  {money(pnl.net)}
                </span>
              </li>
            </ul>
            {pnl.byAccount.length > 0 && (
              <ul className="mt-1 divide-y text-xs text-muted-foreground">
                {pnl.byAccount.map((a) => (
                  <li key={a.name} className="flex justify-between py-1">
                    <span>
                      {a.name} ({a.type})
                    </span>
                    <span>{money(a.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-2 text-sm font-bold">Balance Sheet — as of {month}</h3>
            <ul className="divide-y text-sm">
              <li className="flex justify-between py-2">
                <span>Assets</span>
                <span className="font-bold">{money(bs.assets)}</span>
              </li>
              <li className="flex justify-between py-2">
                <span>Liabilities</span>
                <span className="font-bold">{money(bs.liabilities)}</span>
              </li>
              <li className="flex justify-between py-2">
                <span>Equity</span>
                <span className="font-bold">{money(bs.equity)}</span>
              </li>
            </ul>
            <p className="mt-1 text-xs text-muted-foreground">
              {bs.balanced
                ? "Assets = Liabilities + Equity ✓"
                : "Assets do NOT equal Liabilities + Equity — check the journal."}
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------ Depreciation (§12) ------------------------------ */

function DepreciationCard() {
  const s = useAppState();
  const [assetId, setAssetId] = useState(s.assets[0]?.id ?? "");
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const asset = s.assets.find((a) => a.id === assetId) ?? s.assets[0];
  const monthly = asset ? monthlyDepreciation(asset) : 0;

  function run() {
    if (!asset) {
      toast.error("Add an asset first (in Library).");
      return;
    }
    const res = runDepreciation(s, asset.id, month);
    if ("error" in res) {
      const messages: Record<string, string> = {
        "no-rate": "This asset has no depreciation rate. Set one in Library.",
        "already-run": `Depreciation for ${month} was already posted for this asset.`,
        closed: `The year ${month.slice(0, 4)} is closed. Reopen it first.`,
        "no-accounts": "Add the standard accounts first (Financial reports card).",
        "fully-depreciated": "This asset is fully depreciated.",
        "no-asset": "Asset not found.",
      };
      toast.error(messages[res.error] ?? "Could not post depreciation.");
      return;
    }
    update((x) => ({
      ...x,
      journalEntries: [...x.journalEntries, res.entry],
      depreciationRecords: [...x.depreciationRecords, res.record],
    }));
    toast.success(
      `Depreciation ${money(res.record.amount)} posted for ${month}. Book value now ${money(res.record.bookValueAfter)}.`,
    );
  }

  return (
    <Card>
      <CardTitle>Depreciation</CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        Straight-line: each month posts purchase value × annual rate ÷ 12 as Depreciation expense,
        against Accumulated depreciation. The book value falls each month and never goes below zero.
        Set the purchase date and annual rate on the asset in Library.
      </p>
      {s.assets.length === 0 ? (
        <EmptyState>Add an asset in Library first.</EmptyState>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto]">
            <Field label="Asset">
              <NativeSelect value={asset?.id ?? ""} onChange={(e) => setAssetId(e.target.value)}>
                {s.assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} — {money(a.value)}
                    {a.depreciationRatePct ? ` (${a.depreciationRatePct}%/yr)` : " (no rate)"}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Month">
              <Input
                className="h-10"
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </Field>
            <div className="flex items-end">
              <Button onClick={run} className="h-10">
                Run depreciation ({money(monthly)}/mo)
              </Button>
            </div>
          </div>
          {s.depreciationRecords.length === 0 ? (
            <EmptyState>No depreciation posted yet.</EmptyState>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Asset</th>
                  <th className="text-right">Amount</th>
                  <th className="text-right">Book value after</th>
                </tr>
              </thead>
              <tbody>
                {[...s.depreciationRecords]
                  .sort((a, b) => b.month.localeCompare(a.month))
                  .map((r) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap">{r.month}</td>
                      <td>{s.assets.find((a) => a.id === r.assetId)?.name ?? "—"}</td>
                      <td className="text-right">{money(r.amount)}</td>
                      <td className="text-right font-bold">{money(r.bookValueAfter)}</td>
                    </tr>
                  ))}
              </tbody>
            </TableWrap>
          )}
          <p className="text-xs text-muted-foreground">
            Book values now:{" "}
            {s.assets
              .map((a) => `${a.name} ${money(bookValue(a, s.depreciationRecords))}`)
              .join(" · ")}
          </p>
        </div>
      )}
    </Card>
  );
}

/* -------------------------------- Journal (§12) -------------------------------- */

function JournalCard() {
  const s = useAppState();
  const [date, setDate] = useState(todayISO());
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<{ accountId: string; debit: string; credit: string }[]>([
    { accountId: "", debit: "", credit: "" },
    { accountId: "", debit: "", credit: "" },
  ]);
  const entries = useMemo(() => allJournalEntries(s), [s]);
  const totalDebit = lines.reduce((a, l) => a + (Number(l.debit) || 0), 0);
  const totalCredit = lines.reduce((a, l) => a + (Number(l.credit) || 0), 0);

  function setLine(i: number, patch: Partial<(typeof lines)[number]>) {
    setLines((prev) => prev.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const parsed = lines.map((l) => ({
      accountId: l.accountId,
      debit: Number(l.debit) || 0,
      credit: Number(l.credit) || 0,
    }));
    if (parsed.some((l) => !l.accountId)) {
      toast.error("Choose an account for every line.");
      return;
    }
    if (parsed.some((l) => (l.debit > 0 && l.credit > 0) || (l.debit === 0 && l.credit === 0))) {
      toast.error("Each line must have either a debit or a credit, not both and not neither.");
      return;
    }
    if (!(totalDebit > 0) || Math.abs(totalDebit - totalCredit) > 0.009) {
      toast.error("Total debits must equal total credits and be more than 0.");
      return;
    }
    if (isYearClosed(s, date.slice(0, 4))) {
      toast.error(`The year ${date.slice(0, 4)} is closed. Reopen it first.`);
      return;
    }
    const entry = {
      id: uid(),
      date,
      month: date.slice(0, 7),
      description: description.trim() || "Manual journal entry",
      lines: parsed.map((l) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit })),
      source: "manual" as const,
      createdAt: new Date().toISOString(),
    };
    update((x) => ({ ...x, journalEntries: [...x.journalEntries, entry] }));
    setDescription("");
    setLines([
      { accountId: "", debit: "", credit: "" },
      { accountId: "", debit: "", credit: "" },
    ]);
    toast.success("Journal entry posted");
  }

  return (
    <Card>
      <CardTitle>Journal ({entries.length})</CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        Manual entries plus the entries derived from invoices, payments, salaries and banking
        (labelled “auto”). Auto entries change when the underlying record changes; manual,
        depreciation and closing entries are stored.
      </p>
      {s.chartAccounts.length === 0 ? (
        <EmptyState>Add accounts first.</EmptyState>
      ) : (
        <form onSubmit={save} className="mb-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
            <Field label="Date" required>
              <Input
                className="h-10"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <Field label="Description" required>
              <Input
                className="h-10"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Rent paid in cash"
              />
            </Field>
          </div>
          {lines.map((l, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_140px_140px_auto]">
              <NativeSelect
                aria-label="Account"
                value={l.accountId}
                onChange={(e) => setLine(i, { accountId: e.target.value })}
              >
                <option value="">Choose account</option>
                {s.chartAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name} ({a.type})
                  </option>
                ))}
              </NativeSelect>
              <Input
                className="h-10"
                type="number"
                min="0"
                step="0.01"
                placeholder="Debit"
                value={l.debit}
                onChange={(e) => setLine(i, { debit: e.target.value, credit: "" })}
              />
              <Input
                className="h-10"
                type="number"
                min="0"
                step="0.01"
                placeholder="Credit"
                value={l.credit}
                onChange={(e) => setLine(i, { credit: e.target.value, debit: "" })}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Remove line"
                disabled={lines.length <= 2}
                onClick={() => setLines((prev) => prev.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setLines((prev) => [...prev, { accountId: "", debit: "", credit: "" }])
              }
            >
              <Plus /> Add line
            </Button>
            <span className="text-sm">
              Debits {money(totalDebit)} · Credits {money(totalCredit)}{" "}
              {Math.abs(totalDebit - totalCredit) < 0.01 && totalDebit > 0 ? "✓ balanced" : ""}
            </span>
            <Button type="submit" className="h-10">
              Post entry
            </Button>
          </div>
        </form>
      )}
      {entries.length === 0 ? (
        <EmptyState>No journal entries yet.</EmptyState>
      ) : (
        <div className="max-h-96 overflow-y-auto">
          <TableWrap>
            <thead>
              <tr>
                <th>Date</th>
                <th>Description</th>
                <th>Source</th>
                <th className="text-right">Debit</th>
                <th className="text-right">Credit</th>
              </tr>
            </thead>
            <tbody>
              {[...entries].reverse().map((e) => {
                const d = e.lines.reduce((a, l) => a + l.debit, 0);
                const c = e.lines.reduce((a, l) => a + l.credit, 0);
                return (
                  <tr key={e.id}>
                    <td className="whitespace-nowrap">{formatDate(e.date)}</td>
                    <td>
                      {e.description}
                      <div className="text-xs text-muted-foreground">
                        {e.lines
                          .map(
                            (l) =>
                              `${s.chartAccounts.find((a) => a.id === l.accountId)?.name ?? "?"}: ${l.debit > 0 ? `Dr ${money(l.debit)}` : `Cr ${money(l.credit)}`}`,
                          )
                          .join(" · ")}
                      </div>
                    </td>
                    <td className="whitespace-nowrap text-xs">{e.source}</td>
                    <td className="text-right">{money(d)}</td>
                    <td className="text-right">{money(c)}</td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </div>
      )}
    </Card>
  );
}

/* -------------------------------- Closing (§12) -------------------------------- */

function ClosingCard() {
  const s = useAppState();
  const [year, setYear] = useState(String(new Date().getFullYear()));

  function close() {
    if (!/^\d{4}$/.test(year)) {
      toast.error("Enter a 4-digit year.");
      return;
    }
    const res = closeYear(s, year);
    if ("error" in res) {
      const messages: Record<string, string> = {
        "already-closed": `The year ${year} is already closed.`,
        "no-accounts": "Add the Retained earnings account first (Financial reports card).",
      };
      toast.error(messages[res.error] ?? "Could not close the year.");
      return;
    }
    update((x) => ({
      ...x,
      journalEntries: [...x.journalEntries, ...res.entries],
      closingPeriods: [...x.closingPeriods, res.period],
    }));
    toast.success(
      `Year ${year} closed. Net ${money(res.period.retainedEarnings)} carried to Retained earnings.`,
    );
  }

  function reopen(y: string) {
    if (!window.confirm(`Reopen the year ${y}? Its closing entries will be removed.`)) return;
    update((x) => ({ ...x, ...reopenYear(x, y) }));
    toast.success(`Year ${y} reopened`);
  }

  return (
    <Card>
      <CardTitle>Closing entries</CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        Closing a year moves every income and expense balance to Retained earnings and locks the
        year: no manual journal entries or depreciation can be posted for a closed year until it is
        reopened. Invoices and payments themselves are not locked — only the journal is.
      </p>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <Field label="Year to close">
          <Input
            className="h-10 w-28"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            placeholder="2026"
          />
        </Field>
        <Button onClick={close} className="h-10">
          Close year
        </Button>
      </div>
      {s.closingPeriods.length === 0 ? (
        <EmptyState>No years closed yet.</EmptyState>
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>Year</th>
              <th>Closed</th>
              <th className="text-right">Net carried to Retained earnings</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {[...s.closingPeriods]
              .sort((a, b) => b.year.localeCompare(a.year))
              .map((c) => (
                <tr key={c.id}>
                  <td className="font-semibold">{c.year}</td>
                  <td className="whitespace-nowrap">{formatDate(c.closedAt)}</td>
                  <td className="text-right font-bold">{money(c.retainedEarnings)}</td>
                  <td>
                    <Button size="sm" variant="outline" onClick={() => reopen(c.year)}>
                      Reopen
                    </Button>
                  </td>
                </tr>
              ))}
          </tbody>
        </TableWrap>
      )}
    </Card>
  );
}
