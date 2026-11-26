import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { LayoutDashboard, Plus, Printer, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  Card,
  EmptyState,
  NativeSelect,
  PageShell,
  SampleNotice,
  SegmentTabs,
  StatusBadge,
  TableWrap,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { downloadCSV, downloadExcel, downloadPDF } from "@/lib/export";
import { formatDate, money } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { getSchoolLogoDataUrl } from "@/lib/school-logo";
import { round2, summarizeInvoice } from "@/lib/school";
import { useAppState } from "@/lib/store";

type View = "all" | "outstanding";

export const Route = createFileRoute("/_school/invoices/")({
  validateSearch: (search: Record<string, unknown>): { view?: "outstanding" } =>
    search["view"] === "outstanding" ? { view: "outstanding" } : {},
  head: () => pageHead("Invoices", "All invoices and outstanding balances for students."),
  component: InvoicesPage,
});

function InvoicesPage() {
  const s = useAppState();
  const t = useT();
  const { view: viewParam } = Route.useSearch();
  const view: View = viewParam === "outstanding" ? "outstanding" : "all";
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void getSchoolLogoDataUrl(s.school.logoFileId).then((url) => {
      if (live) setLogoDataUrl(url);
    });
    return () => {
      live = false;
    };
  }, [s.school.logoFileId]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return s.invoices
      .map((inv) => {
        const st = s.students.find((x) => x.id === inv.studentId);
        return {
          inv,
          sum: summarizeInvoice(inv, s.payments),
          student: st?.fullName ?? "Unknown student",
          className: s.classes.find((c) => c.id === st?.classId)?.name ?? "—",
        };
      })
      .filter((r) => (view === "outstanding" ? r.sum.balance > 0 : true))
      .filter((r) => (status ? r.sum.status === status : true))
      .filter(
        (r) =>
          !term ||
          r.student.toLowerCase().includes(term) ||
          r.inv.number.toLowerCase().includes(term),
      )
      .sort((a, b) => b.inv.number.localeCompare(a.inv.number));
  }, [s, view, q, status]);

  const totalShown = round2(
    rows.reduce((a, r) => a + (view === "outstanding" ? r.sum.balance : r.sum.total), 0),
  );

  const exportColumns = ["Number", "Date", "Student", "Class", "Total", "Paid", "Balance", "Status"];
  const exportRows = rows.map((r) => [
    r.inv.number,
    r.inv.date,
    r.student,
    r.className,
    r.sum.total,
    r.sum.paid,
    r.sum.balance,
    r.sum.status,
  ]);

  return (
    <PageShell
      module="invoices"
      description="Invoices for school fees and services."
      actions={
        <>
          <Button variant="outline" asChild>
            <Link to="/invoices/dashboard">
              <LayoutDashboard /> {t("Invoicing dashboard")}
            </Link>
          </Button>
          <Button variant="outline" asChild>
            <Link to="/batch-invoices">Batch invoices</Link>
          </Button>
          <Button variant="outline" onClick={() => window.print()}>
            <Printer /> {t("Print")}
          </Button>
          <Button asChild>
            <Link to="/invoices/new">
              <Plus /> New Invoice
            </Link>
          </Button>
        </>
      }
    >
      <SampleNotice />
      <SegmentTabs<View>
        value={view}
        onChange={(v) =>
          navigate({ to: "/invoices", search: v === "outstanding" ? { view: "outstanding" } : {} })
        }
        options={[
          { value: "all", label: "All Invoices" },
          { value: "outstanding", label: "Outstanding Invoices" },
        ]}
      />
      <Card>
        <div className="mb-4 grid gap-2 sm:grid-cols-[2fr_1fr_auto] sm:items-center">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-10 pl-9"
              placeholder="Search student or invoice no."
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <NativeSelect
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            {(view === "outstanding" ? ["Unpaid", "Partial"] : ["Unpaid", "Partial", "Paid"]).map(
              (x) => (
                <option key={x}>{x}</option>
              ),
            )}
          </NativeSelect>
          <div className="text-sm text-muted-foreground sm:text-right">
            {rows.length} invoice{rows.length === 1 ? "" : "s"} ·{" "}
            {view === "outstanding" ? "Balance" : "Total"}{" "}
            <strong className="text-foreground">{money(totalShown)}</strong>
          </div>
        </div>
        <div className="mb-3 flex flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              downloadExcel("invoices.xlsx", exportColumns, exportRows, {
                schoolName: s.school.name,
              })
            }
          >
            {t("Excel")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadCSV("invoices.csv", exportColumns, exportRows)}
          >
            {t("CSV")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              downloadPDF("invoices.pdf", "Invoices", exportColumns, exportRows, {
                schoolName: s.school.name,
                logoDataUrl,
              })
            }
          >
            {t("PDF")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer /> {t("Print")}
          </Button>
        </div>
        {rows.length === 0 ? (
          <EmptyState>
            {view === "outstanding" ? "No outstanding invoices." : "No invoices yet."}
          </EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>Number</th>
                <th className="hidden sm:table-cell">Date</th>
                <th>Student</th>
                <th className="hidden md:table-cell">Class</th>
                <th className="text-right">{view === "outstanding" ? "Balance" : "Amount"}</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.inv.id}>
                  <td className="whitespace-nowrap font-semibold">{r.inv.number}</td>
                  <td className="hidden whitespace-nowrap sm:table-cell">
                    {formatDate(r.inv.date)}
                  </td>
                  <td>{r.student}</td>
                  <td className="hidden md:table-cell">{r.className}</td>
                  <td className="whitespace-nowrap text-right font-semibold">
                    {money(view === "outstanding" ? r.sum.balance : r.sum.total)}
                  </td>
                  <td>
                    <StatusBadge status={r.sum.status} />
                  </td>
                  <td>
                    <Button size="sm" variant="outline" asChild>
                      <Link to="/invoices/$invoiceId" params={{ invoiceId: r.inv.id }}>
                        View
                      </Link>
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
