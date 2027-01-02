import { createFileRoute } from "@tanstack/react-router";
import { Printer } from "lucide-react";
import { useMemo, useState } from "react";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  PageShell,
  SegmentTabs,
  TableWrap,
} from "@/components/school/ui";
import { AiReportSection, Kpi } from "@/components/school/ai-report";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate, money, todayISO } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { invoiceTotals, lineAmount, round2 } from "@/lib/school";
import { useAppState } from "@/lib/store";
import { PAYMENT_METHODS, type Payment } from "@/lib/types";

export const Route = createFileRoute("/_school/reports")({
  head: () =>
    pageHead("Reports", "End of day, end of month, sales summary and payment detail reports."),
  component: ReportsPage,
});

type Tab = "ai" | "day" | "month" | "sales" | "payments";

function ReportsPage() {
  const [tab, setTab] = useState<Tab>("day");
  const t = useT();
  return (
    <PageShell
      module="reports"
      description="Built from the invoices and payment records in this app."
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> Print
        </Button>
      }
    >
      <SegmentTabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "ai", label: t("AI Report") },
          { value: "day", label: "End of Day" },
          { value: "month", label: "End of Month" },
          { value: "sales", label: "Sales Summary" },
          { value: "payments", label: "Payments Detail" },
        ]}
      />
      {tab === "ai" && <AiReportSection showFinance />}
      {tab === "day" && <PeriodReport mode="day" />}
      {tab === "month" && <PeriodReport mode="month" />}
      {tab === "sales" && <SalesSummary />}
      {tab === "payments" && <PaymentsDetail />}
    </PageShell>
  );
}

