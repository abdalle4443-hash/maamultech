import { createFileRoute, Link } from "@tanstack/react-router";
import { Pencil, Printer, Search, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { PaymentForm } from "@/components/school/PaymentForm";
import { PrintReceiptButton } from "@/components/school/PaymentReceipt";
import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  PageShell,
  RecordsOnlyNotice,
  TableWrap,
} from "@/components/school/ui";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ExportButtons } from "@/components/school/ExportButtons";
import { Button } from "@/components/ui/button";
import { formatDate, money, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import {
  invoiceTotals,
  issueNumber,
  round2,
  summarizeInvoice,
  validatePaymentEdit,
} from "@/lib/school";
import { supplierSummary } from "@/lib/supplier-balances";
import { update, useAppState, useSession } from "@/lib/store";
import {
  applySalaryAdvanceDeduction,
  drawStudentAdvance,
  normalizeOrgType,
  paymentMethodsForOrg,
  salaryAdvanceBalance,
  salaryAdvanceDeductionForMonth,
  studentAdvanceBalance,
} from "@/lib/madrasa";
import {
  EXTRA_PAYMENT_KINDS,
  type ExtraPaymentKind,
  type Payment,
  type PaymentMethod,
} from "@/lib/types";

export const Route = createFileRoute("/_school/payments")({
  head: () =>
    pageHead("Payments", "Record payments against invoices. Records only — no money is moved."),
  component: PaymentsPage,
});

function PaymentsPage() {
  const s = useAppState();
  const session = useSession();
  const t = useT();
  const [method, setMethod] = useState("");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Payment | null>(null);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return s.payments
      .filter((p) => !method || p.method === method)
      .map((p) => {
        const inv = s.invoices.find((i) => i.id === p.invoiceId);
        const st = s.students.find((x) => x.id === inv?.studentId);
        return {
          p,
          inv,
          student: st?.fullName ?? "Unknown student",
          studentObj: st,
          className: s.classes.find((c) => c.id === st?.classId)?.name ?? "-",
        };
      })
      .filter(
        (r) =>
          !term ||
          r.student.toLowerCase().includes(term) ||
          (r.inv?.number ?? "").toLowerCase().includes(term) ||
          r.p.number.toLowerCase().includes(term) ||
          r.p.method.toLowerCase().includes(term),
      )
      .sort((a, b) => (b.p.date + b.p.number).localeCompare(a.p.date + a.p.number));
  }, [s, method, q]);
  const total = round2(rows.reduce((a, r) => a + r.p.amount, 0));

  function remove(id: string, number: string) {
    if (
      !window.confirm(
        t("Delete payment record {number}? The invoice balance will go back up.", { number }),
      )
    )
      return;
    update((x) => ({ ...x, payments: x.payments.filter((p) => p.id !== id) }));
    toast.success(t("Payment record deleted"));
  }

  return (
    <PageShell
      module="payments"
      description="Record payments made by Cash, E-Dahab, Zaad, Bank or Others."
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <RecordsOnlyNotice />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
        <Card>
          <CardTitle>{t("Record payment")}</CardTitle>
          <PaymentForm />
          <p className="mt-3 text-xs text-muted-foreground">
            {t(
              "Invoice status updates automatically: Unpaid → Partial → Paid. Payments larger than the remaining balance are blocked.",
            )}
          </p>
        </Card>
        <Card>
          <CardTitle
            right={
              <NativeSelect
                className="h-9 w-40"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                aria-label={t("Filter by method")}
              >
                <option value="">{t("All methods")}</option>
                {paymentMethodsForOrg(normalizeOrgType(session?.orgType)).map((m) => (
                  <option key={m} value={m}>
                    {t(m)}
                  </option>
                ))}
              </NativeSelect>
            }
          >
            Payment records ({rows.length}) · {money(total)}
          </CardTitle>
          <div className="relative mb-3">
            <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-10 ps-9"
              placeholder={t("Search student, invoice no. or payment no.")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div className="mb-3 flex justify-end">
            <ExportButtons
              filename="payments"
              title={t("Payments")}
              columns={["No.", "Date", "Student", "Invoice", "Method", "Amount"]}
              rows={rows.map(({ p, inv, student }) => [
                p.number,
                p.date,
                student,
                inv?.number ?? "—",
                p.method,
                p.amount,
              ])}
            />
          </div>
          {rows.length === 0 ? (
            <EmptyState>{t("No payments recorded.")}</EmptyState>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>{t("No.")}</th>
                  <th className="hidden sm:table-cell">{t("Date")}</th>
                  <th>{t("Student")}</th>
                  <th className="hidden sm:table-cell">{t("Invoice")}</th>
                  <th>{t("Method")}</th>
                  <th className="text-end">{t("Amount")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const { p, inv, student } = r;
                  return (
                    <tr key={p.id}>
                      <td className="whitespace-nowrap font-semibold">{p.number}</td>
                      <td className="hidden whitespace-nowrap sm:table-cell">
                        {formatDate(p.date)}
                      </td>
                      <td>{student}</td>
                      <td className="hidden sm:table-cell">
                        {inv ? (
                          <Link
                            to="/invoices/$invoiceId"
                            params={{ invoiceId: inv.id }}
                            className="text-primary underline"
                          >
                            {inv.number}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="whitespace-nowrap">{t(p.method)}</td>
                      <td className="whitespace-nowrap text-end font-bold text-success">
                        {money(p.amount)}
                      </td>
                      <td className="whitespace-nowrap">
                        {r.inv && (
                          <PrintReceiptButton
                            data={{
                              schoolName: s.school.name,
                              schoolPhone: s.school.phone,
                              logoFileId: s.school.logoFileId,
                              receiptNumber: p.number,
                              studentName: r.student,
                              studentIdLabel: r.studentObj?.admissionNo || r.inv.number,
                              className: r.className,
                              invoiceDate: r.inv.date,
                              paymentDate: p.date,
                              amount: p.amount,
                              balanceAfter: summarizeInvoice(r.inv, s.payments).balance,
                            }}
                          />
                        )}
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={t("Edit {number}", { number: p.number })}
                          onClick={() => setEditing(p)}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="text-destructive"
                          aria-label={t("Delete {number}", { number: p.number })}
                          onClick={() => remove(p.id, p.number)}
                        >
                          <Trash2 />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </div>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit payment {editing?.number}</DialogTitle>
          </DialogHeader>
          {editing && <EditPaymentForm payment={editing} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
      <OtherPayments />
      {normalizeOrgType(session?.orgType) === "madrasa" && <MadrasaAdvances />}
      <SupplierBalances />
    </PageShell>
  );
}

function EditPaymentForm({ payment, onDone }: { payment: Payment; onDone: () => void }) {
  const t = useT();
  const s = useAppState();
  const session = useSession();
  const [amount, setAmount] = useState(String(payment.amount));
  const [method, setMethod] = useState<PaymentMethod>(payment.method);
  const [date, setDate] = useState(payment.date);
  const [reference, setReference] = useState(payment.reference);
  const [note, setNote] = useState(payment.note);

  function save(e: FormEvent) {
    e.preventDefault();
    const inv = s.invoices.find((i) => i.id === payment.invoiceId);
    if (!inv) {
      toast.error(t("The invoice for this payment no longer exists."));
      return;
    }
    const others = round2(
      s.payments
        .filter((p) => p.invoiceId === inv.id && p.id !== payment.id)
        .reduce((a, p) => a + p.amount, 0),
    );
    const value = Number(amount);
    const error = validatePaymentEdit(value, invoiceTotals(inv).total, others);
    if (error) {
      toast.error(error);
      return;
    }
    if (!date) {
      toast.error(t("Payment date is required."));
      return;
    }
    update((x) => ({
      ...x,
      payments: x.payments.map((p) =>
        p.id === payment.id
          ? {
              ...p,
              amount: round2(value),
              method,
              date,
              reference: reference.trim(),
              note: note.trim(),
            }
          : p,
      ),
    }));
    toast.success(t("Payment {number} updated", { number: payment.number }));
    onDone();
  }

  return (
    <form onSubmit={save} className="grid gap-3">
      <Field label="Amount (USD)" required>
        <Input
          className="h-10"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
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
      <Field label="Date" required>
        <Input
          className="h-10"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </Field>
      <Field label="Reference">
        <Input className="h-10" value={reference} onChange={(e) => setReference(e.target.value)} />
      </Field>
      <Field label="Note">
        <Input className="h-10" value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit">{t("Save changes")}</Button>
      </div>
    </form>
  );
}

/* ----------- Other payments: Employee Advance / Dividends / Customer Advance (Phase 3) ----------- */

function OtherPayments() {
  const s = useAppState();
  const session = useSession();
  const t = useT();
  const isMadrasa = normalizeOrgType(session?.orgType) === "madrasa";
  const [f, setF] = useState({
    kind: "Employee Advance" as ExtraPaymentKind,
    employeeId: "",
    studentId: "",
    name: "",
    amount: "",
    method: "Cash" as PaymentMethod,
    date: todayISO(),
    note: "",
    months: "2",
  });

  function add(e: FormEvent) {
    e.preventDefault();
    const amount = Number(f.amount);
    if (!(amount > 0)) {
      toast.error(t("Enter an amount greater than 0."));
      return;
    }
    if (!f.date) {
      toast.error(t("Enter the payment date."));
      return;
    }
    let name = f.name.trim();
    let employeeId: string | null = null;
    let studentId: string | null = null;
    if (f.kind === "Employee Advance") {
      const emp = s.employees.find((x) => x.id === f.employeeId);
      if (!emp) {
        toast.error(t("Choose a staff member."));
        return;
      }
      employeeId = emp.id;
      name = emp.fullName;
    } else if (f.kind === "Customer Advance") {
      const st = s.students.find((x) => x.id === f.studentId);
      if (!st) {
        toast.error(t("Choose a student."));
        return;
      }
      studentId = st.id;
      name = st.fullName;
    } else if (!name) {
      toast.error(t("Enter who the dividend is for."));
      return;
    }
    const created = new Date().toISOString();
    update((x) => {
      const issued = issueNumber(
        x.counters,
        "XP",
        x.extraPayments.map((v) => v.number),
      );
      return {
        ...x,
        counters: issued.counters,
        extraPayments: [
          ...x.extraPayments,
          {
            id: uid(),
            number: issued.number,
            kind: f.kind,
            employeeId,
            studentId,
            name,
            amount: round2(amount),
            method: f.method,
            date: f.date,
            note: f.note.trim(),
            createdAt: created,
            ...(f.kind === "Employee Advance"
              ? { months: Math.max(1, Math.min(24, Number(f.months) || 1)), deductedMonths: [] }
              : {}),
          },
        ],
      };
    });
    setF({
      kind: "Employee Advance",
      employeeId: "",
      studentId: "",
      name: "",
      amount: "",
      method: "Cash",
      date: todayISO(),
      note: "",
      months: "2",
    });
    toast.success(t("Payment recorded"));
  }

  const list = [...s.extraPayments].sort((a, b) => b.date.localeCompare(a.date));
  const totalByKind = (kind: ExtraPaymentKind) =>
    round2(list.filter((v) => v.kind === kind).reduce((a, v) => a + v.amount, 0));

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
      <Card>
        <CardTitle>{t("Other payment")}</CardTitle>
        <p className="mb-3 text-sm text-muted-foreground">
          {t(
            "Advances and dividends are records only — no money is moved. An employee advance is taken from a future salary; a customer advance is money a family pays ahead.",
          )}
        </p>
        <form onSubmit={add} className="grid grid-cols-2 gap-3">
          <Field label="Type" required className="col-span-2">
            <NativeSelect
              value={f.kind}
              onChange={(e) => setF({ ...f, kind: e.target.value as ExtraPaymentKind })}
            >
              {EXTRA_PAYMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(k)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          {f.kind === "Employee Advance" ? (
            <Field label="Staff member" required className="col-span-2">
              <NativeSelect
                value={f.employeeId}
                onChange={(e) => setF({ ...f, employeeId: e.target.value })}
              >
                <option value="">{t("Choose a staff member…")}</option>
                {s.employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName} — {t(e.role)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : f.kind === "Customer Advance" ? (
            <Field label="Student" required className="col-span-2">
              <NativeSelect
                value={f.studentId}
                onChange={(e) => setF({ ...f, studentId: e.target.value })}
              >
                <option value="">{t("Choose a student…")}</option>
                {s.students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName} — {st.admissionNo}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : (
            <Field label="Paid to" required className="col-span-2">
              <Input
                className="h-10"
                value={f.name}
                onChange={(e) => setF({ ...f, name: e.target.value })}
                placeholder={t("e.g. School owner")}
              />
            </Field>
          )}
          <Field label="Amount (USD)" required>
            <Input
              className="h-10"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: e.target.value })}
            />
          </Field>
          {f.kind === "Employee Advance" && (
            <Field label={t("Months advanced")}>
              <Input
                className="h-10"
                type="number"
                min="1"
                max="24"
                value={f.months}
                onChange={(e) => setF({ ...f, months: e.target.value })}
              />
            </Field>
          )}
          <Field label="Method" required>
            <NativeSelect
              value={f.method}
              onChange={(e) => setF({ ...f, method: e.target.value as PaymentMethod })}
            >
              {paymentMethodsForOrg(normalizeOrgType(session?.orgType)).map((m) => (
                <option key={m} value={m}>
                  {t(m)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Date" required>
            <Input
              className="h-10"
              type="date"
              value={f.date}
              onChange={(e) => setF({ ...f, date: e.target.value })}
            />
          </Field>
          <Field label="Note">
            <Input
              className="h-10"
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </Field>
          <Button type="submit" className="col-span-2 h-10">
            {t("Record payment")}
          </Button>
        </form>
      </Card>
      <Card>
        <CardTitle>{t("Other payments ({count})", { count: list.length })}</CardTitle>
        <p className="mb-3 text-sm text-muted-foreground">
          {t("Employee advances")} {money(totalByKind("Employee Advance"))} · {t("Dividends")}{" "}
          {money(totalByKind("Dividends"))} · {t("Customer advances")}{" "}
          {money(totalByKind("Customer Advance"))}
        </p>
        {list.length === 0 ? (
          <EmptyState>{t("No other payments recorded.")}</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>{t("No.")}</th>
                <th className="hidden sm:table-cell">{t("Date")}</th>
                <th>{t("Type")}</th>
                <th>{t("For")}</th>
                <th className="text-end">{t("Amount")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((v) => (
                <tr key={v.id}>
                  <td className="whitespace-nowrap font-semibold">{v.number}</td>
                  <td className="hidden whitespace-nowrap sm:table-cell">{formatDate(v.date)}</td>
                  <td>{t(v.kind)}</td>
                  <td>
                    {v.name}
                    <span className="block text-xs text-muted-foreground">{t(v.method)}</span>
                    {v.kind === "Employee Advance" && v.employeeId && (
                      <span className="block text-xs text-muted-foreground">
                        {t("Advance balance")}:{" "}
                        {money(salaryAdvanceBalance(s.extraPayments, v.employeeId))}
                      </span>
                    )}
                    {v.kind === "Customer Advance" && v.studentId && (
                      <span className="block text-xs text-muted-foreground">
                        {t("Advance balance")}:{" "}
                        {money(studentAdvanceBalance(s.extraPayments, v.studentId))}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap text-end font-bold">{money(v.amount)}</td>
                  <td>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={t("Delete {number}", { number: v.number })}
                      onClick={() => {
                        if (
                          !window.confirm(
                            t("Delete payment record {number}?", { number: v.number }),
                          )
                        )
                          return;
                        update((x) => ({
                          ...x,
                          extraPayments: x.extraPayments.filter((y) => y.id !== v.id),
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
    </div>
  );
}

/** Phase 33 madrasa: salary payment with advance deduction + applying
 *  a student's fee advance (hormarin) to their oldest open invoice. */
function MadrasaAdvances() {
  const s = useAppState();
  const t = useT();
  const [employeeId, setEmployeeId] = useState("");
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [studentId, setStudentId] = useState("");
  const emp = s.employees.find((e) => e.id === employeeId);
  const deduction = emp
    ? salaryAdvanceDeductionForMonth(s.extraPayments, emp.id, month)
    : { total: 0, advanceIds: [] as string[] };
  const advanceBal = studentId ? studentAdvanceBalance(s.extraPayments, studentId) : 0;

  function paySalary(e: FormEvent) {
    e.preventDefault();
    if (!emp || !month) return;
    if (s.payrollRecords.some((r) => r.employeeId === emp.id && r.month === month)) {
      toast.error(t("Salary already recorded for this month."));
      return;
    }
    const net = Math.max(0, round2(emp.salary - deduction.total));
    update((x) => ({
      ...x,
      payrollRecords: [
        ...x.payrollRecords,
        {
          id: uid(),
          employeeId: emp.id,
          month,
          amount: net,
          paidOn: todayISO(),
          note: deduction.total > 0 ? `Advance deduction ${money(deduction.total)}` : "",
        },
      ],
      extraPayments: applySalaryAdvanceDeduction(x.extraPayments, deduction.advanceIds, month),
    }));
    toast.success(t("Salary payment recorded"));
  }

  function applyAdvance() {
    if (!studentId || advanceBal <= 0) return;
    const open = s.invoices
      .filter((inv) => inv.studentId === studentId)
      .map((inv) => ({ inv, sum: summarizeInvoice(inv, s.payments) }))
      .filter((x) => x.sum.balance > 0)
      .sort((a, b) => a.inv.date.localeCompare(b.inv.date))[0];
    if (!open) {
      toast.info(t("No open invoice — the advance stays for the next invoice."));
      return;
    }
    const amount = Math.min(advanceBal, open.sum.balance);
    update((x) => {
      const drawn = drawStudentAdvance(x.extraPayments, studentId, amount);
      const issued = issueNumber(
        x.counters,
        "PAY",
        x.payments.map((v) => v.number),
      );
      return {
        ...x,
        counters: issued.counters,
        extraPayments: drawn.extraPayments,
        payments: [
          ...x.payments,
          {
            id: uid(),
            number: issued.number,
            invoiceId: open.inv.id,
            amount: round2(drawn.drawn),
            method: "Cash" as PaymentMethod,
            date: todayISO(),
            reference: "",
            note: "From student advance (hormarin)",
            createdAt: new Date().toISOString(),
          },
        ],
      };
    });
    toast.success(t("Advance applied to invoice"));
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardTitle>{t("Teacher salary (advance deduction)")}</CardTitle>
        <form onSubmit={paySalary} className="grid grid-cols-2 gap-3">
          <Field label={t("Teacher")} required className="col-span-2">
            <NativeSelect value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">{t("Choose…")}</option>
              {s.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.fullName} ({money(e.salary)}/{t("month")})
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Salary month")} required>
            <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </Field>
          <div className="flex items-end text-sm">
            {emp
              ? `${t("Advance deduction")}: ${money(deduction.total)} · ${t("Net")}: ${money(Math.max(0, emp.salary - deduction.total))}`
              : ""}
          </div>
          <Button type="submit" className="col-span-2">
            {t("Record salary payment")}
          </Button>
        </form>
      </Card>
      <Card>
        <CardTitle>{t("Student advance (hormarin)")}</CardTitle>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("Student")} className="col-span-2">
            <NativeSelect value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              <option value="">{t("Choose…")}</option>
              {s.students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.fullName} — {st.admissionNo}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="text-sm">
            {t("Advance balance")}: <b>{money(advanceBal)}</b>
          </div>
          <Button type="button" onClick={applyAdvance} disabled={!studentId || advanceBal <= 0}>
            {t("Apply to open invoice")}
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {t("Record the advance above as Customer Advance; apply it here when an invoice is due.")}
        </p>
      </Card>
    </div>
  );
}

/* ---------------- Supplier balances (Phase 3) ---------------- */

function SupplierBalances() {
  const t = useT();
  const s = useAppState();
  const session = useSession();
  const [f, setF] = useState({
    supplierId: "",
    amount: "",
    method: "Cash" as PaymentMethod,
    date: todayISO(),
    note: "",
  });

  function pay(e: FormEvent) {
    e.preventDefault();
    const sup = s.suppliers.find((x) => x.id === f.supplierId);
    const amount = Number(f.amount);
    if (!sup) {
      toast.error(t("Choose a supplier."));
      return;
    }
    if (!(amount > 0)) {
      toast.error(t("Enter an amount greater than 0."));
      return;
    }
    const { toPay } = supplierSummary(s, sup);
    if (amount > toPay) {
      toast.error(
        t("That is more than the {amount} owed to {name}.", {
          amount: money(toPay),
          name: sup.name,
        }),
      );
      return;
    }
    update((x) => ({
      ...x,
      supplierPayments: [
        ...x.supplierPayments,
        {
          id: uid(),
          supplierId: sup.id,
          amount: round2(amount),
          method: f.method,
          date: f.date,
          note: f.note.trim(),
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setF({ supplierId: "", amount: "", method: "Cash", date: todayISO(), note: "" });
    toast.success(
      t("Payment of {amount} recorded for {name}", { amount: money(amount), name: sup.name }),
    );
  }

  return (
    <Card>
      <CardTitle>{t("Supplier balances")}</CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        To pay = goods received but not yet paid for. Paying a supplier reduces what is owed.
      </p>
      {s.suppliers.length === 0 ? (
        <EmptyState>{t("No suppliers yet.")}</EmptyState>
      ) : (
        <>
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Supplier")}</th>
                <th className="text-end">{t("Ordered")}</th>
                <th className="text-end">{t("Received")}</th>
                <th className="text-end">{t("Paid")}</th>
                <th className="text-end">{t("To pay")}</th>
              </tr>
            </thead>
            <tbody>
              {s.suppliers.map((sup) => {
                const sum = supplierSummary(s, sup);
                return (
                  <tr key={sup.id}>
                    <td className="font-semibold">{sup.name}</td>
                    <td className="whitespace-nowrap text-end">{money(sum.ordered)}</td>
                    <td className="whitespace-nowrap text-end">{money(sum.received)}</td>
                    <td className="whitespace-nowrap text-end">{money(sum.paid)}</td>
                    <td
                      className={`whitespace-nowrap text-end font-bold ${sum.toPay > 0 ? "text-destructive" : ""}`}
                    >
                      {money(sum.toPay)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
          <form onSubmit={pay} className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Field label="Supplier" required>
              <NativeSelect
                value={f.supplierId}
                onChange={(e) => setF({ ...f, supplierId: e.target.value })}
              >
                <option value="">{t("Choose…")}</option>
                {s.suppliers.map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Amount (USD)" required>
              <Input
                className="h-10"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={f.amount}
                onChange={(e) => setF({ ...f, amount: e.target.value })}
              />
            </Field>
            <Field label="Method" required>
              <NativeSelect
                value={f.method}
                onChange={(e) => setF({ ...f, method: e.target.value as PaymentMethod })}
              >
                {paymentMethodsForOrg(normalizeOrgType(session?.orgType)).map((m) => (
                  <option key={m} value={m}>
                    {t(m)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Date" required>
              <Input
                className="h-10"
                type="date"
                value={f.date}
                onChange={(e) => setF({ ...f, date: e.target.value })}
              />
            </Field>
            <div className="flex items-end">
              <Button type="submit" className="h-10 w-full">
                {t("Pay supplier")}
              </Button>
            </div>
          </form>
        </>
      )}
    </Card>
  );
}
