import { createFileRoute } from "@tanstack/react-router";
import { Bell, CheckCircle2, EyeOff, Wallet } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  Notice,
  PageShell,
  TableWrap,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  categorizeMobileMoney,
  confirmMobileMoney,
  createSmsDevice,
  listSmsDevices,
  revokeSmsDevice,
  ignoreMobileMoney,
  listMobileMoney,
  classifyMobileMoney,
  updateMoneyNotification,
  saveMobileMoneyPayee,
  deleteMobileMoneyPayee,
  deleteScopeRule,
  setMobileMoneyThreshold,
  type MobileMoneyOverview,
  type MobileMoneyRow,
  type SmsDeviceRow,
} from "@/lib/backend";
import { money } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABEL,
  PROVIDER_LABEL,
  groupUndecidedByPhone,
  moneyReportCsv,
  type ExpenseCategory,
  type ReportPeriod,
} from "@/lib/mobile-money";
import { canUseFinance } from "@/lib/permissions";
import { summarizeInvoice } from "@/lib/school";
import { useAppState, useSession } from "@/lib/store";

export const Route = createFileRoute("/_school/mobile-money")({
  head: () =>
    pageHead(
      "Mobile Money",
      "Zaad, eDahab and EVC Plus payments from the school phone, matched to student invoices.",
    ),
  component: MobileMoneyPage,
});

function amountLabel(row: MobileMoneyRow): string {
  if (row.amount === null) return "—";
  const sign = row.direction === "out" ? "−" : row.direction === "in" ? "+" : "";
  return row.currency === "USD"
    ? `${sign}${money(row.amount)}`
    : `${sign}${row.amount.toLocaleString()} SLSH`;
}

