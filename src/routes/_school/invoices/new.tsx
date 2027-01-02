import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Plus, Printer, Trash2 } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Card, CardTitle, Field, NativeSelect, PageShell } from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addDaysISO, money, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import {
  invoiceTotals,
  issueNumber,
  lineAmount,
  nextNumber,
  paidForInvoice,
  round2,
  validateInvoice,
  validateInvoiceAgainstPayments,
} from "@/lib/school";
import { getState, update, useAppState } from "@/lib/store";
import type { InvoiceLine } from "@/lib/types";

export const Route = createFileRoute("/_school/invoices/new")({
  // /invoices/new?edit=<invoice id> opens an existing invoice for editing.
  validateSearch: (search: Record<string, unknown>): { edit?: string } =>
    typeof search["edit"] === "string" && search["edit"] ? { edit: search["edit"] } : {},
  head: () => pageHead("New Invoice", "Create or edit an invoice for a student."),
  component: NewInvoicePage,
});

const blankLine = (): InvoiceLine => ({
  id: uid(),
  serviceId: null,
  description: "",
  unit: "",
  quantity: 1,
  unitPrice: 0,
  taxPct: 0,
});

function NewInvoicePage() {
  const t = useT();
  const s = useAppState();
  const navigate = useNavigate();
  const { edit } = Route.useSearch();
  const editing = edit ? s.invoices.find((i) => i.id === edit) : undefined;
  const [studentId, setStudentId] = useState(editing?.studentId ?? "");
  const [address, setAddress] = useState(editing?.address ?? "");
  const [reference, setReference] = useState(editing?.reference ?? "");
  const [location, setLocation] = useState(editing?.location ?? "");
  const [date, setDate] = useState(editing?.date ?? todayISO());
  const [requiredDate, setRequiredDate] = useState(
    editing?.requiredDate ?? addDaysISO(todayISO(), 14),
  );
  const [lines, setLines] = useState<InvoiceLine[]>(() =>
    editing && editing.lines.length > 0 ? editing.lines.map((l) => ({ ...l })) : [blankLine()],
  );
  const [discount, setDiscount] = useState(String(editing?.discount ?? 0));
  const [errors, setErrors] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);

  const discountNum = Number(discount) || 0;
  const totals = useMemo(
    () => invoiceTotals({ lines, discount: discountNum }),
    [lines, discountNum],
  );
  const nextNo = nextNumber(
    "INV",
    s.invoices.map((i) => i.number),
    4,
    s.counters["INV"] ?? 0,
  );

  function setLine(id: string, patch: Partial<InvoiceLine>) {
    setDirty(true);
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function chooseService(id: string, serviceId: string) {
    const sv = s.services.find((x) => x.id === serviceId);
    if (!sv) return setLine(id, { serviceId: null });
    setLine(id, { serviceId, description: sv.name, unit: sv.unit, unitPrice: sv.defaultPrice });
  }

  function chooseStudent(id: string) {
    setDirty(true);
    setStudentId(id);
    const st = s.students.find((x) => x.id === id);
    if (st && !address.trim()) setAddress(st.address);
  }

  function save() {
    const draft = { studentId, address, date, requiredDate, lines, discount: discountNum };
    const errs = validateInvoice(draft);
    setErrors(errs);
    if (errs.length) {
      toast.error(t("Please fix the highlighted problems."));
      return;
    }
    const cleanLines = lines
      .filter((l) => l.description.trim() || l.serviceId)
      .map((l) => ({
        ...l,
        quantity: Number(l.quantity),
        unitPrice: round2(Number(l.unitPrice)),
        taxPct: Number(l.taxPct),
      }));

    if (editing) {
      const fresh = getState();
      const paid = paidForInvoice(editing.id, fresh.payments);
      const newTotal = invoiceTotals({ lines: cleanLines, discount: round2(discountNum) }).total;
      const paidError = validateInvoiceAgainstPayments(newTotal, paid);
      if (paidError) {
        setErrors([paidError]);
        toast.error(paidError);
        return;
      }
      update((x) => ({
        ...x,
        invoices: x.invoices.map((i) =>
          i.id === editing.id
            ? {
                ...i,
                studentId,
                address: address.trim(),
                reference: reference.trim(),
                location: location.trim(),
                date,
                requiredDate,
                lines: cleanLines,
                discount: round2(discountNum),
              }
            : i,
        ),
      }));
      toast.success(t("Invoice {number} updated", { number: editing.number }));
      navigate({ to: "/invoices/$invoiceId", params: { invoiceId: editing.id } });
      return;
    }

    const id = uid();
    let number = "";
    update((x) => {
      const issued = issueNumber(
        x.counters,
        "INV",
        x.invoices.map((i) => i.number),
      );
      number = issued.number;
      return {
        ...x,
        counters: issued.counters,
        invoices: [
          ...x.invoices,
          {
            id,
            number: issued.number,
            studentId,
            address: address.trim(),
            reference: reference.trim(),
            location: location.trim(),
            date,
            requiredDate,
            lines: cleanLines,
            discount: round2(discountNum),
            batchId: null,
            createdAt: new Date().toISOString(),
          },
        ],
      };
    });
    toast.success(t("Invoice {number} saved", { number }));
    navigate({ to: "/invoices/$invoiceId", params: { invoiceId: id } });
  }

  function discard() {
    if (dirty && !window.confirm(t("Discard this invoice? Your changes will be lost."))) return;
    navigate({ to: "/invoices" });
  }

  if (edit && !editing) {
    return (
      <PageShell module="invoices" title={t("Invoice not found")} backTo="invoices">
        <Card>
          <p className="text-sm text-muted-foreground">
            {t("This invoice does not exist (it may have been deleted).")}{" "}
            <Link to="/invoices" className="font-semibold text-primary">
              {t("Back to invoices")}
            </Link>
          </p>
        </Card>
      </PageShell>
    );
  }

  return (
    <PageShell
      module="invoices"
      title={editing ? t("Edit {number}", { number: editing.number }) : t("New Invoice")}
      backTo="invoices"
      description={
        editing
          ? t("Changes keep the same invoice number and payments.")
          : t("Will be saved as {number}.", { number: nextNo })
      }
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <Card>
        <CardTitle>{t("Invoice details")}</CardTitle>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Student" required>
            <NativeSelect value={studentId} onChange={(e) => chooseStudent(e.target.value)}>
              <option value="">{t("Choose a student")}</option>
              {s.students
                .slice()
                .sort((a, b) => a.fullName.localeCompare(b.fullName))
                .map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName} — {s.classes.find((c) => c.id === st.classId)?.name ?? ""}
                  </option>
                ))}
            </NativeSelect>
          </Field>
          <Field label="Address" required className="lg:col-span-2">
            <Input
              className="h-10"
              value={address}
              onChange={(e) => {
                setDirty(true);
                setAddress(e.target.value);
              }}
            />
          </Field>
          <Field label="Reference">
            <Input
              className="h-10"
              value={reference}
              onChange={(e) => {
                setDirty(true);
                setReference(e.target.value);
              }}
            />
          </Field>
          <Field label="Location">
            <Input
              className="h-10"
              value={location}
              onChange={(e) => {
                setDirty(true);
                setLocation(e.target.value);
              }}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Invoice Date" required>
              <Input
                className="h-10"
                type="date"
                value={date}
                onChange={(e) => {
                  setDirty(true);
                  setDate(e.target.value);
                }}
              />
            </Field>
            <Field label="Required Date">
              <Input
                className="h-10"
                type="date"
                value={requiredDate}
                onChange={(e) => {
                  setDirty(true);
                  setRequiredDate(e.target.value);
                }}
              />
            </Field>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle
          right={
            s.services.length === 0 ? (
              <Link to="/services" className="text-sm font-semibold text-primary">
                {t("Add services")}
              </Link>
            ) : undefined
          }
        >
          {t("Invoice Lines")}
        </CardTitle>
        <div className="hidden grid-cols-[1.3fr_1.6fr_0.7fr_0.6fr_0.8fr_0.6fr_0.8fr_auto] gap-2 border-b pb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground lg:grid">
          <span>{t("Service")}</span>
          <span>{t("Description")}</span>
          <span>{t("Unit")}</span>
          <span>{t("Quantity")}</span>
          <span>{t("Unit Price")}</span>
          <span>{t("Tax %")}</span>
          <span className="text-end">{t("Amount")}</span>
          <span className="w-9" />
        </div>
        <div className="divide-y">
          {lines.map((l, i) => (
            <div
              key={l.id}
              className="grid grid-cols-2 gap-2 py-3 lg:grid-cols-[1.3fr_1.6fr_0.7fr_0.6fr_0.8fr_0.6fr_0.8fr_auto] lg:items-center"
            >
              <div className="col-span-2 flex items-center justify-between lg:hidden">
                <span className="text-xs font-bold text-muted-foreground">
                  {t("Line {index}", { index: i + 1 })}
                </span>
              </div>
              <LineCell label="Service" className="col-span-2 lg:col-span-1">
                <NativeSelect
                  value={l.serviceId ?? ""}
                  onChange={(e) => chooseService(l.id, e.target.value)}
                >
                  <option value="">{t("— Custom —")}</option>
                  {s.services.map((sv) => (
                    <option key={sv.id} value={sv.id}>
                      {sv.name}
                    </option>
                  ))}
                </NativeSelect>
              </LineCell>
              <LineCell label="Description" className="col-span-2 lg:col-span-1">
                <Input
                  className="h-10"
                  value={l.description}
                  onChange={(e) => setLine(l.id, { description: e.target.value })}
                />
              </LineCell>
              <LineCell label="Unit">
                <Input
                  className="h-10"
                  value={l.unit}
                  onChange={(e) => setLine(l.id, { unit: e.target.value })}
                />
              </LineCell>
              <LineCell label="Quantity">
                <Input
                  className="h-10"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  value={l.quantity}
                  onChange={(e) => setLine(l.id, { quantity: Number(e.target.value) })}
                />
              </LineCell>
              <LineCell label="Unit Price">
                <Input
                  className="h-10"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={l.unitPrice}
                  onChange={(e) => setLine(l.id, { unitPrice: Number(e.target.value) })}
                />
              </LineCell>
              <LineCell label="Tax %">
                <Input
                  className="h-10"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max="100"
                  step="any"
                  value={l.taxPct}
                  onChange={(e) => setLine(l.id, { taxPct: Number(e.target.value) })}
                />
              </LineCell>
              <LineCell label="Amount" className="lg:text-end">
                <div className="flex h-10 items-center font-bold lg:justify-end">
                  {money(lineAmount(l))}
                </div>
              </LineCell>
              <div className="flex items-end justify-end">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="text-destructive"
                  aria-label={t("Remove line {index}", { index: i + 1 })}
                  disabled={lines.length === 1}
                  onClick={() => {
                    setDirty(true);
                    setLines((ls) => ls.filter((x) => x.id !== l.id));
                  }}
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
          ))}
        </div>
        <Button
          type="button"
          variant="outline"
          className="mt-2"
          onClick={() => setLines((ls) => [...ls, blankLine()])}
        >
          <Plus /> {t("Add Line")}
        </Button>

        <div className="mt-5 ms-auto max-w-xs space-y-2 text-sm">
          <Row label="Sub Total" value={money(totals.subTotal)} />
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">{t("Discount")}</span>
            <Input
              className="h-9 w-28 text-end"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={discount}
              onChange={(e) => {
                setDirty(true);
                setDiscount(e.target.value);
              }}
            />
          </div>
          <Row label="Tax" value={money(totals.tax)} />
          <div className="flex justify-between border-t pt-2 text-base font-extrabold">
            <span>{t("Total")}</span>
            <span>{money(totals.total)}</span>
          </div>
        </div>
      </Card>

      {errors.length > 0 && (
        <div
          className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
          role="alert"
        >
          <ul className="list-disc ps-5">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="sticky bottom-0 -mx-3 flex justify-end gap-2 border-t bg-background/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <Button variant="outline" className="h-10" onClick={discard}>
          {t("Discard")}
        </Button>
        <Button className="h-10 px-8" onClick={save}>
          {t("Save")}
        </Button>
      </div>
    </PageShell>
  );
}

function LineCell({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const t = useT();
  return (
    <label className={className}>
      <span className="mb-1 block text-xs font-semibold text-muted-foreground lg:hidden">
        {t(label)}
      </span>
      {children}
    </label>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const t = useT();
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{t(label)}</span>
      <span className="font-semibold">{value}</span>
    </div>
  );
}