function PeriodReport({ mode }: { mode: "day" | "month" }) {
  const t = useT();
  const s = useAppState();
  const [day, setDay] = useState(todayISO());
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const match = (d: string) => (mode === "day" ? d === day : d.startsWith(month));

  const payments = s.payments.filter((p) => match(p.date));
  const invoices = s.invoices.filter((i) => match(i.date));
  const byMethod = PAYMENT_METHODS.map((m) => ({
    m,
    total: round2(payments.filter((p) => p.method === m).reduce((a, p) => a + p.amount, 0)),
    n: payments.filter((p) => p.method === m).length,
  }));
  const collected = round2(payments.reduce((a, p) => a + p.amount, 0));
  const invoiced = round2(invoices.reduce((a, i) => a + invoiceTotals(i).total, 0));

  return (
    <Card>
      <div className="mb-4 max-w-xs">
        {mode === "day" ? (
          <Field label="Date">
            <Input
              className="h-10"
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          </Field>
        ) : (
          <Field label="Month">
            <Input
              className="h-10"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </Field>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Payments recorded" value={String(payments.length)} />
        <Kpi label="Collected (recorded)" value={money(collected)} />
        <Kpi label="Invoices issued" value={String(invoices.length)} />
        <Kpi label="Invoiced amount" value={money(invoiced)} />
      </div>
      <h3 className="mt-5 mb-2 font-bold">{t("By payment method")}</h3>
      <TableWrap>
        <thead>
          <tr>
            <th>{t("Method")}</th>
            <th className="text-end">{t("Count")}</th>
            <th className="text-end">{t("Amount")}</th>
          </tr>
        </thead>
        <tbody>
          {byMethod.map((r) => (
            <tr key={r.m}>
              <td>{t(r.m)}</td>
              <td className="text-end">{r.n}</td>
              <td className="text-end font-semibold">{money(r.total)}</td>
            </tr>
          ))}
          <tr className="font-extrabold">
            <td>{t("Total")}</td>
            <td className="text-end">{payments.length}</td>
            <td className="text-end">{money(collected)}</td>
          </tr>
        </tbody>
      </TableWrap>
    </Card>
  );
}

function SalesSummary() {
  const t = useT();
  const s = useAppState();
  const byItem = useMemo(() => {
    const map = new Map<string, { qty: number; amount: number }>();
    s.invoices.forEach((inv) =>
      inv.lines.forEach((l) => {
        const k = l.description || t("Untitled");
        const cur = map.get(k) ?? { qty: 0, amount: 0 };
        map.set(k, { qty: cur.qty + l.quantity, amount: round2(cur.amount + lineAmount(l)) });
      }),
    );
    return [...map.entries()].sort((a, b) => b[1].amount - a[1].amount);
  }, [s.invoices, t]);
  const byClass = s.classes.map((c) => {
    const ids = new Set(s.students.filter((st) => st.classId === c.id).map((st) => st.id));
    const invs = s.invoices.filter((i) => ids.has(i.studentId));
    return {
      c,
      n: invs.length,
      total: round2(invs.reduce((a, i) => a + invoiceTotals(i).total, 0)),
    };
  });

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardTitle>{t("By service / item (before discount and tax)")}</CardTitle>
        {byItem.length === 0 ? (
          <EmptyState>{t("No invoices yet.")}</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Item")}</th>
                <th className="text-end">{t("Qty")}</th>
                <th className="text-end">{t("Amount")}</th>
              </tr>
            </thead>
            <tbody>
              {byItem.map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td className="text-end">{v.qty}</td>
                  <td className="text-end font-semibold">{money(v.amount)}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>
      <Card>
        <CardTitle>{t("By class (invoice totals)")}</CardTitle>
        <TableWrap>
          <thead>
            <tr>
              <th>{t("Class")}</th>
              <th className="text-end">{t("Invoices")}</th>
              <th className="text-end">{t("Total")}</th>
            </tr>
          </thead>
          <tbody>
            {byClass.map((r) => (
              <tr key={r.c.id}>
                <td>{r.c.name}</td>
                <td className="text-end">{r.n}</td>
                <td className="text-end font-semibold">{money(r.total)}</td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Card>
    </div>
  );
}

function PaymentsDetail() {
  const t = useT();
  const s = useAppState();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [method, setMethod] = useState("");
  const rows: Payment[] = s.payments
    .filter(
      (p) => (!from || p.date >= from) && (!to || p.date <= to) && (!method || p.method === method),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
  const total = round2(rows.reduce((a, p) => a + p.amount, 0));
  const studentFor = (p: Payment) => {
    const inv = s.invoices.find((i) => i.id === p.invoiceId);
    return { inv, name: s.students.find((st) => st.id === inv?.studentId)?.fullName ?? "Unknown" };
  };

  return (
    <Card>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="From">
          <Input
            className="h-10"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </Field>
        <Field label="To">
          <Input className="h-10" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Field label="Method">
          <NativeSelect value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="">{t("All")}</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {t(m)}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      {rows.length === 0 ? (
        <EmptyState>{t("No payments in this range.")}</EmptyState>
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>{t("Date")}</th>
              <th>{t("No.")}</th>
              <th>{t("Student")}</th>
              <th className="hidden sm:table-cell">{t("Invoice")}</th>
              <th>{t("Method")}</th>
              <th className="hidden sm:table-cell">{t("Ref")}</th>
              <th className="text-end">{t("Amount")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const { inv, name } = studentFor(p);
              return (
                <tr key={p.id}>
                  <td className="whitespace-nowrap">{formatDate(p.date)}</td>
                  <td>{p.number}</td>
                  <td>{name}</td>
                  <td className="hidden sm:table-cell">{inv?.number ?? "—"}</td>
                  <td>{t(p.method)}</td>
                  <td className="hidden sm:table-cell">{p.reference || "—"}</td>
                  <td className="text-end font-semibold">{money(p.amount)}</td>
                </tr>
              );
            })}
            <tr className="font-extrabold">
              <td colSpan={3}>Total ({rows.length})</td>
              <td className="hidden sm:table-cell" />
              <td />
              <td className="hidden sm:table-cell" />
              <td className="text-end">{money(total)}</td>
            </tr>
          </tbody>
        </TableWrap>
      )}
    </Card>
  );
}
