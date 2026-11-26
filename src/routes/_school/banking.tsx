import { createFileRoute } from "@tanstack/react-router";
import { Plus, Printer, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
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
import { formatDate, money, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { accountBalance, balancesWithout, round2 } from "@/lib/school";
import { update, useAppState } from "@/lib/store";
import type { BankTxnType } from "@/lib/types";

export const Route = createFileRoute("/_school/banking")({
  head: () =>
    pageHead(
      "Banking",
      "School bank accounts, deposits, withdrawals and transfers (records only).",
    ),
  component: BankingPage,
});

const TXN_TYPES: BankTxnType[] = ["Deposit", "Withdrawal", "Transfer"];

function BankingPage() {
  const s = useAppState();
  const [acc, setAcc] = useState({ name: "", bankName: "", accountNo: "", opening: "0" });
  const [txn, setTxn] = useState({
    type: "Deposit" as BankTxnType,
    accountId: "",
    toAccountId: "",
    amount: "",
    date: todayISO(),
    note: "",
    isExpense: false,
  });

  function addAccount(e: FormEvent) {
    e.preventDefault();
    const opening = Number(acc.opening);
    if (!acc.name.trim() || !acc.bankName.trim()) {
      toast.error("Enter an account name and bank name.");
      return;
    }
    if (!Number.isFinite(opening) || opening < 0) {
      toast.error("Opening balance must be 0 or more.");
      return;
    }
    update((x) => ({
      ...x,
      bankAccounts: [
        ...x.bankAccounts,
        {
          id: uid(),
          name: acc.name.trim(),
          bankName: acc.bankName.trim(),
          accountNo: acc.accountNo.trim(),
          openingBalance: round2(opening),
        },
      ],
    }));
    setAcc({ name: "", bankName: "", accountNo: "", opening: "0" });
    toast.success("Account added");
  }

  function addTxn(e: FormEvent) {
    e.preventDefault();
    const amount = Number(txn.amount);
    const accountId = txn.accountId || s.bankAccounts[0]?.id || "";
    const account = s.bankAccounts.find((a) => a.id === accountId);
    if (!account) {
      toast.error("Choose an account.");
      return;
    }
    if (!(amount > 0)) {
      toast.error("Enter an amount greater than 0.");
      return;
    }
    if (txn.type === "Transfer" && (!txn.toAccountId || txn.toAccountId === accountId)) {
      toast.error("Choose a different account to transfer to.");
      return;
    }
    if (txn.type !== "Deposit" && round2(amount) > accountBalance(account, s.bankTxns)) {
      toast.error(
        `Not enough balance. ${account.name} has ${money(accountBalance(account, s.bankTxns))}.`,
      );
      return;
    }
    update((x) => ({
      ...x,
      bankTxns: [
        ...x.bankTxns,
        {
          id: uid(),
          type: txn.type,
          accountId,
          toAccountId: txn.type === "Transfer" ? txn.toAccountId : null,
          amount: round2(amount),
          date: txn.date,
          note: txn.note.trim(),
          ...(txn.type === "Withdrawal" && txn.isExpense ? { isExpense: true } : {}),
        },
      ],
    }));
    setTxn({ ...txn, amount: "", note: "", isExpense: false });
    toast.success(`${txn.type} recorded`);
  }

  function removeTxn(id: string) {
    const negative = balancesWithout(s.bankAccounts, s.bankTxns, id).find((b) => b.balance < 0);
    if (negative) {
      toast.error(
        `Can't delete: ${negative.account.name} would end with a negative balance (${money(negative.balance)}).`,
      );
      return;
    }
    if (!window.confirm("Delete this bank transaction? Account balances will change.")) return;
    update((x) => ({ ...x, bankTxns: x.bankTxns.filter((t) => t.id !== id) }));
    toast.success("Transaction deleted");
  }

  const accName = (id: string | null) => s.bankAccounts.find((a) => a.id === id)?.name ?? "—";
  const total = round2(s.bankAccounts.reduce((a, b) => a + accountBalance(b, s.bankTxns), 0));

  return (
    <PageShell
      module="banking"
      description="Keep a record of the school's bank accounts and movements."
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> Print
        </Button>
      }
    >
      <Notice tone="records">
        <strong>Records only.</strong> Nothing here connects to a real bank — it is a notebook of
        what happened.
      </Notice>
      <SampleNotice />
      <Card>
        <CardTitle>Accounts · total {money(total)}</CardTitle>
        {s.bankAccounts.length === 0 ? (
          <EmptyState>No bank accounts yet.</EmptyState>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {s.bankAccounts.map((a) => (
              <div key={a.id} className="rounded-lg border p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold">{a.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {a.bankName}
                      {a.accountNo && ` · ${a.accountNo}`}
                    </div>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-destructive"
                    aria-label={`Delete ${a.name}`}
                    onClick={() => {
                      if (s.bankTxns.some((t) => t.accountId === a.id || t.toAccountId === a.id)) {
                        toast.error("This account has transactions, so it can't be deleted.");
                        return;
                      }
                      if (!window.confirm(`Delete account "${a.name}"?`)) return;
                      update((x) => ({
                        ...x,
                        bankAccounts: x.bankAccounts.filter((b) => b.id !== a.id),
                      }));
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
                <div className="mt-2 text-xl font-extrabold">
                  {money(accountBalance(a, s.bankTxns))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>New account</CardTitle>
          <form onSubmit={addAccount} className="grid grid-cols-2 gap-3">
            <Field label="Account name" required>
              <Input
                className="h-10"
                placeholder="e.g. Main account"
                value={acc.name}
                onChange={(e) => setAcc({ ...acc, name: e.target.value })}
              />
            </Field>
            <Field label="Bank" required>
              <Input
                className="h-10"
                value={acc.bankName}
                onChange={(e) => setAcc({ ...acc, bankName: e.target.value })}
              />
            </Field>
            <Field label="Account number">
              <Input
                className="h-10"
                value={acc.accountNo}
                onChange={(e) => setAcc({ ...acc, accountNo: e.target.value })}
              />
            </Field>
            <Field label="Opening balance">
              <Input
                className="h-10"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={acc.opening}
                onChange={(e) => setAcc({ ...acc, opening: e.target.value })}
              />
            </Field>
            <Button type="submit" className="col-span-2 h-10">
              <Plus /> Add account
            </Button>
          </form>
        </Card>
        <Card>
          <CardTitle>New transaction</CardTitle>
          {s.bankAccounts.length === 0 ? (
            <EmptyState>Add an account first.</EmptyState>
          ) : (
            <form onSubmit={addTxn} className="grid grid-cols-2 gap-3">
              <Field label="Type" required>
                <NativeSelect
                  value={txn.type}
                  onChange={(e) => setTxn({ ...txn, type: e.target.value as BankTxnType })}
                >
                  {TXN_TYPES.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </NativeSelect>
              </Field>
              <Field label={txn.type === "Transfer" ? "From account" : "Account"} required>
                <NativeSelect
                  value={txn.accountId || s.bankAccounts[0]?.id}
                  onChange={(e) => setTxn({ ...txn, accountId: e.target.value })}
                >
                  {s.bankAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              {txn.type === "Transfer" && (
                <Field label="To account" required className="col-span-2">
                  <NativeSelect
                    value={txn.toAccountId}
                    onChange={(e) => setTxn({ ...txn, toAccountId: e.target.value })}
                  >
                    <option value="">Choose…</option>
                    {s.bankAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              )}
              <Field label="Amount (USD)" required>
                <Input
                  className="h-10"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={txn.amount}
                  onChange={(e) => setTxn({ ...txn, amount: e.target.value })}
                />
              </Field>
              <Field label="Date" required>
                <Input
                  className="h-10"
                  type="date"
                  value={txn.date}
                  onChange={(e) => setTxn({ ...txn, date: e.target.value })}
                />
              </Field>
              <Field label="Note" className="col-span-2">
                <Input
                  className="h-10"
                  value={txn.note}
                  onChange={(e) => setTxn({ ...txn, note: e.target.value })}
                />
              </Field>
              {txn.type === "Withdrawal" && (
                <label className="col-span-2 flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4"
                    checked={txn.isExpense}
                    onChange={(e) => setTxn({ ...txn, isExpense: e.target.checked })}
                  />
                  <span>
                    This money was <b>spent</b> (an expense). Leave unticked when you only took it
                    out as cash. Do not tick for salaries — record those in HR.
                  </span>
                </label>
              )}
              <Button type="submit" className="col-span-2 h-10">
                <Plus /> Record {txn.type.toLowerCase()}
              </Button>
            </form>
          )}
        </Card>
      </div>

      <Card>
        <CardTitle>Transactions ({s.bankTxns.length})</CardTitle>
        {s.bankTxns.length === 0 ? (
          <EmptyState>No transactions yet.</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Account</th>
                <th className="hidden sm:table-cell">Note</th>
                <th className="text-right">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {[...s.bankTxns]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((t) => (
                  <tr key={t.id}>
                    <td className="whitespace-nowrap">{formatDate(t.date)}</td>
                    <td>
                      {t.type}
                      {t.isExpense ? " (expense)" : ""}
                    </td>
                    <td>
                      {t.type === "Transfer"
                        ? `${accName(t.accountId)} → ${accName(t.toAccountId)}`
                        : accName(t.accountId)}
                    </td>
                    <td className="hidden sm:table-cell">{t.note || "—"}</td>
                    <td
                      className={`whitespace-nowrap text-right font-bold ${t.type === "Deposit" ? "text-success" : t.type === "Withdrawal" ? "text-destructive" : ""}`}
                    >
                      {money(t.amount)}
                    </td>
                    <td>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        aria-label="Delete transaction"
                        onClick={() => removeTxn(t.id)}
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
    </PageShell>
  );
}
