import { createFileRoute } from "@tanstack/react-router";
import { FileStack, Printer, Search } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  PageShell,
  TableWrap,
} from "@/components/school/ui";
import { ExportButtons } from "@/components/school/ExportButtons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { busFeeServiceId, planBusFeeBatch } from "@/lib/buses";
import {
  combinedInvoiceLines,
  defaultBusFeeService,
  defaultSchoolFeeService,
  planCombinedFeeBatch,
} from "@/lib/combined-fee";
import { employeeFeeServiceId, planEmployeeFeeBatch } from "@/lib/employee-fee";
import { addDaysISO, formatDate, money, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import {
  batchFeeTypesForOrg,
  normalizeOrgType,
  scholarshipDiscount,
  type BatchFeeType,
} from "@/lib/madrasa";
import {
  alreadyInvoiced,
  alreadyInvoicedAny,
  invoiceTotals,
  issueNumber,
  round2,
} from "@/lib/school";
import { update, useAppState, useSession } from "@/lib/store";
import type { Invoice } from "@/lib/types";

export const Route = createFileRoute("/_school/batch-invoices")({
  head: () =>
    pageHead("Batch Invoices", "Create the same invoice for every student in a class at once."),
  component: BatchInvoicesPage,
});

function BatchInvoicesPage() {
  const s = useAppState();
  const session = useSession();
  const t = useT();
  // Phase 34: a madrasa has no buses — Bus Fee / Combined modes hidden.
  const isMadrasa = normalizeOrgType(session?.orgType) === "madrasa";
  const feeTypes = batchFeeTypesForOrg(isMadrasa ? "madrasa" : "school");
  const [feeTypeChoice, setFeeType] = useState<BatchFeeType>("service");
  const feeType = feeTypes.includes(feeTypeChoice) ? feeTypeChoice : "service";
  const [busChoice, setBusChoice] = useState("");
  const [classChoice, setClassChoice] = useState("");
  const [serviceChoice, setServiceChoice] = useState("");
  const [schoolServiceChoice, setSchoolServiceChoice] = useState("");
  const [busServiceChoice, setBusServiceChoice] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [priceChoice, setPriceChoice] = useState<string | null>(null);
  const [schoolPriceChoice, setSchoolPriceChoice] = useState<string | null>(null);
  const [busPriceChoice, setBusPriceChoice] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [date, setDate] = useState(todayISO());
  const [requiredDate, setRequiredDate] = useState(addDaysISO(todayISO(), 14));
  const [skipFullChoice, setSkipFull] = useState(true);
  const [halfDiscountChoice, setHalfDiscount] = useState(true);
  // Phase 37: in a madrasa the 3 scholarship options always apply —
  // full waiver (100%) skipped, half waiver (50%) pays half, no waiver
  // pays in full. The toggles are a school choice and hide there.
  const skipFull = isMadrasa ? true : skipFullChoice;
  const halfDiscount = isMadrasa ? true : halfDiscountChoice;

  // The choices fall back to the first class/service, so they are right even when
  // the data finished loading after this page opened.
  const classId = s.classes.some((c) => c.id === classChoice)
    ? classChoice
    : (s.classes[0]?.id ?? "");
  const serviceId = s.services.some((x) => x.id === serviceChoice)
    ? serviceChoice
    : (s.services[0]?.id ?? "");
  const service = s.services.find((x) => x.id === serviceId);
  const price = priceChoice ?? String(service?.defaultPrice ?? "");
  const bus = s.buses.find((b) => b.id === busChoice) ?? s.buses[0];
  const busPlan = bus ? planBusFeeBatch(s, bus, date, { skipFull, halfDiscount }) : null;
  const employeePlan = service
    ? planEmployeeFeeBatch(s, service, date, { skipFull, halfDiscount })
    : null;
  // Combined mode defaults to the "Lacag Bille" (school) and "Lacag Buss" (bus)
  // services when the school has them, otherwise the first service.
  const schoolService = s.services.some((x) => x.id === schoolServiceChoice)
    ? s.services.find((x) => x.id === schoolServiceChoice)
    : defaultSchoolFeeService(s);
  const busService = s.services.some((x) => x.id === busServiceChoice)
    ? s.services.find((x) => x.id === busServiceChoice)
    : defaultBusFeeService(s);
  const schoolPrice = schoolPriceChoice ?? String(schoolService?.defaultPrice ?? "");
  const busPrice = busPriceChoice ?? String(busService?.defaultPrice ?? "");
  const combinedPlan =
    bus && schoolService && busService
      ? planCombinedFeeBatch(s, bus, schoolService, busService, date, {
          skipFull,
          halfDiscount,
          schoolPrice: Number(schoolPrice) || 0,
          busPrice: Number(busPrice) || 0,
        })
      : null;
  const classStudents = s.students.filter((st) => st.classId === classId);
  // Phase 38: deactivated/inactive students get no new batch invoices.
  const eligible = classStudents.filter(
    (st) =>
      st.isActive !== false &&
      !(skipFull && (st.scholarship === "Full" || st.scholarship === "Free")),
  );
  const duplicates =
    feeType === "combined"
      ? (combinedPlan?.duplicates ?? new Set<string>())
      : feeType === "bus" && busPlan
        ? busPlan.duplicates
        : feeType === "employee" && employeePlan
          ? employeePlan.duplicates
          : alreadyInvoiced(
              s.invoices,
              serviceId,
              date,
              eligible.map((st) => st.id),
            );
  const targets =
    feeType === "combined"
      ? (combinedPlan?.targets ?? [])
      : feeType === "bus" && busPlan
        ? busPlan.targets
        : feeType === "employee" && employeePlan
          ? employeePlan.targets
          : eligible.filter((st) => !duplicates.has(st.id));
  const busOnBoard = bus ? s.students.filter((st) => st.busId === bus.id).length : 0;

  const batches = useMemo(() => {
    const map = new Map<string, Invoice[]>();
    for (const inv of s.invoices) {
      if (!inv.batchId) continue;
      map.set(inv.batchId, [...(map.get(inv.batchId) ?? []), inv]);
    }
    return [...map.entries()]
      .map(([id, list]) => {
        const first = list[0];
        const firstStudent = s.students.find((st) => st.id === first?.studentId);
        // A combined invoice has two lines — show both, e.g. "Lacag Bille + Lacag Buss".
        const description = first?.lines.map((l) => l.description).join(" + ") ?? "—";
        const firstLine = first?.lines[0]?.description ?? "";
        const className = firstLine.startsWith("Bus Fee — ")
          ? firstLine.replace("Bus Fee — ", "")
          : firstLine.startsWith("Employee sponsored Fee — ")
            ? "Employee sponsored"
            : first && first.lines.length > 1
              ? // Combined batch: every student rides the same bus — show the bus, not one class.
                (s.buses.find((b) => b.id === firstStudent?.busId)?.name ??
                s.classes.find((c) => c.id === firstStudent?.classId)?.name ??
                "—")
              : (s.classes.find((c) => c.id === firstStudent?.classId)?.name ?? "—");
        return {
          id,
          list,
          date: first?.date ?? "",
          description,
          className,
          total: round2(list.reduce((a, i) => a + invoiceTotals(i).total, 0)),
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [s]);
  const visibleBatches = batches.filter((b) => {
    const term = q.trim().toLowerCase();
    if (!term) return true;
    return (
      b.className.toLowerCase().includes(term) ||
      b.description.toLowerCase().includes(term) ||
      b.date.includes(term)
    );
  });

  function create(e: FormEvent) {
    e.preventDefault();
    const qty =
      feeType === "bus" || feeType === "employee" || feeType === "combined" ? 1 : Number(quantity);
    const unitPrice =
      feeType === "bus"
        ? (bus?.monthlyFee ?? 0)
        : feeType === "combined"
          ? round2((Number(schoolPrice) || 0) + (Number(busPrice) || 0))
          : Number(price);
    if (feeType === "bus" || feeType === "combined") {
      if (!bus) {
        toast.error(t("Add a bus first."));
        return;
      }
    }
    if (feeType === "combined") {
      if (!schoolService || !busService) {
        toast.error(t("Choose a service."));
        return;
      }
    } else if (feeType !== "bus" && !service) {
      toast.error(t("Choose a service."));
      return;
    }
    if (!(qty > 0)) {
      toast.error(t("Quantity must be more than 0."));
      return;
    }
    if (!(unitPrice > 0)) {
      toast.error(t("Price must be more than 0."));
      return;
    }
    if (!date) {
      toast.error(t("Invoice date is required."));
      return;
    }
    if (requiredDate && requiredDate < date) {
      toast.error(t("Required date cannot be before the invoice date."));
      return;
    }
    if (targets.length === 0) {
      toast.error(
        duplicates.size > 0
          ? t("Every student already has this invoice for the month.")
          : t("No students to invoice."),
      );
      return;
    }
    const itemName =
      feeType === "bus" && bus
        ? `Bus Fee — ${bus.name}`
        : feeType === "employee"
          ? `Employee sponsored Fee — ${service!.name}`
          : feeType === "combined"
            ? `${schoolService!.name} + ${busService!.name}`
            : service!.name;
    if (
      !window.confirm(
        t('Create {count} invoice(s) for "{itemName}"?', { count: targets.length, itemName }),
      )
    )
      return;

    const batchId = uid();
    const created = new Date().toISOString();
    let made = 0;
    update((x) => {
      // Re-check against the latest data so running the same batch twice cannot invoice anyone twice.
      const done =
        feeType === "bus" && bus
          ? alreadyInvoiced(
              x.invoices,
              busFeeServiceId(bus.id),
              date,
              targets.map((st) => st.id),
            )
          : feeType === "employee"
            ? alreadyInvoiced(
                x.invoices,
                employeeFeeServiceId(service!.id),
                date,
                targets.map((st) => st.id),
              )
            : feeType === "combined" && bus && schoolService && busService
              ? // Either service (or the Bus Fee batch for the same bus) already charged = skip.
                alreadyInvoicedAny(
                  x.invoices,
                  [schoolService.id, busService.id, busFeeServiceId(bus.id)],
                  date,
                  targets.map((st) => st.id),
                )
              : alreadyInvoiced(
                  x.invoices,
                  service!.id,
                  date,
                  targets.map((st) => st.id),
                );
      const todo = targets.filter((st) => !done.has(st.id));
      const numbers = x.invoices.map((i) => i.number);
      let counters = x.counters;
      const newInvoices: Invoice[] = todo.map((st) => {
        const issued = issueNumber(counters, "INV", numbers);
        counters = issued.counters;
        numbers.push(issued.number);
        const amount = round2(qty * unitPrice);
        return {
          id: uid(),
          number: issued.number,
          studentId: st.id,
          address: st.address || x.school.address || "—",
          reference: "Batch invoice",
          location: "",
          date,
          requiredDate,
          lines:
            feeType === "combined" && schoolService && busService
              ? // ONE invoice, TWO lines: school fee + bus fee.
                combinedInvoiceLines(
                  schoolService,
                  busService,
                  Number(schoolPrice) || 0,
                  Number(busPrice) || 0,
                ).map((l) => ({ ...l, id: uid() }))
              : [
                  {
                    id: uid(),
                    serviceId:
                      feeType === "bus" && bus
                        ? busFeeServiceId(bus.id)
                        : feeType === "employee"
                          ? employeeFeeServiceId(service!.id)
                          : service!.id,
                    description: itemName,
                    unit: feeType === "bus" || feeType === "employee" ? "month" : service!.unit,
                    quantity: qty,
                    unitPrice,
                    taxPct: 0,
                  },
                ],
          // Madrasa: exact 0/50/100 waiver. School: existing toggles.
          discount: isMadrasa
            ? scholarshipDiscount(amount, st.scholarship)
            : halfDiscount && st.scholarship === "Half"
              ? round2(amount / 2)
              : 0,
          batchId,
          createdAt: created,
        };
      });
      made = newInvoices.length;
      return { ...x, counters, invoices: [...x.invoices, ...newInvoices] };
    });
    if (made === 0) {
      toast.info(t("Nothing was created — every student already has this invoice for the month."));
      return;
    }
    toast.success(t("{count} invoice(s) created", { count: made }));
  }

  function removeBatch(id: string, count: number) {
    const hasPayments = s.payments.some(
      (p) => s.invoices.find((i) => i.id === p.invoiceId)?.batchId === id,
    );
    if (hasPayments) {
      toast.error(t("Some invoices in this batch already have payments, so it can't be deleted."));
      return;
    }
    if (!window.confirm(t("Delete all {count} invoices in this batch?", { count }))) return;
    update((x) => ({ ...x, invoices: x.invoices.filter((i) => i.batchId !== id) }));
    toast.success(t("Batch deleted"));
  }

  return (
    <PageShell
      module="batch"
      description={t("Create the same invoice for every student in a class at once.")}
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
        <Card>
          <CardTitle>{t("New batch")}</CardTitle>
          {s.classes.length === 0 && (isMadrasa || s.buses.length === 0) ? (
            <EmptyState>
              {isMadrasa
                ? t("Add classes in Settings first.")
                : t("Add classes in Settings (or buses in Buses) first.")}
            </EmptyState>
          ) : (
            <form onSubmit={create} className="grid grid-cols-2 gap-3">
              <Field label={t("Fee type")} required>
                <NativeSelect
                  value={feeType}
                  onChange={(e) => setFeeType(e.target.value as BatchFeeType)}
                >
                  <option value="service">{t("Service (per class)")}</option>
                  {!isMadrasa && <option value="bus">{t("Bus Fee (per bus)")}</option>}
                  <option value="employee">{t("Employee sponsored Fee")}</option>
                  {!isMadrasa && <option value="combined">{t("Combined (school + bus)")}</option>}
                </NativeSelect>
              </Field>
              {feeType === "combined" ? (
                <>
                  <Field label={t("Bus")} required>
                    <NativeSelect
                      value={bus?.id ?? ""}
                      onChange={(e) => setBusChoice(e.target.value)}
                    >
                      {s.buses.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} — {b.route}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field label={t("School fee service")} required>
                    <NativeSelect
                      value={schoolService?.id ?? ""}
                      onChange={(e) => {
                        setSchoolServiceChoice(e.target.value);
                        setSchoolPriceChoice(null);
                      }}
                    >
                      {s.services.map((sv) => (
                        <option key={sv.id} value={sv.id}>
                          {sv.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field label={t("Bus fee service")} required>
                    <NativeSelect
                      value={busService?.id ?? ""}
                      onChange={(e) => {
                        setBusServiceChoice(e.target.value);
                        setBusPriceChoice(null);
                      }}
                    >
                      {s.services.map((sv) => (
                        <option key={sv.id} value={sv.id}>
                          {sv.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                </>
              ) : feeType === "bus" ? (
                <Field label={t("Bus")} required>
                  <NativeSelect
                    value={bus?.id ?? ""}
                    onChange={(e) => setBusChoice(e.target.value)}
                  >
                    {s.buses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} — {b.route}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              ) : feeType === "employee" ? (
                <Field label={t("Service")} required>
                  <NativeSelect
                    value={serviceId}
                    onChange={(e) => {
                      setServiceChoice(e.target.value);
                      setPriceChoice(null);
                    }}
                  >
                    {s.services.map((sv) => (
                      <option key={sv.id} value={sv.id}>
                        {sv.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              ) : (
                <>
                  <Field label={t("Class")} required>
                    <NativeSelect value={classId} onChange={(e) => setClassChoice(e.target.value)}>
                      {s.classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field label={t("Service")} required>
                    <NativeSelect
                      value={serviceId}
                      onChange={(e) => {
                        setServiceChoice(e.target.value);
                        setPriceChoice(null);
                      }}
                    >
                      {s.services.map((sv) => (
                        <option key={sv.id} value={sv.id}>
                          {sv.name}
                        </option>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field label={t("Quantity")} required>
                    <Input
                      className="h-10"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                    />
                  </Field>
                </>
              )}
              {feeType === "combined" ? (
                <>
                  <Field label={t("School fee price (USD)")} required>
                    <Input
                      className="h-10"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={schoolPrice}
                      onChange={(e) => setSchoolPriceChoice(e.target.value)}
                    />
                  </Field>
                  <Field label={t("Bus fee price (USD)")} required>
                    <Input
                      className="h-10"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={busPrice}
                      onChange={(e) => setBusPriceChoice(e.target.value)}
                    />
                  </Field>
                </>
              ) : (
                <Field label={t("Unit price (USD)")} required>
                  <Input
                    className="h-10"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={feeType === "bus" ? String(bus?.monthlyFee ?? "") : price}
                    disabled={feeType === "bus"}
                    onChange={(e) => setPriceChoice(e.target.value)}
                  />
                </Field>
              )}
              <Field label={t("Invoice date")} required>
                <Input
                  className="h-10"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              </Field>
              <Field label={t("Required date")}>
                <Input
                  className="h-10"
                  type="date"
                  value={requiredDate}
                  onChange={(e) => setRequiredDate(e.target.value)}
                />
              </Field>
              {isMadrasa ? (
                <p className="col-span-2 text-sm text-muted-foreground">
                  {t(
                    "Scholarship is applied automatically: full waiver students are skipped, half-waiver students pay half, everyone else pays in full.",
                  )}
                </p>
              ) : (
                <>
                  <label className="col-span-2 flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={skipFull}
                      onChange={(e) => setSkipFull(e.target.checked)}
                    />
                    {t("Skip students with a Full or Free scholarship")}
                  </label>
                  <label className="col-span-2 flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={halfDiscount}
                      onChange={(e) => setHalfDiscount(e.target.checked)}
                    />
                    {t("Give Half-scholarship students a 50% discount")}
                  </label>
                </>
              )}
              <p className="col-span-2 text-sm text-muted-foreground">
                {feeType === "combined" ? (
                  <>
                    {t(
                      "{count} of {total} student(s) on this bus will get a combined invoice of {amount} each ({school} + {bus}).",
                      {
                        count: targets.length,
                        total: busOnBoard,
                        amount: money(round2((Number(schoolPrice) || 0) + (Number(busPrice) || 0))),
                        school: money(round2(Number(schoolPrice) || 0)),
                        bus: money(round2(Number(busPrice) || 0)),
                      },
                    )}
                  </>
                ) : feeType === "bus" ? (
                  <>
                    {targets.length} of {busOnBoard} student(s) on this bus will get a Bus Fee
                    invoice of {money(round2(bus?.monthlyFee ?? 0))} each.
                  </>
                ) : feeType === "employee" ? (
                  <>
                    {t(
                      "{count} of {total} employee-sponsored student(s) will get an invoice of {amount} each.",
                      {
                        count: targets.length,
                        total: s.students.filter((st) => st.employeeSponsored).length,
                        amount: money(round2(Number(price) || 0)),
                      },
                    )}
                  </>
                ) : (
                  <>
                    {t(
                      "{count} of {total} student(s) in this class will get an invoice of {amount}.",
                      {
                        count: targets.length,
                        total: classStudents.length,
                        amount: money(round2((Number(quantity) || 0) * (Number(price) || 0))),
                      },
                    )}
                  </>
                )}
                {duplicates.size > 0 &&
                  (feeType === "combined"
                    ? ` ${t("{count} already invoiced for one of these services this month — skipped.", { count: duplicates.size })}`
                    : ` ${t("{count} already invoiced for this service this month — skipped.", { count: duplicates.size })}`)}
              </p>
              {s.services.length === 0 && (
                <p className="col-span-2 text-sm text-muted-foreground">
                  {t(
                    "No fee set yet — add one in Services (Adeegyo) first, e.g. the monthly fee with its price, then come back here.",
                  )}
                </p>
              )}
              <Button type="submit" className="col-span-2 h-10">
                <FileStack /> {t("Create invoices")}
              </Button>
            </form>
          )}
        </Card>
        <Card>
          <CardTitle>
            {t("Past batches")} ({batches.length})
          </CardTitle>
          <div className="relative mb-3">
            <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-10 ps-9"
              placeholder={t("Search class, item or date")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <div className="mb-3 flex justify-end">
            <ExportButtons
              filename="batch-invoices"
              title={t("Batch invoices")}
              columns={["Date", isMadrasa ? "Class" : "Class / Bus", "Item", "Invoices", "Total"]}
              rows={visibleBatches.map((b) => [
                b.date,
                b.className,
                b.description,
                b.list.length,
                b.total,
              ])}
            />
          </div>
          {visibleBatches.length === 0 ? (
            <EmptyState>
              {batches.length === 0
                ? t("No batch invoices yet.")
                : t("No batches match your search.")}
            </EmptyState>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>{t("Date")}</th>
                  <th>{t("Class")}</th>
                  <th>{t("Item")}</th>
                  <th className="text-end">{t("Invoices")}</th>
                  <th className="text-end">{t("Total")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visibleBatches.map((b) => (
                  <tr key={b.id}>
                    <td className="whitespace-nowrap">{formatDate(b.date)}</td>
                    <td>{b.className}</td>
                    <td>{b.description}</td>
                    <td className="text-end">{b.list.length}</td>
                    <td className="whitespace-nowrap text-end font-bold">{money(b.total)}</td>
                    <td>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => removeBatch(b.id, b.list.length)}
                      >
                        {t("Delete")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </div>
    </PageShell>
  );
}
