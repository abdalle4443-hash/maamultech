import { createFileRoute } from "@tanstack/react-router";
import { Plus, Printer, Search, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { money, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { normalizeOrgType } from "@/lib/madrasa";
import { round2 } from "@/lib/school";
import { update, useAppState, useSession } from "@/lib/store";

export const Route = createFileRoute("/_school/services")({
  head: () => pageHead("Services", "Fee items and their default prices used on invoices."),
  component: ServicesPage,
});

function ServicesPage() {
  const s = useAppState();
  const t = useT();
  const session = useSession();
  // Phase 34: madrasa sets its monthly fee here; no bus/transport defaults.
  const isMadrasa = normalizeOrgType(session?.orgType) === "madrasa";
  const [catName, setCatName] = useState("");
  const [form, setForm] = useState({ name: "", categoryId: "", unit: "month", price: "" });
  const [q, setQ] = useState("");
  const services = s.services.filter((sv) => {
    const term = q.trim().toLowerCase();
    if (!term) return true;
    const cat = s.serviceCategories.find((c) => c.id === sv.categoryId)?.name ?? "";
    return sv.name.toLowerCase().includes(term) || cat.toLowerCase().includes(term);
  });

  function addCategory(e: FormEvent) {
    e.preventDefault();
    const n = catName.trim();
    if (!n) return;
    update((x) => ({ ...x, serviceCategories: [...x.serviceCategories, { id: uid(), name: n }] }));
    setCatName("");
  }

  function removeCategory(id: string, name: string) {
    if (s.services.some((sv) => sv.categoryId === id)) {
      toast.error(t('"{name}" still has services. Delete them first.', { name }));
      return;
    }
    update((x) => ({ ...x, serviceCategories: x.serviceCategories.filter((c) => c.id !== id) }));
  }

  function addService(e: FormEvent) {
    e.preventDefault();
    const price = Number(form.price);
    const categoryId = form.categoryId || s.serviceCategories[0]?.id || "";
    if (!form.name.trim() || !categoryId) {
      toast.error(t("Enter a name and choose a category."));
      return;
    }
    if (!(price >= 0) || form.price === "") {
      toast.error(t("Enter a price of 0 or more."));
      return;
    }
    update((x) => ({
      ...x,
      services: [
        ...x.services,
        {
          id: uid(),
          categoryId,
          name: form.name.trim(),
          unit: form.unit.trim() || "item",
          defaultPrice: round2(price),
        },
      ],
    }));
    setForm({ name: "", categoryId, unit: "month", price: "" });
    toast.success(t("Service added"));
  }

  function setPrice(id: string, value: string) {
    const v = Number(value);
    if (!(v >= 0)) return;
    update((x) => ({
      ...x,
      services: x.services.map((sv) => (sv.id === id ? { ...sv, defaultPrice: round2(v) } : sv)),
    }));
  }

  return (
    <PageShell
      module="services"
      description={
        isMadrasa
          ? t("Fee items (monthly fee, registration…) and their default prices.")
          : t("Fee items (tuition, registration, uniform…) and their default prices.")
      }
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
        <div className="space-y-4">
          <Card>
            <CardTitle>{t("Categories")}</CardTitle>
            <form onSubmit={addCategory} className="mb-3 flex gap-2">
              <Input
                className="h-10"
                placeholder={t(isMadrasa ? "e.g. Lacag Bille" : "e.g. Transport")}
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                aria-label={t("New category")}
              />
              <Button type="submit" className="h-10">
                <Plus /> {t("Add")}
              </Button>
            </form>
            {s.serviceCategories.length === 0 ? (
              <EmptyState>{t("No categories yet.")}</EmptyState>
            ) : (
              <ul className="divide-y rounded-lg border">
                {s.serviceCategories.map((c) => (
                  <li key={c.id} className="flex items-center justify-between px-3 py-2 text-sm">
                    <span className="font-semibold">{c.name}</span>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={t("Delete {name}", { name: c.name })}
                      onClick={() => removeCategory(c.id, c.name)}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardTitle>{t("New service")}</CardTitle>
            {s.serviceCategories.length === 0 ? (
              <EmptyState>{t("Add a category first.")}</EmptyState>
            ) : (
              <form onSubmit={addService} className="grid grid-cols-2 gap-3">
                <Field label={t("Name")} required className="col-span-2">
                  <Input
                    className="h-10"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </Field>
                <Field label={t("Category")} required className="col-span-2">
                  <NativeSelect
                    value={form.categoryId || s.serviceCategories[0]?.id}
                    onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                  >
                    {s.serviceCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field label={t("Unit")}>
                  <Input
                    className="h-10"
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value })}
                  />
                </Field>
                <Field label={t("Price (USD)")} required>
                  <Input
                    className="h-10"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={form.price}
                    onChange={(e) => setForm({ ...form, price: e.target.value })}
                  />
                </Field>
                <Button type="submit" className="col-span-2 h-10">
                  <Plus /> {t("Add service")}
                </Button>
              </form>
            )}
          </Card>
        </div>
        <Card>
          <CardTitle>
            {t("Services")} ({s.services.length})
          </CardTitle>
          <div className="relative mb-3">
            <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-10 ps-9"
              placeholder={t("Search service or category")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          {services.length === 0 ? (
            <EmptyState>
              {s.services.length === 0
                ? t("No services yet.")
                : t("No services match your search.")}
            </EmptyState>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>{t("Service")}</th>
                  <th className="hidden sm:table-cell">{t("Category")}</th>
                  <th>{t("Unit")}</th>
                  <th>{t("Price")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {services.map((sv) => (
                  <tr key={sv.id}>
                    <td className="font-semibold">{sv.name}</td>
                    <td className="hidden sm:table-cell">
                      {s.serviceCategories.find((c) => c.id === sv.categoryId)?.name ?? "—"}
                    </td>
                    <td>{t(sv.unit)}</td>
                    <td>
                      <Input
                        key={`${sv.id}-${sv.defaultPrice}`}
                        className="h-9 w-24"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        defaultValue={sv.defaultPrice}
                        aria-label={t("Price for {name} (now {price})", {
                          name: sv.name,
                          price: money(sv.defaultPrice),
                        })}
                        onBlur={(e) => setPrice(sv.id, e.target.value)}
                      />
                    </td>
                    <td>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        aria-label={t("Delete {name}", { name: sv.name })}
                        onClick={() => {
                          if (
                            !window.confirm(
                              `Delete service "${sv.name}"? Existing invoices keep their lines.`,
                            )
                          )
                            return;
                          update((x) => ({
                            ...x,
                            services: x.services.filter((v) => v.id !== sv.id),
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
          <p className="mt-2 text-xs text-muted-foreground">
            {t("Change a price and tap outside the box to save it. Old invoices are not changed.")}
          </p>
        </Card>
      </div>
    </PageShell>
  );
}
