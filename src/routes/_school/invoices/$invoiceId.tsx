import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Pencil, Printer, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { PaymentForm } from "@/components/school/PaymentForm";
import { PrintReceiptButton } from "@/components/school/PaymentReceipt";
import { recordSponsorInvoicePayment } from "@/components/school/SponsorBalances";
import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  PageShell,
  RecordsOnlyNotice,
  StatusBadge,
  TableWrap,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate, money, todayISO } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { pageHead } from "@/lib/head";
import { lineAmount, summarizeInvoice } from "@/lib/school";
import { remainingDeposit } from "@/lib/sponsor-finances";
import { update, useAppState, useSession } from "@/lib/store";
import { PAYMENT_METHODS, type Invoice, type PaymentMethod, type Student } from "@/lib/types";
import { normalizeOrgType, paymentMethodsForOrg } from "@/lib/madrasa";

export const Route = createFileRoute("/_school/invoices/$invoiceId")({
  head: () => pageHead("Invoice", "Invoice details, payments and balance."),
  component: InvoiceDetail,
});

function InvoiceDetail() {
  const { invoiceId } = Route.useParams();
  const t = useT();
  const s = useAppState();
  const navigate = useNavigate();
  const inv = s.invoices.find((i) => i.id === invoiceId);

  if (!inv) {
    return (
      <PageShell module="invoices" title={t("Invoice not found")} backTo="invoices">
        <EmptyState>
          {t("This invoice does not exist (it may have been deleted).")}{" "}
          <Link to="/invoices" className="font-semibold text-primary">
            {t("Back to invoices")}
          </Link>
        </EmptyState>
      </PageShell>
    );
  }

  const sum = summarizeInvoice(inv, s.payments);
  const student = s.students.find((x) => x.id === inv.studentId);
  const cls = s.classes.find((c) => c.id === student?.classId);
  const payments = s.payments
    .filter((p) => p.invoiceId === inv.id)
    .sort((a, b) => a.date.localeCompare(b.date));

  function remove() {
    if (payments.length) {
      toast.error(t("This invoice has payments recorded. Delete those payments first."));
      return;
    }
    if (!window.confirm(t("Delete invoice {number}?", { number: inv!.number }))) return;
    update((x) => ({ ...x, invoices: x.invoices.filter((i) => i.id !== invoiceId) }));
    toast.success(t("Invoice deleted"));
    navigate({ to: "/invoices" });
  }

  return (
    <PageShell
      module="invoices"
      title={t("Invoice {number}", { number: inv.number })}
      backTo="invoices"
      actions={
        <>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer /> {t("Print")}
          </Button>
          <Button asChild variant="outline">
            <Link to="/invoices/new" search={{ edit: inv.id }}>
              <Pencil /> {t("Edit")}
            </Link>
          </Button>
          <Button variant="outline" className="text-destructive" onClick={remove}>
            <Trash2 /> {t("Delete")}
          </Button>
        </>
      }
    >
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs text-muted-foreground">{s.school.name || t("School")}</div>
            <div className="text-2xl font-extrabold">{inv.number}</div>
            <div className="mt-1">
              <StatusBadge status={sum.status} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
            <span className="text-muted-foreground">{t("Invoice Date")}</span>
            <span>{formatDate(inv.date)}</span>
            <span className="text-muted-foreground">{t("Required Date")}</span>
            <span>{formatDate(inv.requiredDate)}</span>
            <span className="text-muted-foreground">{t("Reference")}</span>
            <span>{inv.reference || "—"}</span>
            <span className="text-muted-foreground">{t("Location")}</span>
            <span>{inv.location || "—"}</span>
          </div>
        </div>
        <div className="mt-4 rounded-lg bg-muted p-3 text-sm">
          <div className="font-bold">{student?.fullName ?? t("Unknown student")}</div>
          <div className="text-muted-foreground">
            {cls?.name ?? "—"} · {t("Guardian")}: {student?.guardianName ?? "—"} ·{" "}
            {student?.phone ?? ""}
          </div>
          <div className="text-muted-foreground">{inv.address}</div>
        </div>

        <div className="mt-4">
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Description")}</th>
                <th className="hidden sm:table-cell">{t("Unit")}</th>
                <th className="text-end">{t("Qty")}</th>
                <th className="text-end">{t("Price")}</th>
                <th className="hidden text-end sm:table-cell">{t("Tax %")}</th>
                <th className="text-end">{t("Amount")}</th>
              </tr>
            </thead>
            <tbody>
              {inv.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.description}</td>
                  <td className="hidden sm:table-cell">{t(l.unit)}</td>
                  <td className="text-end">{l.quantity}</td>
                  <td className="text-end">{money(l.unitPrice)}</td>
                  <td className="hidden text-end sm:table-cell">{l.taxPct}</td>
                  <td className="text-end font-semibold">{money(lineAmount(l))}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </div>

        <div className="mt-4 ms-auto max-w-xs space-y-1.5 text-sm">
          <Line label="Sub Total" value={money(sum.subTotal)} />
          <Line label="Discount" value={`− ${money(sum.discount)}`} />
          <Line label="Tax" value={money(sum.tax)} />
          <div className="flex justify-between border-t pt-2 text-base font-extrabold">
            <span>{t("Total")}</span>
            <span>{money(sum.total)}</span>
          </div>
          <Line label="Paid" value={money(sum.paid)} />
          <div className="flex justify-between text-base font-extrabold text-destructive">
            <span>{t("Balance")}</span>
            <span>{money(sum.balance)}</span>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>{t("Payments ({count})", { count: payments.length })}</CardTitle>
        {payments.length === 0 ? (
          <EmptyState>{t("No payments recorded for this invoice.")}</EmptyState>
        ) : (
          <ul className="divide-y">
            {payments.map((p) => (
              <li key={p.id} className="flex justify-between gap-2 py-2 text-sm">
                <div>
                  <div className="font-semibold">
                    {p.number} · {t(p.method)}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {formatDate(p.date)}
                    {p.reference ? ` · ${t("Ref")} ${p.reference}` : ""}
                    {p.note ? ` · ${p.note}` : ""}
                    {p.sponsorId
                      ? ` · ${t("Sponsor")}: ${s.sponsors.find((x) => x.id === p.sponsorId)?.name ?? "—"}`
                      : ""}
                    {p.fromDeposit ? ` · ${t("From deposit")} ${money(p.fromDeposit)}` : ""}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <span className="font-bold text-success">{money(p.amount)}</span>
                  <PrintReceiptButton
                    data={{
                      schoolName: s.school.name,
                      schoolPhone: s.school.phone,
                      logoFileId: s.school.logoFileId,
                      receiptNumber: p.number,
                      studentName: student?.fullName ?? "",
                      studentIdLabel: student?.admissionNo || inv.number,
                      className: cls?.name ?? "-",
                      invoiceDate: inv.date,
                      paymentDate: p.date,
                      amount: p.amount,
                      balanceAfter: sum.balance,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="no-print">
        <CardTitle>{t("Record a payment")}</CardTitle>
        <div className="space-y-3">
          <RecordsOnlyNotice />
          <PaymentForm invoiceId={inv.id} />
        </div>
      </Card>
      <SponsorPayCard inv={inv} student={student} />
    </PageShell>
  );
}

function SponsorPayCard({ inv, student }: { inv: Invoice; student?: Student | undefined }) {
  const session = useSession();
  const t = useT();
  const s = useAppState();
  const sum = summarizeInvoice(inv, s.payments);
  const [sponsorId, setSponsorId] = useState(student?.sponsorId ?? inv.sponsorId ?? "");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("Cash");
  const [date, setDate] = useState(todayISO());
  const [error, setError] = useState("");

  if (sum.balance <= 0) return null;

  function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    if (!sponsorId) return setError(t("Choose a sponsor."));
    const res = recordSponsorInvoicePayment({
      invoiceId: inv.id,
      sponsorId,
      amount: Number(amount),
      method,
      date,
      reference: "",
      note: "",
    });
    if ("error" in res) {
      setError(
        res.error === "invoice-not-found"
          ? t("Invoice not found.")
          : t("Enter an amount between $0.01 and {max}.", { max: money(res.max ?? 0) }),
      );
      return;
    }
    toast.success(
      `${res.number}: ${money(Number(amount))} ${t("paid by sponsor")}. ` +
        (res.fromDeposit > 0
          ? t("{amount} drawn from the deposit.", { amount: money(res.fromDeposit) })
          : "") +
        (res.direct > 0 ? ` ${t("{amount} paid directly.", { amount: money(res.direct) })}` : ""),
    );
    setAmount("");
  }

  const depositLeft = sponsorId ? remainingDeposit(s, sponsorId) : 0;

  return (
    <Card className="no-print">
      <CardTitle>{t("Pay by sponsor")}</CardTitle>
      <p className="mb-3 text-xs text-muted-foreground">
        {t(
          "Mark this invoice paid by a sponsor. The amount is drawn from the sponsor's deposit first; the rest is a direct payment.",
        )}
      </p>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
        <Field label={t("Sponsor")} required>
          <NativeSelect value={sponsorId} onChange={(e) => setSponsorId(e.target.value)}>
            <option value="">{t("Choose a sponsor…")}</option>
            {s.sponsors.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field
          label={t("Amount (USD)")}
          required
          hint={`${t("Balance")} ${money(sum.balance)}${sponsorId ? ` · ${t("Deposit left")} ${money(depositLeft)}` : ""}`}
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
            <Button
              type="button"
              variant="outline"
              className="h-10"
              onClick={() => setAmount(String(sum.balance))}
            >
              {t("Full")}
            </Button>
          </div>
        </Field>
        <Field label={t("Method")} required>
          <NativeSelect value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {paymentMethodsForOrg(normalizeOrgType(session?.orgType)).map((m) => (
              <option key={m} value={m}>
                {t(m)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t("Payment date")} required>
          <Input
            className="h-10"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        {error && (
          <p className="text-sm font-semibold text-destructive sm:col-span-2" role="alert">
            {error}
          </p>
        )}
        <div className="sm:col-span-2">
          <Button type="submit" className="h-10">
            {t("Record sponsor payment")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  const t = useT();
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{t(label)}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}
