import { createFileRoute } from "@tanstack/react-router";
import { Printer } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import {
  Card,
  CardTitle,
  Field,
  PageShell,
  SampleNotice,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { money, todayISO } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { invoicingDashboard } from "@/lib/invoicing-dashboard";
import { useAppState } from "@/lib/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_school/invoices/dashboard")({
  head: () =>
    pageHead(
      "Invoicing dashboard",
      "Monthly invoicing totals: target, paid, unpaid and discounts.",
    ),
  component: InvoicingDashboardPage,
});

function InvoicingDashboardPage() {
  const t = useT();
  const s = useAppState();
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const d = useMemo(() => invoicingDashboard(s, month), [s, month]);

  return (
    <PageShell
      module="invoices"
      title="Invoicing dashboard"
      backTo="invoices"
      description={t("Monthly invoicing totals for this school.")}
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <SampleNotice />
      <Card>
        <Field label={t("Month")}>
          <Input
            className="h-10 w-48"
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </Field>
      </Card>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <Stat
          label={t("Target (this month)")}
          value={money(d.target)}
          hint={t("{count} invoices", { count: d.invoiceCount })}
        />
        <Stat label={t("Total Paid")} value={money(d.totalPaid)} />
        <Stat
          label={t("Full Paid")}
          value={money(d.fullPaid)}
          hint={t("{count} invoices", { count: d.fullPaidCount })}
        />
        <Stat
          label={t("Partial Paid")}
          value={money(d.partialPaid)}
          hint={t("{count} invoices", { count: d.partialPaidCount })}
        />
        <Stat
          label={t("Unpaid")}
          value={money(d.unpaid)}
          hint={t("{count} invoices", { count: d.unpaidCount })}
          tone="text-destructive"
        />
        <Stat label={t("Discount")} value={money(d.discount)} />
        <Stat label={t("Overall Balance")} value={money(d.overallBalance)} />
        <Stat
          label={t("Uninvoiced")}
          value={d.uninvoiced}
          hint={t("students with no invoice yet")}
        />
      </section>
      <Card>
        <CardTitle>{t("About these figures")}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t(
            "Target, paid, unpaid and discount cover invoices dated in the selected month. Overall Balance is what is still owed across all invoices, and Uninvoiced counts active students who have never had an invoice.",
          )}
        </p>
      </Card>
    </PageShell>
  );
}

/** Stat card in the same style as the dashboard's Stat cards. */
function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: string;
}) {
  return (
    <div className="block rounded-xl border bg-card p-3 shadow-card sm:p-4">
      <div className="text-xs font-semibold text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-xl font-extrabold sm:text-2xl", tone)}>{value}</div>
      {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}