function MobileMoneyPage() {
  const t = useT();
  const session = useSession();
  const state = useAppState();
  const [overview, setOverview] = useState<MobileMoneyOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [remember, setRemember] = useState<Record<string, boolean>>({});
  const [period, setPeriod] = useState<ReportPeriod>("monthly");
  const [showPersonal, setShowPersonal] = useState(false);
  const [payeeForm, setPayeeForm] = useState({
    id: "",
    name: "",
    phone: "",
    category: "rent" as ExpenseCategory,
    expectedAmount: "",
    dayOfMonth: "",
  });
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [usdAmount, setUsdAmount] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");
  const [catChoice, setCatChoice] = useState<Record<string, string>>({});
  const [empChoice, setEmpChoice] = useState<Record<string, string>>({});
  const [threshold, setThreshold] = useState("");
  const [devices, setDevices] = useState<SmsDeviceRow[]>([]);
  const [deviceName, setDeviceName] = useState("");
  const [newToken, setNewToken] = useState("");

  const canUse = canUseFinance(session?.role);

  const openInvoices = useMemo(
    () =>
      state.invoices
        .map((inv) => ({
          inv,
          balance: summarizeInvoice(inv, state.payments).balance,
          student: state.students.find((s) => s.id === inv.studentId),
        }))
        .filter((o) => o.balance > 0)
        .sort((a, b) => (a.student?.fullName ?? "").localeCompare(b.student?.fullName ?? "")),
    [state.invoices, state.payments, state.students],
  );

  const load = useCallback(async () => {
    try {
      setOverview(await listMobileMoney());
      setDevices(await listSmsDevices().catch(() => []));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load mobile money.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canUse) void load();
    else setLoading(false);
  }, [canUse, load]);

  if (!canUse) {
    return (
      <PageShell module="mobile-money">
        <Notice tone="warning">
          {t("Only the school administrator or cashier can reconcile mobile-money payments.")}
        </Notice>
      </PageShell>
    );
  }

  async function addDevice() {
    try {
      const created = await createSmsDevice(deviceName.trim() || "Taleefanka dugsiga");
      setNewToken(created.token);
      setDeviceName("");
      setDevices(await listSmsDevices().catch(() => devices));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create the phone code.");
    }
  }

  async function removeDevice(id: string) {
    try {
      await revokeSmsDevice(id);
      setDevices(await listSmsDevices().catch(() => devices));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not revoke the phone.");
    }
  }

  async function confirm(row: MobileMoneyRow) {
    const invoiceId = choice[row.id] || row.candidates[0]?.invoiceId || "";
    if (!invoiceId) {
      toast.error(t("Choose the invoice this payment belongs to."));
      return;
    }
    const amountUsd = row.currency === "SLSH" ? Number(usdAmount[row.id]) || undefined : undefined;
    setBusyId(row.id);
    try {
      await confirmMobileMoney(row.id, invoiceId, amountUsd);
      toast.success(t("Payment recorded on the invoice."));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not confirm.");
    } finally {
      setBusyId("");
    }
  }

  async function ignore(row: MobileMoneyRow) {
    setBusyId(row.id);
    try {
      await ignoreMobileMoney(row.id);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not ignore.");
    } finally {
      setBusyId("");
    }
  }

  async function categorize(row: MobileMoneyRow) {
    const category = (catChoice[row.id] || row.category || "other") as ExpenseCategory;
    setBusyId(row.id);
    try {
      const r = await categorizeMobileMoney(
        row.id,
        category,
        category === "salary" ? empChoice[row.id] || row.employeeId || undefined : undefined,
      );
      toast.success(t(r.payrollTicked ? "Salary ticked in payroll." : "Category saved."));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the category.");
    } finally {
      setBusyId("");
    }
  }

  async function saveThreshold() {
    try {
      await setMobileMoneyThreshold(threshold.trim() ? Number(threshold) : null);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save.");
    }
  }

  async function classify(
    input: { id?: string; phone?: string },
    scope: "school" | "personal",
    key: string,
  ) {
    setBusyId(key);
    try {
      await classifyMobileMoney({ ...input, scope, remember: !!remember[key] });
      toast.success(t("Classified."));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not classify.");
    } finally {
      setBusyId("");
    }
  }

  async function dismissNotification(id: string) {
    try {
      await updateMoneyNotification(id, "dismissed");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not dismiss.");
    }
  }

  async function savePayee() {
    try {
      await saveMobileMoneyPayee({
        id: payeeForm.id || undefined,
        name: payeeForm.name,
        phone: payeeForm.phone,
        category: payeeForm.category,
        expectedAmount: payeeForm.expectedAmount ? Number(payeeForm.expectedAmount) : null,
        dayOfMonth: payeeForm.dayOfMonth ? Number(payeeForm.dayOfMonth) : null,
      });
      toast.success(t("Payee saved."));
      setPayeeForm({
        id: "",
        name: "",
        phone: "",
        category: "rent",
        expectedAmount: "",
        dayOfMonth: "",
      });
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the payee.");
    }
  }

  async function removePayee(id: string) {
    try {
      await deleteMobileMoneyPayee(id);
      toast.success(t("Payee removed. Past transactions are kept."));
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove the payee.");
    }
  }

  function downloadReportCsv() {
    if (!overview) return;
    const report = overview.reports[period];
    const blob = new Blob([moneyReportCsv(report)], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `maamultech-money-${period}-${report.from}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const summary = overview?.summary;
  const pending = (overview?.rows ?? []).filter((r) => r.status === "needs_confirm");
  const rest = (overview?.rows ?? []).filter((r) => r.status !== "needs_confirm");

  const stat = (label: string, value: string) => (
    <div className="rounded-xl border bg-card p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-bold">{value}</p>
    </div>
  );

  return (
    <PageShell module="mobile-money">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stat(t("Received (USD)"), money(summary?.receivedUsd ?? 0))}
        {stat(t("Sent (USD)"), money(summary?.sentUsd ?? 0))}
        {stat(t("Still owed on invoices"), money(overview?.outstandingUsd ?? 0))}
        {stat(t("Waiting for your confirmation"), String(summary?.pendingCount ?? 0))}
      </div>
      {summary && Object.keys(summary.latestBalance).length > 0 && (
        <Notice>
          <Wallet className="mr-1 inline size-4" />
          {Object.entries(summary.latestBalance)
            .map(
              ([provider, balance]) =>
                `${PROVIDER_LABEL[provider as keyof typeof PROVIDER_LABEL]}: ${money(balance ?? 0)}`,
            )
            .join(" · ")}
        </Notice>
      )}

      {(overview?.lowBalanceAlerts ?? []).map((a) => (
        <Notice key={a.provider} tone="warning">
          {t("Low balance: {provider} is {balance} (alert below {threshold})", {
            provider: PROVIDER_LABEL[a.provider],
            balance: money(a.balance),
            threshold: money(a.threshold),
          })}
        </Notice>
      ))}
      {(overview?.staleUnmatchedIds.length ?? 0) > 0 && (
        <Notice tone="warning">
          {t("{count} incoming payment(s) still unmatched after 2 days — check them below.", {
            count: overview!.staleUnmatchedIds.length,
          })}
        </Notice>
      )}
      {overview && (
        <Notice>
          {t("Today: received {received}, sent {sent}", {
            received: money(overview.dailySummary.receivedUsd),
            sent: money(overview.dailySummary.sentUsd),
          })}
        </Notice>
      )}

      <Card>
        <CardTitle>
          <Bell className="mr-1 inline size-5" /> {t("Money notifications")}
          {(overview?.notificationCount ?? 0) > 0 && (
            <span className="ml-2 rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
              {overview!.notificationCount}
            </span>
          )}
        </CardTitle>
        {!overview || overview.notifications.length === 0 ? (
          <EmptyState>{t("No new money notifications.")}</EmptyState>
        ) : (
          <div className="grid gap-3">
            {groupUndecidedByPhone(overview.notifications.map((n) => n.txn)).map((group) => {
              const notifs = overview.notifications.filter((n) =>
                group.rows.some((r) => r.id === n.txnId),
              );
              const first = notifs[0]!;
              const bulk = group.count > 1;
              const key = bulk ? `phone-${group.phone}` : first.txnId;
              return (
                <div key={key} className="rounded-xl border p-3">
                  <p className="font-semibold">
                    {bulk
                      ? `${first.personName || group.phone} · ${t("{count} transaction(s) from this number", { count: group.count })} · ${money(group.totalUsd)}${group.totalSlsh ? ` + ${group.totalSlsh.toLocaleString()} SLSH` : ""}`
                      : `${amountLabel(first.txn)} · ${first.personName || first.txn.counterpartyName || first.phone || ""}${first.phone ? ` · ${first.phone}` : ""}`}
                  </p>
                  {first.registered && (
                    <p className="text-xs text-muted-foreground">{t("Registered in the system")}</p>
                  )}
                  {!bulk && (
                    <p className="mt-1 break-words text-xs text-muted-foreground">
                      {first.txn.raw}
                    </p>
                  )}
                  <p className="mt-2 text-sm font-medium">
                    {t("Is this money yours (personal) or the school's?")}
                  </p>
                  <label className="mt-2 flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={!!remember[key]}
                      onChange={(e) => setRemember((r) => ({ ...r, [key]: e.target.checked }))}
                    />
                    {t("Remember this number")}
                  </label>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      disabled={busyId === key}
                      onClick={() =>
                        void classify(
                          bulk ? { phone: group.phone } : { id: first.txnId },
                          "school",
                          key,
                        )
                      }
                    >
                      {t("School money")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busyId === key}
                      onClick={() =>
                        void classify(
                          bulk ? { phone: group.phone } : { id: first.txnId },
                          "personal",
                          key,
                        )
                      }
                    >
                      {t("Personal money")}
                    </Button>
                    {!bulk && (
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => void dismissNotification(first.id)}
                      >
                        {t("Dismiss")}
                      </Button>
                    )}
                  </div>
                  {bulk && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("Classify all from this number")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card>
        <CardTitle>{t("Expense report (this month)")}</CardTitle>
        {overview && overview.expenseReport.rows.length > 0 ? (
          <TableWrap>
            <table className="w-full text-sm">
              <tbody>
                {overview.expenseReport.rows.map((r) => (
                  <tr key={r.category} className="border-b last:border-0">
                    <td className="py-2 pr-2">
                      {r.category === "uncategorized"
                        ? t("Uncategorized")
                        : t(EXPENSE_CATEGORY_LABEL[r.category])}
                    </td>
                    <td className="py-2 pr-2">{r.count}</td>
                    <td className="py-2 font-semibold">{money(r.totalUsd)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="py-2 pr-2 font-bold">{t("Sent (USD)")}</td>
                  <td />
                  <td className="py-2 font-bold">{money(overview.expenseReport.totalUsd)}</td>
                </tr>
              </tbody>
            </table>
          </TableWrap>
        ) : (
          <EmptyState>{t("No mobile-money SMS imported yet.")}</EmptyState>
        )}
        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
          <Field label={t("Warn me when the balance falls below (USD)")}>
            <Input
              type="number"
              min="0"
              step="1"
              placeholder={overview?.lowBalanceThresholdUsd?.toString() ?? ""}
              value={threshold}
              onChange={(e) => setThreshold(e.target.value)}
            />
          </Field>
          <div className="flex items-end">
            <Button type="button" variant="outline" onClick={() => void saveThreshold()}>
              {t("Save")}
            </Button>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>
          {t("Money reports")} · {t("School money only")}
        </CardTitle>
        <div className="mb-3 flex flex-wrap gap-2">
          {(["daily", "weekly", "monthly"] as ReportPeriod[]).map((p) => (
            <Button
              key={p}
              type="button"
              variant={period === p ? "default" : "outline"}
              size="sm"
              onClick={() => setPeriod(p)}
            >
              {t(p === "daily" ? "Daily" : p === "weekly" ? "Weekly" : "Monthly")}
            </Button>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={downloadReportCsv}>
            {t("Download CSV")}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => window.print()}>
            {t("Print")}
          </Button>
        </div>
        {overview && (
          <>
            <p className="mb-2 text-sm text-muted-foreground">
              {overview.reports[period].from} — {overview.reports[period].to} · {t("Transactions")}:{" "}
              {overview.reports[period].count}
            </p>
            <TableWrap>
              <table className="w-full text-sm">
                <tbody>
                  <tr className="border-b">
                    <td className="py-2 pr-2">{t("Received (USD)")}</td>
                    <td className="py-2 font-semibold">
                      {money(overview.reports[period].receivedUsd)}
                    </td>
                    <td className="py-2">
                      {overview.reports[period].receivedSlsh.toLocaleString()} SLSH
                    </td>
                  </tr>
                  <tr className="border-b">
                    <td className="py-2 pr-2">{t("Fees received")}</td>
                    <td className="py-2 font-semibold">
                      {money(overview.reports[period].feesUsd)}
                    </td>
                    <td className="py-2">
                      {overview.reports[period].feesSlsh.toLocaleString()} SLSH
                    </td>
                  </tr>
                  <tr className="border-b">
                    <td className="py-2 pr-2">{t("Sent (USD)")}</td>
                    <td className="py-2 font-semibold">
                      {money(overview.reports[period].sentUsd)}
                    </td>
                    <td className="py-2">
                      {overview.reports[period].sentSlsh.toLocaleString()} SLSH
                    </td>
                  </tr>
                  <tr className="border-b">
                    <td className="py-2 pr-2 font-bold">{t("Net")}</td>
                    <td className="py-2 font-bold">{money(overview.reports[period].netUsd)}</td>
                    <td className="py-2 font-bold">
                      {overview.reports[period].netSlsh.toLocaleString()} SLSH
                    </td>
                  </tr>
                  {overview.reports[period].byCategory.map((r) => (
                    <tr key={r.category} className="border-b last:border-0">
                      <td className="py-2 pr-2">
                        {r.category === "uncategorized"
                          ? t("Uncategorized")
                          : t(EXPENSE_CATEGORY_LABEL[r.category])}{" "}
                        ({r.count})
                      </td>
                      <td className="py-2">{money(r.totalUsd)}</td>
                      <td className="py-2">{r.totalSlsh.toLocaleString()} SLSH</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
          </>
        )}
      </Card>

      <Card>
        <CardTitle>{t("Registered payees")}</CardTitle>
        <p className="mb-3 text-sm text-muted-foreground">
          {t(
            "Register rent, electricity, water and other regular payments. Money sent to them is school money automatically, in their category — no notification.",
          )}
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <Field label={t("Name")}>
            <Input
              value={payeeForm.name}
              onChange={(e) => setPayeeForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Mulkiilaha guriga"
            />
          </Field>
          <Field label={t("Phone number")}>
            <Input
              value={payeeForm.phone}
              onChange={(e) => setPayeeForm((f) => ({ ...f, phone: e.target.value }))}
              placeholder="063…"
            />
          </Field>
          <Field label={t("Category")}>
            <NativeSelect
              value={payeeForm.category}
              onChange={(e) =>
                setPayeeForm((f) => ({ ...f, category: e.target.value as ExpenseCategory }))
              }
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(EXPENSE_CATEGORY_LABEL[c])}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Expected amount (USD)")}>
            <Input
              type="number"
              min="0"
              step="0.01"
              value={payeeForm.expectedAmount}
              onChange={(e) => setPayeeForm((f) => ({ ...f, expectedAmount: e.target.value }))}
            />
          </Field>
          <Field label={t("Day of month")}>
            <Input
              type="number"
              min="1"
              max="31"
              value={payeeForm.dayOfMonth}
              onChange={(e) => setPayeeForm((f) => ({ ...f, dayOfMonth: e.target.value }))}
            />
          </Field>
          <div className="flex items-end">
            <Button type="button" onClick={() => void savePayee()}>
              {t("Add payee")}
            </Button>
          </div>
        </div>
        {(overview?.payees.length ?? 0) === 0 ? (
          <EmptyState>{t("No payees registered yet.")}</EmptyState>
        ) : (
          <ul className="mt-3 grid gap-2 text-sm">
            {(overview?.payees ?? []).map((payee) => (
              <li
                key={payee.id}
                className="flex flex-wrap items-center gap-x-3 rounded-xl border p-3"
              >
                <span className="font-semibold">{payee.name}</span>
                <span>{payee.phone}</span>
                <span>{t(EXPENSE_CATEGORY_LABEL[payee.category])}</span>
                {payee.expectedAmount !== null && <span>{money(payee.expectedAmount)}</span>}
                {payee.dayOfMonth !== null && <span>· {payee.dayOfMonth}</span>}
                <span className="text-muted-foreground">
                  {t("Last payment")}:{" "}
                  {payee.lastPaymentAt
                    ? `${payee.lastPaymentAt} · ${money(payee.lastPaymentAmount ?? 0)}`
                    : "—"}{" "}
                  · {t("This month")}: {money(payee.totalThisMonthUsd)} ({payee.paymentsThisMonth})
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setPayeeForm({
                      id: payee.id,
                      name: payee.name,
                      phone: payee.phone,
                      category: payee.category,
                      expectedAmount: payee.expectedAmount?.toString() ?? "",
                      dayOfMonth: payee.dayOfMonth?.toString() ?? "",
                    })
                  }
                >
                  {t("Edit")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => void removePayee(payee.id)}
                >
                  {t("Delete")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardTitle>{t("Learned numbers")}</CardTitle>
        <p className="mb-3 text-sm text-muted-foreground">
          {t(
            "A guardian number matched or confirmed once is remembered: their next payment marks the student paid by itself. An outgoing number categorized once keeps its category (rent, electricity, salary…).",
          )}
        </p>
        {(overview?.learnedGuardians.length ?? 0) === 0 &&
        (overview?.learnedRecipients.length ?? 0) === 0 ? (
          <EmptyState>
            {t(
              "No numbers learned yet — confirm a payment or categorize an outgoing SMS and it will be remembered here.",
            )}
          </EmptyState>
        ) : (
          <ul className="grid gap-1 text-sm">
            {(overview?.learnedGuardians ?? []).map((g) => (
              <li key={`${g.phone}-${g.studentId}`} className="flex flex-wrap gap-x-2">
                <span className="font-semibold">{g.phone}</span>
                <span>
                  {t("Guardian of {student}", { student: g.studentName || g.studentId })}
                  {g.guardianName ? ` · ${g.guardianName}` : ""} · ×{g.timesSeen}
                </span>
              </li>
            ))}
            {(overview?.learnedRecipients ?? []).map((r) => (
              <li key={r.phone} className="flex flex-wrap gap-x-2">
                <span className="font-semibold">{r.phone}</span>
                <span>
                  {t(EXPENSE_CATEGORY_LABEL[r.category])}
                  {r.recipientName ? ` · ${r.recipientName}` : ""} · ×{r.timesSeen}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardTitle>{t("Phone app (automatic SMS)")}</CardTitle>
        <p className="mb-3 text-sm text-muted-foreground">
          {t(
            "Install the MaamulTech app on the school phone, choose the SIM to watch, and paste this code into the app. Zaad/eDahab/EVC SMS then arrive here by themselves — no copying.",
          )}
        </p>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
          <Field label={t("Phone name")}>
            <Input
              placeholder="Taleefanka dugsiga"
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
            />
          </Field>
          <div className="flex items-end">
            <Button type="button" onClick={() => void addDevice()}>
              {t("Create phone code")}
            </Button>
          </div>
        </div>
        {newToken && (
          <Notice tone="warning">
            <span className="font-semibold">
              {t("Copy this code now — it is shown only once.")}
            </span>
            <code className="mt-1 block break-all rounded bg-background p-2 text-xs">
              {newToken}
            </code>
          </Notice>
        )}
        {devices.length > 0 && (
          <ul className="mt-3 grid gap-1 text-sm">
            {devices.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-2">
                <span className="font-semibold">{d.name}</span>
                <span>
                  {d.simLabel ? `${d.simLabel} · ` : ""}
                  {t("Last seen")}:{" "}
                  {d.lastSeenAt
                    ? new Date(d.lastSeenAt).toLocaleString()
                    : t("Never connected yet")}
                  {d.revoked ? ` · ${t("Revoked")}` : ""}
                </span>
                {!d.revoked && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void removeDevice(d.id)}
                  >
                    {t("Revoke")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {loading ? (
        <EmptyState>{t("Loading…")}</EmptyState>
      ) : (
        <>
          {pending.length > 0 && (
            <Card>
              <CardTitle>{t("Waiting for your confirmation")}</CardTitle>
              <div className="grid gap-3">
                {pending.map((row) => (
                  <div key={row.id} className="rounded-xl border p-3">
                    <p className="font-semibold">
                      {amountLabel(row)} · {PROVIDER_LABEL[row.provider]}
                      {row.counterpartyPhone ? ` · ${row.counterpartyPhone}` : ""}
                      {row.counterpartyName ? ` · ${row.counterpartyName}` : ""}
                    </p>
                    <p className="mt-1 break-words text-xs text-muted-foreground">{row.raw}</p>
                    {row.direction === "out" ? (
                      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                        <Field label={t("Category")}>
                          <NativeSelect
                            value={catChoice[row.id] || row.category || "other"}
                            onChange={(e) =>
                              setCatChoice((c) => ({ ...c, [row.id]: e.target.value }))
                            }
                          >
                            {EXPENSE_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {t(EXPENSE_CATEGORY_LABEL[c])}
                              </option>
                            ))}
                          </NativeSelect>
                        </Field>
                        {(catChoice[row.id] || row.category) === "salary" && (
                          <Field label={t("Staff member")}>
                            <NativeSelect
                              value={empChoice[row.id] || row.employeeId || ""}
                              onChange={(e) =>
                                setEmpChoice((c) => ({ ...c, [row.id]: e.target.value }))
                              }
                            >
                              <option value="">—</option>
                              {state.employees.map((e) => (
                                <option key={e.id} value={e.id}>
                                  {e.fullName} · {money(e.salary)}
                                </option>
                              ))}
                            </NativeSelect>
                          </Field>
                        )}
                        <div className="flex items-end gap-2">
                          <Button
                            type="button"
                            disabled={busyId === row.id}
                            onClick={() => void categorize(row)}
                          >
                            <CheckCircle2 className="mr-1 size-4" /> {t("Save")}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busyId === row.id}
                            onClick={() => void ignore(row)}
                          >
                            <EyeOff className="mr-1 size-4" /> {t("Not a fee")}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
                        <Field label={t("Invoice")}>
                          <NativeSelect
                            value={choice[row.id] || row.candidates[0]?.invoiceId || ""}
                            onChange={(e) => setChoice((c) => ({ ...c, [row.id]: e.target.value }))}
                          >
                            <option value="">—</option>
                            {openInvoices.map((o) => (
                              <option key={o.inv.id} value={o.inv.id}>
                                {o.student?.fullName ?? "?"} · {o.inv.number} · {money(o.balance)}
                              </option>
                            ))}
                          </NativeSelect>
                        </Field>
                        {row.currency === "SLSH" && (
                          <Field label={t("Amount in USD")}>
                            <Input
                              type="number"
                              min="0"
                              step="0.01"
                              value={usdAmount[row.id] ?? ""}
                              onChange={(e) =>
                                setUsdAmount((c) => ({ ...c, [row.id]: e.target.value }))
                              }
                            />
                          </Field>
                        )}
                        <div className="flex items-end gap-2">
                          <Button
                            type="button"
                            disabled={busyId === row.id}
                            onClick={() => void confirm(row)}
                          >
                            <CheckCircle2 className="mr-1 size-4" /> {t("Confirm payment")}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busyId === row.id}
                            onClick={() => void ignore(row)}
                          >
                            <EyeOff className="mr-1 size-4" /> {t("Not a fee")}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          )}

          {session?.role === "school_admin" && (
            <Card>
              <CardTitle>{t("Personal (hidden)")}</CardTitle>
              <p className="mb-3 text-sm text-muted-foreground">
                {t("Personal money is not in history, totals or reports.")}
              </p>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={showPersonal}
                  onChange={(e) => setShowPersonal(e.target.checked)}
                />
                {t("Show personal transactions")} ({overview?.personalRows.length ?? 0})
              </label>
              {showPersonal && (
                <ul className="mt-3 grid gap-2 text-sm">
                  {(overview?.personalRows ?? []).map((row) => (
                    <li
                      key={row.id}
                      className="flex flex-wrap items-center gap-x-3 rounded-xl border p-3"
                    >
                      <span>{row.date ?? row.createdAt.slice(0, 10)}</span>
                      <span className="font-semibold">{amountLabel(row)}</span>
                      <span>{row.counterpartyName || row.counterpartyPhone || "—"}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={busyId === row.id}
                        onClick={() => void classify({ id: row.id }, "school", row.id)}
                      >
                        {t("Move to school money")}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {(overview?.scopeRules.length ?? 0) > 0 && (
                <>
                  <p className="mt-4 font-semibold">{t("Remembered numbers")}</p>
                  <ul className="mt-1 grid gap-1 text-sm">
                    {(overview?.scopeRules ?? []).map((rule) => (
                      <li key={rule.phone} className="flex flex-wrap items-center gap-x-2">
                        <span className="font-semibold">{rule.phone}</span>
                        <span>
                          {rule.personName ? `${rule.personName} · ` : ""}
                          {t(rule.scope === "school" ? "School money" : "Personal money")}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            void deleteScopeRule(rule.phone)
                              .then(load)
                              .catch(() => undefined)
                          }
                        >
                          {t("Forget")}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </Card>
          )}

          <Card>
            <CardTitle>
              {t("Mobile-money history")} · {t("School money only")}
            </CardTitle>
            {rest.length === 0 ? (
              <EmptyState>{t("No mobile-money SMS imported yet.")}</EmptyState>
            ) : (
              <TableWrap>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 pr-2">{t("Date")}</th>
                      <th className="py-2 pr-2">{t("Provider")}</th>
                      <th className="py-2 pr-2">{t("From / to")}</th>
                      <th className="py-2 pr-2">{t("Amount")}</th>
                      <th className="py-2 pr-2">{t("Balance")}</th>
                      <th className="py-2">{t("Status")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rest.map((row) => (
                      <tr key={row.id} className="border-b last:border-0">
                        <td className="py-2 pr-2">{row.date ?? row.createdAt.slice(0, 10)}</td>
                        <td className="py-2 pr-2">{PROVIDER_LABEL[row.provider]}</td>
                        <td className="py-2 pr-2">
                          {row.counterpartyName || row.counterpartyPhone || "—"}
                        </td>
                        <td className="py-2 pr-2 font-semibold">{amountLabel(row)}</td>
                        <td className="py-2 pr-2">
                          {row.balanceAfter !== null ? money(row.balanceAfter) : "—"}
                        </td>
                        <td className="py-2">
                          {row.status === "matched"
                            ? t("Matched")
                            : row.status === "ignored"
                              ? t("Ignored")
                              : t("Unmatched")}
                          {row.direction === "out" && row.category
                            ? ` · ${t(EXPENSE_CATEGORY_LABEL[row.category])}`
                            : ""}
                          {row.direction === "out" &&
                            row.status !== "matched" &&
                            row.status !== "ignored" && (
                              <>
                                <NativeSelect
                                  value={catChoice[row.id] || row.category || "other"}
                                  onChange={(e) =>
                                    setCatChoice((c) => ({ ...c, [row.id]: e.target.value }))
                                  }
                                >
                                  {EXPENSE_CATEGORIES.map((c) => (
                                    <option key={c} value={c}>
                                      {t(EXPENSE_CATEGORY_LABEL[c])}
                                    </option>
                                  ))}
                                </NativeSelect>
                                {(catChoice[row.id] || row.category) === "salary" && (
                                  <NativeSelect
                                    value={empChoice[row.id] || row.employeeId || ""}
                                    onChange={(e) =>
                                      setEmpChoice((c) => ({ ...c, [row.id]: e.target.value }))
                                    }
                                  >
                                    <option value="">—</option>
                                    {state.employees.map((e) => (
                                      <option key={e.id} value={e.id}>
                                        {e.fullName} · {money(e.salary)}
                                      </option>
                                    ))}
                                  </NativeSelect>
                                )}
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={busyId === row.id}
                                  onClick={() => void categorize(row)}
                                >
                                  {t("Save")}
                                </Button>
                              </>
                            )}
                          {row.status === "unmatched" && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={busyId === row.id}
                              onClick={() => void ignore(row)}
                            >
                              {t("Not a fee")}
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableWrap>
            )}
          </Card>
        </>
      )}
    </PageShell>
  );
}
