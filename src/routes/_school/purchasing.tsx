import { createFileRoute } from "@tanstack/react-router";
import { PackagePlus, Plus, Printer, Search, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  PageShell,
  SampleNotice,
  TableWrap,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate, money, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { issueNumber, round2 } from "@/lib/school";
import { update, useAppState } from "@/lib/store";
import { PURCHASE_ORDER_STATUSES } from "@/lib/types";

export const Route = createFileRoute("/_school/purchasing")({
  head: () => pageHead("Purchasing", "Suppliers, purchase orders and stock in store."),
  component: PurchasingPage,
});

function PurchasingPage() {
  const s = useAppState();
  const [f, setF] = useState({ name: "", phone: "", items: "" });
  const [q, setQ] = useState("");
  const suppliers = s.suppliers.filter((sp) => {
    const term = q.trim().toLowerCase();
    if (!term) return true;
    return (
      sp.name.toLowerCase().includes(term) ||
      (sp.phone ?? "").toLowerCase().includes(term) ||
      (sp.items ?? "").toLowerCase().includes(term)
    );
  });

  function add(e: FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) {
      toast.error("Enter a supplier name.");
      return;
    }
    update((x) => ({
      ...x,
      suppliers: [
        ...x.suppliers,
        { id: uid(), name: f.name.trim(), phone: f.phone.trim(), items: f.items.trim() },
      ],
    }));
    setF({ name: "", phone: "", items: "" });
    toast.success("Supplier added");
  }

  return (
    <PageShell
      module="purchasing"
      description="Suppliers the school buys from, orders placed with them, and stock in store."
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> Print
        </Button>
      }
    >
      <SampleNotice />
      <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
        <Card>
          <CardTitle>New supplier</CardTitle>
          <form onSubmit={add} className="grid gap-3">
            <Field label="Name" required>
              <Input
                className="h-10"
                value={f.name}
                onChange={(e) => setF({ ...f, name: e.target.value })}
              />
            </Field>
            <Field label="Phone">
              <Input
                className="h-10"
                type="tel"
                value={f.phone}
                onChange={(e) => setF({ ...f, phone: e.target.value })}
              />
            </Field>
            <Field label="What they supply">
              <Input
                className="h-10"
                placeholder="e.g. Books, stationery"
                value={f.items}
                onChange={(e) => setF({ ...f, items: e.target.value })}
              />
            </Field>
            <Button type="submit" className="h-10">
              <Plus /> Add supplier
            </Button>
          </form>
        </Card>
        <Card>
          <CardTitle>Suppliers ({s.suppliers.length})</CardTitle>
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-10 pl-9"
              placeholder="Search supplier name or phone"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          {suppliers.length === 0 ? (
            <EmptyState>
              {s.suppliers.length === 0 ? "No suppliers yet." : "No suppliers match your search."}
            </EmptyState>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th className="hidden sm:table-cell">Supplies</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {suppliers.map((sp) => (
                  <tr key={sp.id}>
                    <td className="font-semibold">{sp.name}</td>
                    <td className="whitespace-nowrap">{sp.phone || "—"}</td>
                    <td className="hidden sm:table-cell">{sp.items || "—"}</td>
                    <td>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        aria-label={`Delete ${sp.name}`}
                        onClick={() => {
                          if (!window.confirm(`Delete supplier "${sp.name}"?`)) return;
                          update((x) => ({
                            ...x,
                            suppliers: x.suppliers.filter((v) => v.id !== sp.id),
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
      <PurchaseOrders />
      <GoodsReceived />
      <Stock />
    </PageShell>
  );
}

function PurchaseOrders() {
  const s = useAppState();
  const [f, setF] = useState({ supplierId: "", items: "", amount: "", date: todayISO() });
  const [q, setQ] = useState("");

  function add(e: FormEvent) {
    e.preventDefault();
    const amount = Number(f.amount);
    if (!f.supplierId) {
      toast.error("Choose a supplier.");
      return;
    }
    if (!f.items.trim()) {
      toast.error("Describe the items ordered.");
      return;
    }
    if (!(amount > 0)) {
      toast.error("Enter an amount greater than 0.");
      return;
    }
    if (!f.date) {
      toast.error("Enter the order date.");
      return;
    }
    update((x) => {
      const issued = issueNumber(
        x.counters,
        "PO",
        x.purchaseOrders.map((p) => p.number),
      );
      return {
        ...x,
        counters: issued.counters,
        purchaseOrders: [
          ...x.purchaseOrders,
          {
            id: uid(),
            number: issued.number,
            supplierId: f.supplierId,
            items: f.items.trim(),
            amount: round2(amount),
            status: "Ordered" as const,
            date: f.date,
            receivedDate: null,
            createdAt: new Date().toISOString(),
          },
        ],
      };
    });
    setF({ supplierId: "", items: "", amount: "", date: todayISO() });
    toast.success("Purchase order added");
  }

  const orders = [...s.purchaseOrders]
    .sort((a, b) => b.date.localeCompare(a.date))
    .filter((o) => {
      const term = q.trim().toLowerCase();
      if (!term) return true;
      const supplier = s.suppliers.find((sp) => sp.id === o.supplierId)?.name ?? "";
      return (
        o.number.toLowerCase().includes(term) ||
        supplier.toLowerCase().includes(term) ||
        o.items.toLowerCase().includes(term) ||
        o.status.toLowerCase().includes(term)
      );
    });

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
      <Card>
        <CardTitle>New purchase order</CardTitle>
        {s.suppliers.length === 0 ? (
          <EmptyState>Add a supplier first.</EmptyState>
        ) : (
          <form onSubmit={add} className="grid gap-3">
            <Field label="Supplier" required>
              <NativeSelect
                value={f.supplierId}
                onChange={(e) => setF({ ...f, supplierId: e.target.value })}
              >
                <option value="">Choose…</option>
                {s.suppliers.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Items ordered" required>
              <Input
                className="h-10"
                placeholder="e.g. Exercise books (50), pens (100)"
                value={f.items}
                onChange={(e) => setF({ ...f, items: e.target.value })}
              />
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
            <Field label="Order date" required>
              <Input
                className="h-10"
                type="date"
                value={f.date}
                onChange={(e) => setF({ ...f, date: e.target.value })}
              />
            </Field>
            <Button type="submit" className="h-10">
              <PackagePlus /> Add purchase order
            </Button>
          </form>
        )}
      </Card>
      <Card>
        <CardTitle>Purchase orders ({orders.length})</CardTitle>
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-10 pl-9"
            placeholder="Search order, supplier or items"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {orders.length === 0 ? (
          <EmptyState>
            {s.purchaseOrders.length === 0
              ? "No purchase orders yet."
              : "No orders match your search."}
          </EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>Order</th>
                <th>Supplier</th>
                <th className="hidden sm:table-cell">Items</th>
                <th className="text-right">Amount</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td>
                    <div className="font-semibold">{o.number}</div>
                    <div className="text-xs text-muted-foreground">{formatDate(o.date)}</div>
                  </td>
                  <td>{s.suppliers.find((sp) => sp.id === o.supplierId)?.name ?? "—"}</td>
                  <td className="hidden sm:table-cell">{o.items}</td>
                  <td className="whitespace-nowrap text-right font-bold">{money(o.amount)}</td>
                  <td className="whitespace-nowrap">
                    <NativeSelect
                      aria-label={`Status of ${o.number}`}
                      value={o.status}
                      onChange={(e) => {
                        const status = e.target.value as (typeof PURCHASE_ORDER_STATUSES)[number];
                        update((x) => ({
                          ...x,
                          purchaseOrders: x.purchaseOrders.map((v) =>
                            v.id === o.id
                              ? {
                                  ...v,
                                  status,
                                  receivedDate: status === "Received" ? todayISO() : v.receivedDate,
                                }
                              : v,
                          ),
                        }));
                      }}
                    >
                      {PURCHASE_ORDER_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </NativeSelect>
                  </td>
                  <td>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={`Delete ${o.number}`}
                      onClick={() => {
                        if (!window.confirm(`Delete purchase order ${o.number}?`)) return;
                        update((x) => ({
                          ...x,
                          purchaseOrders: x.purchaseOrders.filter((v) => v.id !== o.id),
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
          An order is a promise to buy, not a payment — order amounts do not appear in Accounting
          until the money is actually paid.
        </p>
      </Card>
    </div>
  );
}

function Stock() {
  const s = useAppState();
  const [f, setF] = useState({ name: "", unit: "piece", quantity: "", reorderLevel: "" });
  const [q, setQ] = useState("");
  const items = s.stockItems.filter((i) => {
    const term = q.trim().toLowerCase();
    if (!term) return true;
    return i.name.toLowerCase().includes(term) || i.unit.toLowerCase().includes(term);
  });

  function add(e: FormEvent) {
    e.preventDefault();
    const quantity = Number(f.quantity);
    const reorderLevel = Number(f.reorderLevel || 0);
    if (!f.name.trim()) {
      toast.error("Enter an item name.");
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 0) {
      toast.error("Quantity must be a whole number, 0 or more.");
      return;
    }
    if (!Number.isInteger(reorderLevel) || reorderLevel < 0) {
      toast.error("Reorder level must be a whole number, 0 or more.");
      return;
    }
    update((x) => ({
      ...x,
      stockItems: [
        ...x.stockItems,
        {
          id: uid(),
          name: f.name.trim(),
          unit: f.unit.trim() || "piece",
          quantity,
          reorderLevel,
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setF({ name: "", unit: "piece", quantity: "", reorderLevel: "" });
    toast.success("Stock item added");
  }

  function adjust(id: string, delta: number) {
    update((x) => ({
      ...x,
      stockItems: x.stockItems.map((v) =>
        v.id === id ? { ...v, quantity: Math.max(0, v.quantity + delta) } : v,
      ),
    }));
  }

  const low = s.stockItems.filter((i) => i.quantity <= i.reorderLevel).length;

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
      <Card>
        <CardTitle>Add stock item</CardTitle>
        <form onSubmit={add} className="grid grid-cols-2 gap-3">
          <Field label="Item name" required className="col-span-2">
            <Input
              className="h-10"
              placeholder="e.g. Exercise book"
              value={f.name}
              onChange={(e) => setF({ ...f, name: e.target.value })}
            />
          </Field>
          <Field label="Unit">
            <Input
              className="h-10"
              value={f.unit}
              onChange={(e) => setF({ ...f, unit: e.target.value })}
            />
          </Field>
          <Field label="Quantity on hand" required>
            <Input
              className="h-10"
              type="number"
              inputMode="numeric"
              min="0"
              value={f.quantity}
              onChange={(e) => setF({ ...f, quantity: e.target.value })}
            />
          </Field>
          <Field label="Reorder level" className="col-span-2">
            <Input
              className="h-10"
              type="number"
              inputMode="numeric"
              min="0"
              placeholder="Warn when stock falls to this number"
              value={f.reorderLevel}
              onChange={(e) => setF({ ...f, reorderLevel: e.target.value })}
            />
          </Field>
          <Button type="submit" className="col-span-2 h-10">
            <Plus /> Add stock item
          </Button>
        </form>
      </Card>
      <Card>
        <CardTitle>
          Stock / inventory ({s.stockItems.length}){low > 0 ? ` · ${low} low` : ""}
        </CardTitle>
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-10 pl-9"
            placeholder="Search stock item"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {items.length === 0 ? (
          <EmptyState>
            {s.stockItems.length === 0 ? "No stock items yet." : "No items match your search."}
          </EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>Item</th>
                <th className="text-right">On hand</th>
                <th className="hidden sm:table-cell">Reorder at</th>
                <th>Adjust</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>
                    <span className="font-semibold">{i.name}</span>
                    <span className="text-muted-foreground"> · {i.unit}</span>
                    {i.quantity <= i.reorderLevel && (
                      <div className="text-xs font-bold text-destructive">Low stock — reorder</div>
                    )}
                  </td>
                  <td className="text-right font-bold">{i.quantity}</td>
                  <td className="hidden sm:table-cell">{i.reorderLevel}</td>
                  <td>
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Use one ${i.name}`}
                        onClick={() => adjust(i.id, -1)}
                      >
                        −1
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Add one ${i.name}`}
                        onClick={() => adjust(i.id, 1)}
                      >
                        +1
                      </Button>
                    </div>
                  </td>
                  <td>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={`Delete ${i.name}`}
                      onClick={() => {
                        if (!window.confirm(`Delete stock item "${i.name}"?`)) return;
                        update((x) => ({
                          ...x,
                          stockItems: x.stockItems.filter((v) => v.id !== i.id),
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

/* ----------------- Goods Received Notes — GRN (Phase 3) ----------------- */

function GoodsReceived() {
  const s = useAppState();
  const [f, setF] = useState({ orderId: "", date: todayISO(), receivedBy: "", notes: "" });

  // Only orders still waiting for their goods can be received.
  const pending = s.purchaseOrders.filter((p) => p.status === "Ordered");
  const order = pending.find((p) => p.id === f.orderId) ?? pending[0];

  function receive(e: FormEvent) {
    e.preventDefault();
    if (!order) {
      toast.error("No order is waiting for goods.");
      return;
    }
    if (!f.date) {
      toast.error("Enter the received date.");
      return;
    }
    const created = new Date().toISOString();
    update((x) => {
      const issued = issueNumber(
        x.counters,
        "GRN",
        x.goodsReceivedNotes.map((g) => g.number),
      );
      return {
        ...x,
        counters: issued.counters,
        goodsReceivedNotes: [
          ...x.goodsReceivedNotes,
          {
            id: uid(),
            number: issued.number,
            purchaseOrderId: order.id,
            date: f.date,
            receivedBy: f.receivedBy.trim(),
            notes: f.notes.trim(),
            createdAt: created,
          },
        ],
        purchaseOrders: x.purchaseOrders.map((p) =>
          p.id === order.id ? { ...p, status: "Received" as const, receivedDate: f.date } : p,
        ),
      };
    });
    setF({ orderId: "", date: todayISO(), receivedBy: "", notes: "" });
    toast.success(`Goods received for ${order.number}`);
  }

  function remove(grnId: string, orderId: string) {
    if (!window.confirm("Delete this goods received note? The order goes back to Ordered.")) return;
    update((x) => {
      const others = x.goodsReceivedNotes.filter((g) => g.id !== grnId);
      const stillReceived = others.some((g) => g.purchaseOrderId === orderId);
      return {
        ...x,
        goodsReceivedNotes: others,
        purchaseOrders: stillReceived
          ? x.purchaseOrders
          : x.purchaseOrders.map((p) =>
              p.id === orderId ? { ...p, status: "Ordered" as const, receivedDate: null } : p,
            ),
      };
    });
    toast.success("Goods received note deleted");
  }

  const list = [...s.goodsReceivedNotes].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
      <Card>
        <CardTitle>Receive goods (GRN)</CardTitle>
        {pending.length === 0 ? (
          <EmptyState>No orders waiting for goods.</EmptyState>
        ) : (
          <form onSubmit={receive} className="grid gap-3">
            <Field label="Purchase order" required>
              <NativeSelect
                value={order?.id ?? ""}
                onChange={(e) => setF({ ...f, orderId: e.target.value })}
              >
                {pending.map((p) => {
                  const sup = s.suppliers.find((v) => v.id === p.supplierId);
                  return (
                    <option key={p.id} value={p.id}>
                      {p.number} — {sup?.name ?? "Unknown supplier"} ({money(p.amount)})
                    </option>
                  );
                })}
              </NativeSelect>
            </Field>
            <Field label="Received date" required>
              <Input
                className="h-10"
                type="date"
                value={f.date}
                onChange={(e) => setF({ ...f, date: e.target.value })}
              />
            </Field>
            <Field label="Received by">
              <Input
                className="h-10"
                value={f.receivedBy}
                onChange={(e) => setF({ ...f, receivedBy: e.target.value })}
                placeholder="e.g. Aisha Nur Hassan"
              />
            </Field>
            <Field label="Notes">
              <Input
                className="h-10"
                value={f.notes}
                onChange={(e) => setF({ ...f, notes: e.target.value })}
                placeholder="e.g. All items received in good condition"
              />
            </Field>
            <Button type="submit" className="h-10">
              <Plus /> Mark as received
            </Button>
          </form>
        )}
      </Card>
      <Card>
        <CardTitle>Goods received notes ({list.length})</CardTitle>
        {list.length === 0 ? (
          <EmptyState>No goods received yet.</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>GRN</th>
                <th>Order</th>
                <th className="hidden sm:table-cell">Received</th>
                <th className="hidden sm:table-cell">By</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((g) => {
                const po = s.purchaseOrders.find((p) => p.id === g.purchaseOrderId);
                return (
                  <tr key={g.id}>
                    <td className="font-semibold">{g.number}</td>
                    <td>
                      {po?.number ?? "—"}
                      <span className="block text-xs text-muted-foreground">{po?.items ?? ""}</span>
                    </td>
                    <td className="hidden whitespace-nowrap sm:table-cell">{formatDate(g.date)}</td>
                    <td className="hidden sm:table-cell">{g.receivedBy || "—"}</td>
                    <td>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        aria-label={`Delete ${g.number}`}
                        onClick={() => remove(g.id, g.purchaseOrderId)}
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
  );
}
