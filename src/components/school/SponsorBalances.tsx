import { Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Card, CardTitle, EmptyState, Field, NativeSelect } from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { money, todayISO, uid } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { issueNumber, summarizeInvoice } from "@/lib/school";
import {
  isPromiseActive,
  openSponsors,
  splitDepositDraw,
  sponsoredStudents,
  sponsorSummary,
  studentSponsorSummary,
} from "@/lib/sponsor-finances";
import { normalizeOrgType, paymentMethodsForOrg } from "@/lib/madrasa";
import { getState, update, useAppState, useSession } from "@/lib/store";
import {
  SPONSOR_PROMISE_PERIODS,
  type PaymentMethod,
  type SponsorPromisePeriod,
} from "@/lib/types";

/** Sponsor finances (§9): promises, payments, deposits, balances. */
export function SponsorBalances() {
  const t = useT();
  const s = useAppState();
  const [view, setView] = useState<"all" | "charity" | "boarding" | "employee">("all");

  const totals = useMemo(() => {
    const acc = { promised: 0, paid: 0, outstanding: 0, deposited: 0, remaining: 0 };
    for (const sponsor of s.sponsors) {
      const sum = sponsorSummary(s, sponsor.id);
      acc.promised += sum.promised;
      acc.paid += sum.paid;
      acc.outstanding += sum.outstanding;
      acc.deposited += sum.deposited;
      acc.remaining += sum.remainingCredit;
    }
    return acc;
  }, [s]);

  const open = useMemo(() => openSponsors(s), [s]);
  const groups = useMemo(() => sponsoredStudents(s), [s]);
  const visibleStudents =
    view === "all"
      ? groups.all
      : view === "charity"
        ? groups.charity
        : view === "boarding"
          ? groups.boarding
          : groups.employeeSponsored;
  const className = (id: string) => s.classes.find((c) => c.id === id)?.name ?? "—";
  const sponsorName = (id: string | null) =>
    id ? (s.sponsors.find((x) => x.id === id)?.name ?? "—") : "—";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t("Promised (per period)")} value={money(totals.promised)} />
        <Stat label={t("Paid (total)")} value={money(totals.paid)} />
        <Stat label={t("Outstanding")} value={money(totals.outstanding)} tone="bad" />
        <Stat label={t("Deposit credit left")} value={money(totals.remaining)} tone="good" />
      </div>

      <Card>
        <CardTitle>{t("Open Sponsor Balances")}</CardTitle>
        {open.length === 0 ? (
          <EmptyState>{t("No sponsor owes money right now.")}</EmptyState>
        ) : (
          <ul className="divide-y">
            {open.map(({ sponsor, summary }) => (
              <li key={sponsor.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <div>
                  <div className="font-semibold">{sponsor.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {t(sponsor.type)} · {t("Promised")} {money(summary.promised)} · {t("Paid")}{" "}
                    {money(summary.paid)}
                  </div>
                </div>
                <div className="font-bold text-destructive">{money(summary.outstanding)}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardTitle>{t("Sponsor Balances")}</CardTitle>
        {s.sponsors.length === 0 ? (
          <EmptyState>{t("No sponsors yet.")}</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th className="py-2 pr-2">{t("Sponsor")}</th>
                  <th className="py-2 pr-2">{t("Students")}</th>
                  <th className="py-2 pr-2 text-end">{t("Promised")}</th>
                  <th className="py-2 pr-2 text-end">{t("Paid")}</th>
                  <th className="py-2 pr-2 text-end">{t("Outstanding")}</th>
                  <th className="py-2 pr-2 text-end">{t("Deposited")}</th>
                  <th className="py-2 text-end">{t("Credit left")}</th>
                </tr>
              </thead>
              <tbody>
                {s.sponsors.map((sponsor) => {
                  const sum = sponsorSummary(s, sponsor.id);
                  const students = s.students.filter((st) => st.sponsorId === sponsor.id);
                  return (
                    <tr key={sponsor.id} className="border-b last:border-0">
                      <td className="py-2 pr-2">
                        <div className="font-semibold">{sponsor.name}</div>
                        <div className="text-xs text-muted-foreground">{t(sponsor.type)}</div>
                      </td>
                      <td className="py-2 pr-2">{students.length}</td>
                      <td className="py-2 pr-2 text-end">{money(sum.promised)}</td>
                      <td className="py-2 pr-2 text-end">{money(sum.paid)}</td>
                      <td className="py-2 pr-2 text-end font-bold text-destructive">
                        {money(sum.outstanding)}
                      </td>
                      <td className="py-2 pr-2 text-end">{money(sum.deposited)}</td>
                      <td className="py-2 text-end font-semibold text-success">
                        {money(sum.remainingCredit)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardTitle>{t("Sponsored students")}</CardTitle>
        <div className="mb-3 flex flex-wrap gap-2">
          {(
            [
              ["all", t("All sponsored")],
              ["charity", t("Charity")],
              ["boarding", t("Boarding")],
              ["employee", t("Employee sponsored")],
            ] as const
          ).map(([v, label]) => (
            <Button
              key={v}
              size="sm"
              variant={view === v ? "default" : "outline"}
              onClick={() => setView(v)}
            >
              {label} (
              {v === "all"
                ? groups.all.length
                : v === "charity"
                  ? groups.charity.length
                  : v === "boarding"
                    ? groups.boarding.length
                    : groups.employeeSponsored.length}
              )
            </Button>
          ))}
        </div>
        {visibleStudents.length === 0 ? (
          <EmptyState>{t("No students in this view yet.")}</EmptyState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b text-start text-xs text-muted-foreground">
                  <th className="py-2 pr-2">{t("Student")}</th>
                  <th className="py-2 pr-2">{t("Class")}</th>
                  <th className="py-2 pr-2">{t("Sponsor")}</th>
                  <th className="py-2 pr-2">{t("Promise")}</th>
                  <th className="py-2 text-end">{t("Paid for student")}</th>
                </tr>
              </thead>
              <tbody>
                {visibleStudents.map((st) => {
                  const v = studentSponsorSummary(s, st.id);
                  return (
                    <tr key={st.id} className="border-b last:border-0">
                      <td className="py-2 pr-2 font-semibold">
                        {st.fullName}
                        <span className="ms-2 text-xs font-normal text-muted-foreground">
                          {st.boarding ? t("Boarding") : ""}
                          {st.boarding && st.employeeSponsored ? " · " : ""}
                          {st.employeeSponsored ? t("Employee sponsored") : ""}
                        </span>
                      </td>
                      <td className="py-2 pr-2">{className(st.classId)}</td>
                      <td className="py-2 pr-2">{sponsorName(st.sponsorId)}</td>
                      <td className="py-2 pr-2">
                        {v?.promise ? `${money(v.promise.amount)} / ${t(v.promise.period)}` : "—"}
                      </td>
                      <td className="py-2 text-end">{money(v?.paidForStudent ?? 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <PromiseForm />
        <SponsorPaymentForm />
        <DepositForm />
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  const t = useT();
  return (
    <Card>
      <div className="text-xs font-semibold text-muted-foreground">{t(label)}</div>
      <div
        className={
          "mt-1 text-xl font-extrabold " +
          (tone === "bad" ? "text-destructive" : tone === "good" ? "text-success" : "")
        }
      >
        {value}
      </div>
    </Card>
  );
}

function PromiseForm() {
  const t = useT();
  const s = useAppState();
  const [sponsorId, setSponsorId] = useState("");
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [amount, setAmount] = useState("");
  const [period, setPeriod] = useState<SponsorPromisePeriod>("Monthly");
  const [startDate, setStartDate] = useState(todayISO());
  const [endDate, setEndDate] = useState("");
  const [error, setError] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const value = Number(amount);
    if (!sponsorId) return setError(t("Choose a sponsor."));
    if (studentIds.length === 0) return setError(t("Choose at least one student."));
    if (!value || value <= 0) return setError(t("Enter an amount greater than zero."));
    if (!startDate || !endDate || startDate > endDate)
      return setError(t("Enter a valid start and end date."));
    update((x) => ({
      ...x,
      sponsorPromises: [
        ...x.sponsorPromises,
        {
          id: uid(),
          sponsorId,
          studentIds,
          amount: value,
          period,
          startDate,
          endDate,
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    toast.success(t("Promise saved"));
    setStudentIds([]);
    setAmount("");
    setEndDate("");
  }

  const sponsorStudents = s.students.filter((st) => st.sponsorId === sponsorId);

  return (
    <Card>
      <CardTitle>{t("New promise")}</CardTitle>
      <form onSubmit={submit} className="grid gap-3">
        <Field label={t("Sponsor")} required>
          <NativeSelect
            value={sponsorId}
            onChange={(e) => {
              setSponsorId(e.target.value);
              setStudentIds([]);
            }}
          >
            <option value="">{t("Choose a sponsor…")}</option>
            {s.sponsors.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t("Students")} required hint={t("Hold Ctrl (or Cmd) to choose several.")}>
          <NativeSelect
            multiple
            size={5}
            value={studentIds}
            onChange={(e) =>
              setStudentIds(Array.from(e.target.selectedOptions).map((o) => o.value))
            }
          >
            {(sponsorId ? sponsorStudents : s.students).map((st) => (
              <option key={st.id} value={st.id}>
                {st.fullName}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t("Amount per student (USD)")} required>
          <Input
            className="h-10"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label={t("Period")} required>
          <NativeSelect
            value={period}
            onChange={(e) => setPeriod(e.target.value as SponsorPromisePeriod)}
          >
            {SPONSOR_PROMISE_PERIODS.map((p) => (
              <option key={p} value={p}>
                {t(p)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t("Start date")} required>
          <Input
            className="h-10"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </Field>
        <Field label={t("End date")} required>
          <Input
            className="h-10"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </Field>
        {error && (
          <p className="text-sm font-semibold text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" className="h-10">
          {t("Save promise")}
        </Button>
        <ActivePromises />
      </form>
    </Card>
  );
}

function ActivePromises() {
  const t = useT();
  const s = useAppState();
  const active = s.sponsorPromises.filter((p) => isPromiseActive(p));
  if (active.length === 0) return null;
  return (
    <ul className="divide-y rounded-lg border">
      {active.map((p) => (
        <li key={p.id} className="flex items-start justify-between gap-2 px-3 py-2 text-sm">
          <div>
            <div className="font-semibold">
              {s.sponsors.find((x) => x.id === p.sponsorId)?.name ?? "—"} · {money(p.amount)} /{" "}
              {t(p.period)}
            </div>
            <div className="text-xs text-muted-foreground">
              {p.studentIds.length} {t("students")} · {p.startDate} → {p.endDate}
            </div>
          </div>
          <Button
            size="icon"
            variant="ghost"
            className="text-destructive"
            aria-label={t("Delete promise")}
            onClick={() =>
              update((x) => ({
                ...x,
                sponsorPromises: x.sponsorPromises.filter((y) => y.id !== p.id),
              }))
            }
          >
            <Trash2 />
          </Button>
        </li>
      ))}
    </ul>
  );
}

function SponsorPaymentForm() {
  const t = useT();
  const session = useSession();
  const methods = paymentMethodsForOrg(normalizeOrgType(session?.orgType));
  const s = useAppState();
  const [sponsorId, setSponsorId] = useState("");
  const [promiseId, setPromiseId] = useState("");
  const [date, setDate] = useState(todayISO());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("Cash");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const promises = s.sponsorPromises.filter((p) => p.sponsorId === sponsorId);

  function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const value = Number(amount);
    if (!sponsorId) return setError(t("Choose a sponsor."));
    if (!date) return setError(t("Payment date is required."));
    if (!value || value <= 0) return setError(t("Enter an amount greater than zero."));
    update((x) => ({
      ...x,
      sponsorPayments: [
        ...x.sponsorPayments,
        {
          id: uid(),
          sponsorId,
          promiseId: promiseId || null,
          date,
          amount: value,
          method,
          note: note.trim(),
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    toast.success(t("Sponsor payment saved"));
    setAmount("");
    setNote("");
  }

  return (
    <Card>
      <CardTitle>{t("Record a sponsor payment")}</CardTitle>
      <form onSubmit={submit} className="grid gap-3">
        <Field label={t("Sponsor")} required>
          <NativeSelect
            value={sponsorId}
            onChange={(e) => {
              setSponsorId(e.target.value);
              setPromiseId("");
            }}
          >
            <option value="">{t("Choose a sponsor…")}</option>
            {s.sponsors.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t("Promise")} hint={t("Optional — leave empty for a general payment.")}>
          <NativeSelect value={promiseId} onChange={(e) => setPromiseId(e.target.value)}>
            <option value="">{t("General payment")}</option>
            {promises.map((p) => (
              <option key={p.id} value={p.id}>
                {money(p.amount)} / {t(p.period)} · {p.studentIds.length} {t("students")}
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
        <Field label={t("Amount (USD)")} required>
          <Input
            className="h-10"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label={t("Method")} required>
          <NativeSelect value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {methods.map((m) => (
              <option key={m} value={m}>
                {t(m)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t("Note")}>
          <Input className="h-10" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error && (
          <p className="text-sm font-semibold text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" className="h-10">
          {t("Save payment")}
        </Button>
      </form>
    </Card>
  );
}

function DepositForm() {
  const t = useT();
  const session = useSession();
  const methods = paymentMethodsForOrg(normalizeOrgType(session?.orgType));
  const s = useAppState();
  const [sponsorId, setSponsorId] = useState("");
  const [date, setDate] = useState(todayISO());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("Cash");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    const value = Number(amount);
    if (!sponsorId) return setError(t("Choose a sponsor."));
    if (!date) return setError(t("Payment date is required."));
    if (!value || value <= 0) return setError(t("Enter an amount greater than zero."));
    update((x) => ({
      ...x,
      sponsorDeposits: [
        ...x.sponsorDeposits,
        {
          id: uid(),
          sponsorId,
          date,
          amount: value,
          method,
          note: note.trim(),
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    toast.success(t("Deposit saved"));
    setAmount("");
    setNote("");
  }

  return (
    <Card>
      <CardTitle>{t("Record a deposit")}</CardTitle>
      <p className="mb-3 text-xs text-muted-foreground">
        {t(
          "Advance money from a sponsor. When an invoice is paid by this sponsor, the amount is drawn from the deposit first.",
        )}
      </p>
      <form onSubmit={submit} className="grid gap-3">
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
        <Field label={t("Payment date")} required>
          <Input
            className="h-10"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field label={t("Amount (USD)")} required>
          <Input
            className="h-10"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label={t("Method")} required>
          <NativeSelect value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
            {methods.map((m) => (
              <option key={m} value={m}>
                {t(m)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t("Note")}>
          <Input className="h-10" value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {error && (
          <p className="text-sm font-semibold text-destructive" role="alert">
            {error}
          </p>
        )}
        <Button type="submit" className="h-10">
          {t("Save deposit")}
        </Button>
      </form>
    </Card>
  );
}

/** Shared by the invoice page: record an invoice payment made by a sponsor. */
export function recordSponsorInvoicePayment(opts: {
  invoiceId: string;
  sponsorId: string;
  amount: number;
  method: PaymentMethod;
  date: string;
  reference: string;
  note: string;
}):
  | { number: string; fromDeposit: number; direct: number }
  | { error: "invoice-not-found" | "invalid-amount"; max?: number } {
  const fresh = getState();
  const inv = fresh.invoices.find((i) => i.id === opts.invoiceId);
  if (!inv) return { error: "invoice-not-found" };
  const { balance } = summarizeInvoice(inv, fresh.payments);
  if (opts.amount <= 0 || opts.amount > balance) return { error: "invalid-amount", max: balance };
  const { fromDeposit, direct } = splitDepositDraw(fresh, opts.sponsorId, opts.amount);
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
      invoices: x.invoices.map((i) =>
        i.id === opts.invoiceId ? { ...i, sponsorId: i.sponsorId ?? opts.sponsorId } : i,
      ),
      payments: [
        ...x.payments,
        {
          id: uid(),
          number: issued.number,
          invoiceId: opts.invoiceId,
          amount: opts.amount,
          method: opts.method,
          date: opts.date,
          reference: opts.reference.trim(),
          note: opts.note.trim(),
          sponsorId: opts.sponsorId,
          fromDeposit,
          createdAt: new Date().toISOString(),
        },
      ],
    };
  });
  return { number, fromDeposit, direct };
}
