import { createFileRoute } from "@tanstack/react-router";
import { Pencil, Plus, Printer, Search, Trash2, Users } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  PageShell,
  SampleNotice,
  TableWrap,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { busFullness, busStudents, stopsList } from "@/lib/buses";
import { money, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { compareStudentsByAdmissionNo } from "@/lib/school";
import { update, useAppState } from "@/lib/store";
import type { Bus } from "@/lib/types";

export const Route = createFileRoute("/_school/buses")({
  head: () =>
    pageHead(
      "Buses",
      "School buses: driver, capacity, route and stops, and which students ride each bus.",
    ),
  component: BusesPage,
});

function BusesPage() {
  const t = useT();
  const s = useAppState();
  const [editing, setEditing] = useState<Bus | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [assignBus, setAssignBus] = useState<Bus | null>(null);
  const [q, setQ] = useState("");
  const buses = s.buses.filter((bus) => {
    const term = q.trim().toLowerCase();
    if (!term) return true;
    return (
      bus.name.toLowerCase().includes(term) ||
      bus.number.toLowerCase().includes(term) ||
      bus.driverName.toLowerCase().includes(term) ||
      (bus.driverPhone ?? "").toLowerCase().includes(term) ||
      bus.route.toLowerCase().includes(term)
    );
  });

  function remove(bus: Bus) {
    if (busStudents(s, bus.id).length > 0) {
      toast.error(t("This bus still has students assigned. Move them to another bus first."));
      return;
    }
    if (!window.confirm(t("Delete this bus?"))) return;
    update((x) => ({ ...x, buses: x.buses.filter((b) => b.id !== bus.id) }));
    toast.success(t("Bus deleted"));
  }

  return (
    <PageShell
      module="buses"
      description="School buses: driver, capacity, route and stops, and which students ride each bus."
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <SampleNotice />
      <Card>
        <CardTitle
          right={
            <Button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
            >
              <Plus /> {t("Add bus")}
            </Button>
          }
        >
          {t("Buses")} ({s.buses.length})
        </CardTitle>
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-10 pl-9"
            placeholder="Search bus, driver or route"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {buses.length === 0 ? (
          <EmptyState>
            {s.buses.length === 0
              ? t("No buses yet. Add the first bus.")
              : t("No buses match your search.")}
          </EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Bus")}</th>
                <th>{t("Driver")}</th>
                <th>{t("Route")}</th>
                <th>{t("Monthly fee")}</th>
                <th>{t("Fullness")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {buses.map((bus) => {
                const full = busFullness(s, bus);
                const stops = stopsList(bus.stops);
                return (
                  <tr key={bus.id}>
                    <td>
                      <div className="font-semibold">{bus.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {bus.number} · {stops.length} {t("stops")}
                      </div>
                    </td>
                    <td>
                      <div>{bus.driverName}</div>
                      <div className="text-xs text-muted-foreground">{bus.driverPhone}</div>
                    </td>
                    <td>
                      <div>{bus.route}</div>
                      <div className="text-xs text-muted-foreground">{stops.join(" → ")}</div>
                    </td>
                    <td className="whitespace-nowrap">{money(bus.monthlyFee)}</td>
                    <td>
                      <div className="text-sm font-semibold">
                        {full.assigned} / {full.capacity} ({full.pct}%)
                      </div>
                      <div className="mt-1 h-2 w-24 overflow-hidden rounded-full bg-muted">
                        <div
                          className={
                            full.over
                              ? "h-full rounded-full bg-destructive"
                              : "h-full rounded-full bg-success"
                          }
                          style={{ width: `${Math.min(100, full.pct)}%` }}
                        />
                      </div>
                      {full.over && (
                        <div className="text-xs font-semibold text-destructive">
                          {t("Over capacity")}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="flex gap-1">
                        <Button size="sm" variant="outline" onClick={() => setAssignBus(bus)}>
                          <Users /> {t("Students")}
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label="Edit"
                          onClick={() => {
                            setEditing(bus);
                            setFormOpen(true);
                          }}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="text-destructive"
                          aria-label="Delete"
                          onClick={() => remove(bus)}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Card>
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? t("Edit bus") : t("Add bus")}</DialogTitle>
          </DialogHeader>
          <BusForm bus={editing} onDone={() => setFormOpen(false)} />
        </DialogContent>
      </Dialog>
      {assignBus && <AssignStudentsDialog bus={assignBus} onClose={() => setAssignBus(null)} />}
    </PageShell>
  );
}

function BusForm({ bus, onDone }: { bus: Bus | null; onDone: () => void }) {
  const t = useT();
  const [f, setF] = useState({
    name: bus?.name ?? "",
    number: bus?.number ?? "",
    driverName: bus?.driverName ?? "",
    driverPhone: bus?.driverPhone ?? "",
    capacity: String(bus?.capacity ?? 30),
    route: bus?.route ?? "",
    stops: bus?.stops ?? "",
    monthlyFee: String(bus?.monthlyFee ?? 10),
  });
  const [error, setError] = useState("");

  function set<K extends keyof typeof f>(k: K, v: string) {
    setF((prev) => ({ ...prev, [k]: v }));
  }

  function save(e: FormEvent) {
    e.preventDefault();
    const capacity = Number(f.capacity);
    const monthlyFee = Number(f.monthlyFee);
    if (!f.name.trim()) return setError(t("Bus name is required."));
    if (!(capacity > 0)) return setError(t("Capacity must be more than 0."));
    if (!(monthlyFee >= 0)) return setError(t("Monthly fee must be 0 or more."));
    const now = new Date().toISOString();
    if (bus) {
      update((x) => ({
        ...x,
        buses: x.buses.map((b) =>
          b.id === bus.id
            ? {
                ...b,
                name: f.name.trim(),
                number: f.number.trim(),
                driverName: f.driverName.trim(),
                driverPhone: f.driverPhone.trim(),
                capacity,
                route: f.route.trim(),
                stops: f.stops,
                monthlyFee,
              }
            : b,
        ),
      }));
      toast.success(t("Bus updated"));
    } else {
      update((x) => ({
        ...x,
        buses: [
          ...x.buses,
          {
            id: uid(),
            name: f.name.trim(),
            number: f.number.trim(),
            driverName: f.driverName.trim(),
            driverPhone: f.driverPhone.trim(),
            capacity,
            route: f.route.trim(),
            stops: f.stops,
            monthlyFee,
            createdAt: now,
          },
        ],
      }));
      toast.success(t("Bus added"));
    }
    onDone();
  }

  return (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      <Field label={t("Bus name")} required>
        <Input
          className="h-10"
          value={f.name}
          onChange={(e) => set("name", e.target.value)}
          placeholder="Bus 1"
        />
      </Field>
      <Field label={t("Bus number")}>
        <Input
          className="h-10"
          value={f.number}
          onChange={(e) => set("number", e.target.value)}
          placeholder="A-123"
        />
      </Field>
      <Field label={t("Driver name")}>
        <Input
          className="h-10"
          value={f.driverName}
          onChange={(e) => set("driverName", e.target.value)}
        />
      </Field>
      <Field label={t("Driver phone")}>
        <Input
          className="h-10"
          value={f.driverPhone}
          onChange={(e) => set("driverPhone", e.target.value)}
          placeholder="+252 61 ..."
        />
      </Field>
      <Field label={t("Capacity")} required>
        <Input
          className="h-10"
          type="number"
          min="1"
          value={f.capacity}
          onChange={(e) => set("capacity", e.target.value)}
        />
      </Field>
      <Field label={t("Monthly fee (USD)")} required>
        <Input
          className="h-10"
          type="number"
          min="0"
          step="0.01"
          value={f.monthlyFee}
          onChange={(e) => set("monthlyFee", e.target.value)}
        />
      </Field>
      <Field label={t("Route")}>
        <Input
          className="h-10"
          value={f.route}
          onChange={(e) => set("route", e.target.value)}
          placeholder="Hodan — Airport Road"
        />
      </Field>
      <Field label={t("Stops (one per line)")}>
        <textarea
          className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={f.stops}
          onChange={(e) => set("stops", e.target.value)}
          placeholder={"Hodan\nKM4\nAirport Road"}
        />
      </Field>
      {error && <p className="text-sm font-semibold text-destructive sm:col-span-2">{error}</p>}
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t("Cancel")}
        </Button>
        <Button type="submit">{bus ? t("Save changes") : t("Add bus")}</Button>
      </div>
    </form>
  );
}

function AssignStudentsDialog({ bus, onClose }: { bus: Bus; onClose: () => void }) {
  const t = useT();
  const s = useAppState();
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(busStudents(s, bus.id).map((st) => st.id)),
  );
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return s.students
      .filter(
        (st) => !needle || st.fullName.toLowerCase().includes(needle) || st.phone.includes(needle),
      )
      .sort(compareStudentsByAdmissionNo);
  }, [s.students, q]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function save() {
    update((x) => ({
      ...x,
      students: x.students.map((st) => {
        if (selected.has(st.id)) return st.busId === bus.id ? st : { ...st, busId: bus.id };
        if (st.busId === bus.id) return { ...st, busId: null };
        return st;
      }),
    }));
    toast.success(t("{count} students on this bus.", { count: selected.size }));
    onClose();
  }

  const over = bus.capacity > 0 && selected.size > bus.capacity;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {bus.name} — {t("Students")} ({selected.size} / {bus.capacity})
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-10 pl-9"
              placeholder={t("Search name or phone")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          {over && (
            <p className="text-sm font-semibold text-destructive">
              {t("Over capacity by {count}.", { count: selected.size - bus.capacity })}
            </p>
          )}
          <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">
            {list.map((st) => (
              <li key={st.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={selected.has(st.id)}
                  onChange={() => toggle(st.id)}
                />
                <span className="font-semibold">{st.fullName}</span>
                <span className="text-muted-foreground">
                  {st.busId && st.busId !== bus.id
                    ? `· ${s.buses.find((b) => b.id === st.busId)?.name ?? ""}`
                    : ""}
                </span>
              </li>
            ))}
          </ul>
          <Button onClick={save} className="h-10">
            {t("Save assignments")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
