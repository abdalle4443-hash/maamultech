import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, ClipboardPaste, EyeOff, Wallet } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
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
  importMobileMoneySms,
  listMobileMoney,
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
  type ExpenseCategory,
} from "@/lib/mobile-money";
import { summarizeInvoice } from "@/lib/school";
import { useAppState, useSession } from "@/lib/store";

export const Route = createFileRoute("/_school/mobile-money")({
  head: () =>
    pageHead(
      "Mobile Money",
      "Paste Zaad, eDahab or EVC Plus SMS and match fee payments to student invoices.",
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
  const [paste, setPaste] = useState("");
  const [importing, setImporting] = useState(false);
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [usdAmount, setUsdAmount] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");
  const [catChoice, setCatChoice] = useState<Record<string, string>>({});
  const [empChoice, setEmpChoice] = useState<Record<string, string>>({});
  const [threshold, setThreshold] = useState("");
  const [devices, setDevices] = useState<SmsDeviceRow[]>([]);
  const [deviceName, setDeviceName] = useState("");
  const [newToken, setNewToken] = useState("");

  const canUse = session?.role === "school_admin" || session?.role === "cashier";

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

  async function importSms(event: FormEvent) {
    event.preventDefault();
    setImporting(true);
    try {
      const r = await importMobileMoneySms(paste);
      toast.success(
        t("{imported} SMS imported: {matched} matched, {pending} to confirm, {dup} duplicates.", {
          imported: r.imported,
          matched: r.autoMatched,
          pending: r.needsConfirm,
          dup: r.duplicates,
        }),
      );
      setPaste("");
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not import those SMS.");
    } finally {
      setImporting(false);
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
            <span className="font-semibold">{t("Copy this code now — it is shown only once.")}</span>
            <code className="mt-1 block break-all rounded bg-background p-2 text-xs">{newToken}</code>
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
                  {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString() : t("Never connected yet")}
                  {d.revoked ? ` · ${t("Revoked")}` : ""}
                </span>
                {!d.revoked && (
                  <Button type="button" variant="outline" size="sm" onClick={() => void removeDevice(d.id)}>
                    {t("Revoke")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardTitle>
          <ClipboardPaste className="mr-1 inline size-5" /> {t("Paste payment SMS")}
        </CardTitle>
        <p className="mb-3 text-sm text-muted-foreground">
          {t(
            "Copy the Zaad, eDahab or EVC Plus SMS from the school phone and paste them here. An exact match marks the invoice paid by itself; anything unclear waits for you below.",
          )}
        </p>
        <form onSubmit={importSms} className="grid gap-3">
          <textarea
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            rows={5}
            required
            placeholder="[Zaad Service] Waxaad $15 ka heshay 063…"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
          />
          <div>
            <Button type="submit" disabled={importing || !paste.trim()}>
              {importing ? t("Loading…") : t("Import and match")}
            </Button>
          </div>
        </form>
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
                            onChange={(e) => setCatChoice((c) => ({ ...c, [row.id]: e.target.value }))}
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
                              onChange={(e) => setEmpChoice((c) => ({ ...c, [row.id]: e.target.value }))}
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
                          <Button type="button" disabled={busyId === row.id} onClick={() => void categorize(row)}>
                            <CheckCircle2 className="mr-1 size-4" /> {t("Save")}
                          </Button>
                          <Button type="button" variant="outline" disabled={busyId === row.id} onClick={() => void ignore(row)}>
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

          <Card>
            <CardTitle>{t("Mobile-money history")}</CardTitle>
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
                          {row.direction === "out" && row.status !== "matched" && row.status !== "ignored" && (
                            <>
                              <NativeSelect
                                value={catChoice[row.id] || row.category || "other"}
                                onChange={(e) => setCatChoice((c) => ({ ...c, [row.id]: e.target.value }))}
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
                                  onChange={(e) => setEmpChoice((c) => ({ ...c, [row.id]: e.target.value }))}
                                >
                                  <option value="">—</option>
                                  {state.employees.map((e) => (
                                    <option key={e.id} value={e.id}>
                                      {e.fullName} · {money(e.salary)}
                                    </option>
                                  ))}
                                </NativeSelect>
                              )}
                              <Button type="button" variant="ghost" size="sm" disabled={busyId === row.id} onClick={() => void categorize(row)}>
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
