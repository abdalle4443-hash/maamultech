import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Field, NativeSelect } from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { money, todayISO, uid } from "@/lib/format";
import { issueNumber, round2, summarizeInvoice, validatePayment } from "@/lib/school";
import { getState, update, useAppState, useSession } from "@/lib/store";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/types";
import { normalizeOrgType, paymentMethodsForOrg } from "@/lib/madrasa";
import { useT } from "@/lib/i18n";

/** Records a payment against an invoice. Records only — no money moves. */
export function PaymentForm({
  invoiceId,
  onRecorded,
}: {
  invoiceId?: string;
  onRecorded?: () => void;
}) {
  const t = useT();
  const s = useAppState();
  const session = useSession();
  const outstanding = useMemo(
    () =>
      s.invoices
        .map((inv) => ({ inv, sum: summarizeInvoice(inv, s.payments) }))
        .filter((x) => x.sum.balance > 0)
        .sort((a, b) => a.inv.number.localeCompare(b.inv.number)),
    [s.invoices, s.payments],
  );
  const [selected, setSelected] = useState(invoiceId ?? "");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("Cash");
  const [date, setDate] = useState(todayISO());
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const current = outstanding.find((x) => x.inv.id === selected);
  const studentName = (id: string) =>
    s.students.find((st) => st.id === id)?.fullName ?? t("Unknown");

  function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!selected) return setError(t("Choose an invoice."));
    if (!date) return setError(t("Payment date is required."));
    const value = Number(amount);
    // Re-check against the freshest stored data to prevent overpayment.
    const fresh = getState();
    const inv = fresh.invoices.find((i) => i.id === selected);
    if (!inv) return setError(t("Invoice not found."));
    const { balance } = summarizeInvoice(inv, fresh.payments);
    const err = validatePayment(value, balance);
    if (err) return setError(err);
    let number = "";
    update((x) => {
      const issued = issueNumber(
        x.counters,
        "PAY",
        x.payments.map((p) => p.number),
      );
      number = issued.number;
      return {
        ...x,
        counters: issued.counters,
        payments: [
          ...x.payments,
          {
            id: uid(),
            number: issued.number,
            invoiceId: selected,
            amount: round2(value),
            method,
            date,
            reference: reference.trim(),
            note: note.trim(),
            createdAt: new Date().toISOString(),
          },
        ],
      };
    });
    const after = round2(balance - value);
    toast.success(
      t("{number} recorded: {amount} ({method}).", {
        number,
        amount: money(value),
        method: t(method),
      }) +
        " " +
        (after > 0
          ? t("Remaining balance {amount}.", { amount: money(after) })
          : t("Invoice is now Paid.")),
    );
    setAmount("");
    setReference("");
    setNote("");
    if (!invoiceId) setSelected("");
    onRecorded?.();
  }

  if (invoiceId && !current) {
    return (
      <p className="text-sm font-semibold text-success">
        {t("This invoice is fully paid. No balance remains.")}
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      {!invoiceId && (
        <Field label="Invoice" required className="sm:col-span-2">
          <NativeSelect value={selected} onChange={(e) => setSelected(e.target.value)}>
            <option value="">
              {outstanding.length
                ? t("Choose an outstanding invoice")
                : t("No outstanding invoices")}
            </option>
            {outstanding.map(({ inv, sum }) => (
              <option key={inv.id} value={inv.id}>
                {inv.number} — {studentName(inv.studentId)} — {t("Balance")} {money(sum.balance)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      {current && (
        <div className="grid grid-cols-3 gap-2 rounded-lg bg-muted p-3 text-sm sm:col-span-2">
          <div>
            <div className="text-xs text-muted-foreground">{t("Total")}</div>
            <div className="font-bold">{money(current.sum.total)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">{t("Paid")}</div>
            <div className="font-bold">{money(current.sum.paid)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">{t("Balance")}</div>
            <div className="font-bold text-destructive">{money(current.sum.balance)}</div>
          </div>
        </div>
      )}
      <Field
        label="Amount (USD)"
        required
        hint={current ? t("Maximum {amount}", { amount: money(current.sum.balance) }) : undefined}
      >
        <div className="flex gap-2">
          <Input
            className="h-10"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          {current && (
            <Button
              type="button"
              variant="outline"
              className="h-10"
              onClick={() => setAmount(String(current.sum.balance))}
            >
              {t("Full")}
            </Button>
          )}
        </div>
      </Field>
      <Field label="Method" required>
        <NativeSelect value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
          {paymentMethodsForOrg(normalizeOrgType(session?.orgType)).map((m) => (
            <option key={m} value={m}>
              {t(m)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Payment date" required>
        <Input
          className="h-10"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
      <Field label="Reference" hint="e.g. E-Dahab/Zaad transaction ID or receipt no.">
        <Input className="h-10" value={reference} onChange={(e) => setReference(e.target.value)} />
      </Field>
      <Field label="Note" className="sm:col-span-2">
        <Input className="h-10" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {error && (
        <p className="text-sm font-semibold text-destructive sm:col-span-2" role="alert">
          {error}
        </p>
      )}
      <div className="sm:col-span-2">
        <Button type="submit" className="h-10 w-full sm:w-auto" disabled={!outstanding.length}>
          {t("Record payment")}
        </Button>
      </div>
    </form>
  );
}
