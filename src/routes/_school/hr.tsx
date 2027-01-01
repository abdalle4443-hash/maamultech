import { createFileRoute } from "@tanstack/react-router";
import { Pencil, Plus, Printer, Search, Trash2 } from "lucide-react";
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
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { formatDate, money, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { isTeacherEmployee, round2 } from "@/lib/school";
import { update, useAppState } from "@/lib/store";
import { applySalaryAdvanceDeduction, salaryAdvanceDeductionForMonth } from "@/lib/madrasa";
import { useT } from "@/lib/i18n";
import {
  CONTRACT_TYPES,
  LEAVE_STATUSES,
  LEAVE_TYPES,
  type ContractType,
  type Employee,
  type EmploymentContract,
  type LeaveType,
} from "@/lib/types";

export const Route = createFileRoute("/_school/hr")({
  head: () => pageHead("HR", "Staff list, monthly salary payments and leave requests."),
  component: HrPage,
});

function HrPage() {
  const t = useT();
  const s = useAppState();
  const [f, setF] = useState({
    fullName: "",
    role: "",
    phone: "",
    salary: "",
    startDate: todayISO(),
  });
  const [editing, setEditing] = useState<Employee | null>(null);
  const [q, setQ] = useState("");

  function removeEmployee(e: Employee) {
    const payrollCount = s.payrollRecords.filter((r) => r.employeeId === e.id).length;
    if (payrollCount > 0) {
      toast.error(
        t(
          "{name} has {count} salary record(s). Delete those first so the payroll history stays correct.",
          {
            name: e.fullName,
            count: payrollCount,
          },
        ),
      );
      return;
    }
    const leaves = s.leaveRequests.filter((r) => r.employeeId === e.id).length;
    if (
      !window.confirm(
        `${t("Remove {name}?", { name: e.fullName })}${leaves ? t(" Their {count} leave request(s) will be removed too.", { count: leaves }) : ""}`,
      )
    )
      return;
    update((x) => ({
      ...x,
      employees: x.employees.filter((v) => v.id !== e.id),
      leaveRequests: x.leaveRequests.filter((r) => r.employeeId !== e.id),
    }));
  }

  function add(e: FormEvent) {
    e.preventDefault();
    const salary = Number(f.salary);
    if (!f.fullName.trim() || !f.role.trim()) {
      toast.error(t("Enter a name and role."));
      return;
    }
    if (!(salary >= 0) || f.salary === "") {
      toast.error(t("Enter a monthly salary of 0 or more."));
      return;
    }
    update((x) => ({
      ...x,
      employees: [
        ...x.employees,
        {
          id: uid(),
          fullName: f.fullName.trim(),
          role: f.role.trim(),
          phone: f.phone.trim(),
          salary: round2(salary),
          startDate: f.startDate,
        },
      ],
    }));
    setF({ fullName: "", role: "", phone: "", salary: "", startDate: todayISO() });
    toast.success(t("Staff member added"));
  }

  const payroll = round2(s.employees.reduce((a, e) => a + e.salary, 0));
  const staff = useMemo(() => {
    const term = q.trim().toLowerCase();
    const digits = term.replace(/\D/g, "");
    if (!term) return s.employees;
    return s.employees.filter(
      (e) =>
        e.fullName.toLowerCase().includes(term) ||
        e.role.toLowerCase().includes(term) ||
        (e.phone ?? "").toLowerCase().includes(term) ||
        (digits.length > 0 && (e.phone ?? "").replace(/\D/g, "").includes(digits)),
    );
  }, [s.employees, q]);

  return (
    <PageShell
      module="hr"
      description={t("Teachers and staff, with their roles and monthly salaries.")}
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
        <Card>
          <CardTitle>{t("New staff member")}</CardTitle>
          <form onSubmit={add} className="grid grid-cols-2 gap-3">
            <Field label={t("Full name")} required className="col-span-2">
              <Input
                className="h-10"
                value={f.fullName}
                onChange={(e) => setF({ ...f, fullName: e.target.value })}
              />
            </Field>
            <Field label={t("Role")} required>
              <Input
                className="h-10"
                placeholder="e.g. Teacher"
                value={f.role}
                onChange={(e) => setF({ ...f, role: e.target.value })}
              />
            </Field>
            <Field label={t("Phone")}>
              <Input
                className="h-10"
                type="tel"
                value={f.phone}
                onChange={(e) => setF({ ...f, phone: e.target.value })}
              />
            </Field>
            <Field label={t("Monthly salary (USD)")} required>
              <Input
                className="h-10"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={f.salary}
                onChange={(e) => setF({ ...f, salary: e.target.value })}
              />
            </Field>
            <Field label={t("Start date")}>
              <Input
                className="h-10"
                type="date"
                value={f.startDate}
                onChange={(e) => setF({ ...f, startDate: e.target.value })}
              />
            </Field>
            <Button type="submit" className="col-span-2 h-10">
              <Plus /> {t("Add staff member")}
            </Button>
          </form>
        </Card>
        <Card>
          <CardTitle>
            {t("Staff")} ({s.employees.length}) ·{" "}
            {t("monthly salaries {amount}", { amount: money(payroll) })}
          </CardTitle>
          <div className="relative mb-3">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-10 pl-9"
              placeholder="Search name, role or phone"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          {staff.length === 0 ? (
            <EmptyState>
              {s.employees.length === 0
                ? t("No staff added yet.")
                : t("No staff match your search.")}
            </EmptyState>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>{t("Name")}</th>
                  <th>{t("Role")}</th>
                  <th className="hidden sm:table-cell">{t("Phone")}</th>
                  <th className="hidden sm:table-cell">{t("Started")}</th>
                  <th className="text-right">{t("Salary")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {staff.map((e) => (
                  <tr key={e.id}>
                    <td className="font-semibold">{e.fullName}</td>
                    <td>{e.role}</td>
                    <td className="hidden sm:table-cell">{e.phone || "—"}</td>
                    <td className="hidden whitespace-nowrap sm:table-cell">
                      {formatDate(e.startDate)}
                    </td>
                    <td className="whitespace-nowrap text-right font-bold">{money(e.salary)}</td>
                    <td>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={t("Edit {name}", { name: e.fullName })}
                        onClick={() => setEditing(e)}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        aria-label={t("Delete {name}", { name: e.fullName })}
                        onClick={() => removeEmployee(e)}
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
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Edit staff member")}</DialogTitle>
          </DialogHeader>
          {editing && <EditEmployeeForm employee={editing} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
      <Teachers onEdit={setEditing} onRemove={removeEmployee} />
      <Contracts />
      <Payroll />
      <LeaveRequests />
      <StaffAttendance />
    </PageShell>
  );
}

function Teachers({
  onEdit,
  onRemove,
}: {
  onEdit: (employee: Employee) => void;
  onRemove: (employee: Employee) => void;
}) {
  const t = useT();
  const s = useAppState();
  const [f, setF] = useState({
    fullName: "",
    phone: "",
    email: "",
    subjects: [] as string[],
    classIds: [] as string[],
    salary: "",
    startDate: todayISO(),
  });
  const teachers = s.employees.filter(isTeacherEmployee);
  const subjectName = (id: string) => s.subjects.find((x) => x.id === id)?.name ?? "—";
  const className = (id: string) => s.classes.find((x) => x.id === id)?.name ?? "—";

  function add(e: FormEvent) {
    e.preventDefault();
    const salary = Number(f.salary);
    if (!f.fullName.trim()) {
      toast.error(t("Enter the teacher's full name."));
      return;
    }
    if (!(salary >= 0) || f.salary === "") {
      toast.error(t("Enter a monthly salary of 0 or more."));
      return;
    }
    update((x) => ({
      ...x,
      employees: [
        ...x.employees,
        {
          id: uid(),
          fullName: f.fullName.trim(),
          role: "Teacher",
          phone: f.phone.trim(),
          email: f.email.trim(),
          salary: round2(salary),
          startDate: f.startDate,
          subjects: f.subjects,
          classIds: f.classIds,
        },
      ],
    }));
    setF({
      fullName: "",
      phone: "",
      email: "",
      subjects: [],
      classIds: [],
      salary: "",
      startDate: todayISO(),
    });
    toast.success(t("Teacher registered"));
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
      <Card>
        <CardTitle>{t("Register teacher")}</CardTitle>
        <form onSubmit={add} className="grid grid-cols-2 gap-3">
          <Field label={t("Full name")} required className="col-span-2">
            <Input
              className="h-10"
              value={f.fullName}
              onChange={(e) => setF({ ...f, fullName: e.target.value })}
            />
          </Field>
          <Field label={t("Phone")}>
            <Input
              className="h-10"
              type="tel"
              value={f.phone}
              onChange={(e) => setF({ ...f, phone: e.target.value })}
            />
          </Field>
          <Field label={t("Email")}>
            <Input
              className="h-10"
              type="email"
              value={f.email}
              onChange={(e) => setF({ ...f, email: e.target.value })}
            />
          </Field>
          <Field label={t("Subjects taught")} className="col-span-2">
            <select
              multiple
              className="min-h-24 w-full rounded-md border bg-background p-2 text-sm"
              value={f.subjects}
              onChange={(e) =>
                setF({ ...f, subjects: Array.from(e.target.selectedOptions, (o) => o.value) })
              }
            >
              {s.subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
            <span className="text-xs font-normal text-muted-foreground">
              {t("Hold Ctrl (Windows) or Command (Mac) to select more than one subject.")}
            </span>
          </Field>
          <Field label={t("Classes assigned")} className="col-span-2">
            <select
              multiple
              className="min-h-24 w-full rounded-md border bg-background p-2 text-sm"
              value={f.classIds}
              onChange={(e) =>
                setF({ ...f, classIds: Array.from(e.target.selectedOptions, (o) => o.value) })
              }
            >
              {s.classes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <span className="text-xs font-normal text-muted-foreground">
              {t("The teacher appears in the timetable picker and staff attendance.")}
            </span>
          </Field>
          <Field label={t("Monthly salary (USD)")} required>
            <Input
              className="h-10"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={f.salary}
              onChange={(e) => setF({ ...f, salary: e.target.value })}
            />
          </Field>
          <Field label={t("Start date")}>
            <Input
              className="h-10"
              type="date"
              value={f.startDate}
              onChange={(e) => setF({ ...f, startDate: e.target.value })}
            />
          </Field>
          <Button type="submit" className="col-span-2 h-10">
            <Plus /> {t("Register teacher")}
          </Button>
        </form>
      </Card>
      <Card>
        <CardTitle>
          {t("Teachers")} ({teachers.length})
        </CardTitle>
        {teachers.length === 0 ? (
          <EmptyState>{t("No teachers registered yet.")}</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Name")}</th>
                <th className="hidden sm:table-cell">{t("Subjects")}</th>
                <th className="hidden sm:table-cell">{t("Classes")}</th>
                <th className="text-right">{t("Salary")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {teachers.map((teacher) => (
                <tr key={teacher.id}>
                  <td className="font-semibold">
                    {teacher.fullName}
                    <div className="text-xs font-normal text-muted-foreground">
                      {[teacher.phone, teacher.email].filter(Boolean).join(" · ") || "—"}
                    </div>
                  </td>
                  <td className="hidden sm:table-cell">
                    {(teacher.subjects ?? []).map(subjectName).join(", ") || "—"}
                  </td>
                  <td className="hidden sm:table-cell">
                    {(teacher.classIds ?? []).map(className).join(", ") || "—"}
                  </td>
                  <td className="whitespace-nowrap text-right font-bold">
                    {money(teacher.salary)}
                  </td>
                  <td>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t("Edit {name}", { name: teacher.fullName })}
                      onClick={() => onEdit(teacher)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={t("Delete {name}", { name: teacher.fullName })}
                      onClick={() => onRemove(teacher)}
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

function Payroll() {
  const t = useT();
  const s = useAppState();
  const [f, setF] = useState({
    employeeId: "",
    month: todayISO().slice(0, 7),
    amount: "",
    paidOn: todayISO(),
    note: "",
  });
  const emp = s.employees.find((e) => e.id === f.employeeId);

  function add(e: FormEvent) {
    e.preventDefault();
    const amount = Number(f.amount);
    if (!emp) {
      toast.error(t("Choose a staff member."));
      return;
    }
    if (!f.month) {
      toast.error(t("Choose the salary month."));
      return;
    }
    if (!(amount > 0)) {
      toast.error(t("Enter an amount greater than 0."));
      return;
    }
    if (!f.paidOn) {
      toast.error(t("Enter the payment date."));
      return;
    }
    if (s.payrollRecords.some((r) => r.employeeId === emp.id && r.month === f.month)) {
      toast.error(
        t("{name} already has a salary payment recorded for {month}.", {
          name: emp.fullName,
          month: f.month,
        }),
      );
      return;
    }
    const deduction = salaryAdvanceDeductionForMonth(s.extraPayments, emp.id, f.month);
    update((x) => ({
      ...x,
      payrollRecords: [
        ...x.payrollRecords,
        {
          id: uid(),
          employeeId: emp.id,
          month: f.month,
          amount: round2(Math.max(0, amount - deduction.total)),
          paidOn: f.paidOn,
          note:
            f.note.trim() ||
            (deduction.total > 0 ? `Advance deduction ${money(deduction.total)}` : ""),
        },
      ],
      extraPayments: applySalaryAdvanceDeduction(x.extraPayments, deduction.advanceIds, f.month),
    }));
    setF({
      employeeId: "",
      month: todayISO().slice(0, 7),
      amount: "",
      paidOn: todayISO(),
      note: "",
    });
    toast.success(t("Salary payment recorded"));
  }

  const records = [...s.payrollRecords].sort(
    (a, b) => b.month.localeCompare(a.month) || b.paidOn.localeCompare(a.paidOn),
  );
  const total = round2(records.reduce((a, r) => a + r.amount, 0));

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
      <Card>
        <CardTitle>{t("Record salary payment")}</CardTitle>
        {s.employees.length === 0 ? (
          <EmptyState>{t("Add a staff member first.")}</EmptyState>
        ) : (
          <form onSubmit={add} className="grid grid-cols-2 gap-3">
            <Field label={t("Staff member")} required className="col-span-2">
              <NativeSelect
                value={f.employeeId}
                onChange={(e) => {
                  const id = e.target.value;
                  const chosen = s.employees.find((v) => v.id === id);
                  setF({ ...f, employeeId: id, amount: chosen ? String(chosen.salary) : "" });
                }}
              >
                <option value="">{t("Choose…")}</option>
                {s.employees.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.fullName} — {v.role} ({money(v.salary)}/month)
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={t("Salary month")} required>
              <Input
                className="h-10"
                type="month"
                value={f.month}
                onChange={(e) => setF({ ...f, month: e.target.value })}
              />
            </Field>
            <Field label={t("Amount (USD)")} required>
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
            <Field label={t("Paid on")} required className="col-span-2">
              <Input
                className="h-10"
                type="date"
                value={f.paidOn}
                onChange={(e) => setF({ ...f, paidOn: e.target.value })}
              />
            </Field>
            <Field label={t("Note")} className="col-span-2">
              <Input
                className="h-10"
                placeholder="e.g. Paid in cash"
                value={f.note}
                onChange={(e) => setF({ ...f, note: e.target.value })}
              />
            </Field>
            <Button type="submit" className="col-span-2 h-10">
              <Plus /> {t("Record salary payment")}
            </Button>
          </form>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          {t(
            "Records only — this does not move any money. Salary payments also appear in Accounting.",
          )}
        </p>
      </Card>
      <Card>
        <CardTitle>
          {t("Payroll")} ({records.length}) · {t("total paid {amount}", { amount: money(total) })}
        </CardTitle>
        {records.length === 0 ? (
          <EmptyState>{t("No salary payments recorded yet.")}</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Staff")}</th>
                <th>{t("Month")}</th>
                <th className="hidden sm:table-cell">{t("Paid on")}</th>
                <th className="text-right">{t("Amount")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className="font-semibold">
                      {s.employees.find((v) => v.id === r.employeeId)?.fullName ?? "—"}
                    </div>
                    {r.note && <div className="text-xs text-muted-foreground">{r.note}</div>}
                  </td>
                  <td className="whitespace-nowrap">{r.month}</td>
                  <td className="hidden whitespace-nowrap sm:table-cell">{formatDate(r.paidOn)}</td>
                  <td className="whitespace-nowrap text-right font-bold">{money(r.amount)}</td>
                  <td>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={t("Delete salary payment for {month}", { month: r.month })}
                      onClick={() => {
                        if (
                          !window.confirm(
                            t("Delete this salary payment ({month})?", { month: r.month }),
                          )
                        )
                          return;
                        update((x) => ({
                          ...x,
                          payrollRecords: x.payrollRecords.filter((v) => v.id !== r.id),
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

function LeaveRequests() {
  const t = useT();
  const s = useAppState();
  const [f, setF] = useState({
    employeeId: "",
    type: (LEAVE_TYPES[0] ?? "Annual") as LeaveType,
    fromDate: todayISO(),
    toDate: todayISO(),
    note: "",
  });

  function add(e: FormEvent) {
    e.preventDefault();
    if (!f.employeeId) {
      toast.error(t("Choose a staff member."));
      return;
    }
    if (!f.fromDate || !f.toDate) {
      toast.error(t("Choose the leave dates."));
      return;
    }
    if (f.toDate < f.fromDate) {
      toast.error(t("End date cannot be before the start date."));
      return;
    }
    update((x) => ({
      ...x,
      leaveRequests: [
        ...x.leaveRequests,
        {
          id: uid(),
          employeeId: f.employeeId,
          type: f.type,
          fromDate: f.fromDate,
          toDate: f.toDate,
          status: "Pending",
          note: f.note.trim(),
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setF({
      employeeId: "",
      type: (LEAVE_TYPES[0] ?? "Annual") as LeaveType,
      fromDate: todayISO(),
      toDate: todayISO(),
      note: "",
    });
    toast.success(t("Leave request added"));
  }

  const requests = [...s.leaveRequests].sort((a, b) => b.fromDate.localeCompare(a.fromDate));

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
      <Card>
        <CardTitle>{t("New leave request")}</CardTitle>
        {s.employees.length === 0 ? (
          <EmptyState>{t("Add a staff member first.")}</EmptyState>
        ) : (
          <form onSubmit={add} className="grid grid-cols-2 gap-3">
            <Field label={t("Staff member")} required className="col-span-2">
              <NativeSelect
                value={f.employeeId}
                onChange={(e) => setF({ ...f, employeeId: e.target.value })}
              >
                <option value="">{t("Choose…")}</option>
                {s.employees.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.fullName} — {v.role}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={t("Type")} required>
              <NativeSelect
                value={f.type}
                onChange={(e) =>
                  setF({ ...f, type: e.target.value as (typeof LEAVE_TYPES)[number] })
                }
              >
                {LEAVE_TYPES.map((lt) => (
                  <option key={lt} value={lt}>
                    {t(lt)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={t("Note")}>
              <Input
                className="h-10"
                placeholder="e.g. Family visit"
                value={f.note}
                onChange={(e) => setF({ ...f, note: e.target.value })}
              />
            </Field>
            <Field label={t("From")} required>
              <Input
                className="h-10"
                type="date"
                value={f.fromDate}
                onChange={(e) => setF({ ...f, fromDate: e.target.value })}
              />
            </Field>
            <Field label={t("To")} required>
              <Input
                className="h-10"
                type="date"
                value={f.toDate}
                onChange={(e) => setF({ ...f, toDate: e.target.value })}
              />
            </Field>
            <Button type="submit" className="col-span-2 h-10">
              <Plus /> {t("Add leave request")}
            </Button>
          </form>
        )}
      </Card>
      <Card>
        <CardTitle>
          {t("Leave requests")} ({requests.length})
        </CardTitle>
        {requests.length === 0 ? (
          <EmptyState>{t("No leave requests yet.")}</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Staff")}</th>
                <th>{t("Type")}</th>
                <th className="whitespace-nowrap">{t("Dates")}</th>
                <th>{t("Status")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id}>
                  <td>
                    <div className="font-semibold">
                      {s.employees.find((v) => v.id === r.employeeId)?.fullName ?? "—"}
                    </div>
                    {r.note && <div className="text-xs text-muted-foreground">{r.note}</div>}
                  </td>
                  <td>{r.type}</td>
                  <td className="whitespace-nowrap">
                    {formatDate(r.fromDate)} → {formatDate(r.toDate)}
                  </td>
                  <td>
                    <NativeSelect
                      aria-label={`Status of leave request for ${s.employees.find((v) => v.id === r.employeeId)?.fullName ?? "staff"}`}
                      value={r.status}
                      onChange={(e) =>
                        update((x) => ({
                          ...x,
                          leaveRequests: x.leaveRequests.map((v) =>
                            v.id === r.id ? { ...v, status: e.target.value as typeof r.status } : v,
                          ),
                        }))
                      }
                    >
                      {LEAVE_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {t(st)}
                        </option>
                      ))}
                    </NativeSelect>
                  </td>
                  <td>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={t("Delete leave request")}
                      onClick={() => {
                        if (!window.confirm(t("Delete this leave request?"))) return;
                        update((x) => ({
                          ...x,
                          leaveRequests: x.leaveRequests.filter((v) => v.id !== r.id),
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

function EditEmployeeForm({ employee, onDone }: { employee: Employee; onDone: () => void }) {
  const t = useT();
  const s = useAppState();
  const [f, setF] = useState({
    fullName: employee.fullName,
    role: employee.role,
    phone: employee.phone,
    email: employee.email ?? "",
    subjects: employee.subjects ?? [],
    classIds: employee.classIds ?? [],
    salary: String(employee.salary),
    startDate: employee.startDate,
  });

  function save(e: FormEvent) {
    e.preventDefault();
    const salary = Number(f.salary);
    if (!f.fullName.trim() || !f.role.trim()) {
      toast.error(t("Enter a name and role."));
      return;
    }
    if (!(salary >= 0) || f.salary === "") {
      toast.error(t("Enter a monthly salary of 0 or more."));
      return;
    }
    update((x) => ({
      ...x,
      employees: x.employees.map((v) =>
        v.id === employee.id
          ? {
              ...v,
              fullName: f.fullName.trim(),
              role: f.role.trim(),
              phone: f.phone.trim(),
              email: f.email.trim(),
              subjects: f.subjects,
              classIds: f.classIds,
              salary: round2(salary),
              startDate: f.startDate,
            }
          : v,
      ),
    }));
    toast.success(t("Staff member updated"));
    onDone();
  }

  return (
    <form onSubmit={save} className="grid gap-3">
      <Field label={t("Full name")} required>
        <Input
          className="h-10"
          value={f.fullName}
          onChange={(e) => setF({ ...f, fullName: e.target.value })}
        />
      </Field>
      <Field label={t("Role")} required>
        <Input
          className="h-10"
          value={f.role}
          onChange={(e) => setF({ ...f, role: e.target.value })}
        />
      </Field>
      <Field label={t("Phone")}>
        <Input
          className="h-10"
          value={f.phone}
          onChange={(e) => setF({ ...f, phone: e.target.value })}
        />
      </Field>
      <Field label={t("Email")}>
        <Input
          className="h-10"
          type="email"
          value={f.email}
          onChange={(e) => setF({ ...f, email: e.target.value })}
        />
      </Field>
      {isTeacherEmployee({ role: f.role }) && (
        <>
          <Field label={t("Subjects taught")}>
            <select
              multiple
              className="min-h-24 w-full rounded-md border bg-background p-2 text-sm"
              value={f.subjects}
              onChange={(e) =>
                setF({ ...f, subjects: Array.from(e.target.selectedOptions, (o) => o.value) })
              }
            >
              {s.subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("Classes assigned")}>
            <select
              multiple
              className="min-h-24 w-full rounded-md border bg-background p-2 text-sm"
              value={f.classIds}
              onChange={(e) =>
                setF({ ...f, classIds: Array.from(e.target.selectedOptions, (o) => o.value) })
              }
            >
              {s.classes.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      <Field label={t("Monthly salary (USD)")} required>
        <Input
          className="h-10"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.01"
          value={f.salary}
          onChange={(e) => setF({ ...f, salary: e.target.value })}
        />
      </Field>
      <Field label={t("Start date")}>
        <Input
          className="h-10"
          type="date"
          value={f.startDate}
          onChange={(e) => setF({ ...f, startDate: e.target.value })}
        />
      </Field>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t("Cancel")}
        </Button>
        <Button type="submit">{t("Save changes")}</Button>
      </div>
    </form>
  );
}

function StaffAttendance() {
  const t = useT();
  const s = useAppState();
  const [date, setDate] = useState(todayISO());
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [statuses, setStatuses] = useState<Record<string, "Present" | "Absent" | "Late" | "Leave">>(
    {},
  );
  const saved = s.staffAttendance.filter((r) => r.date === date);
  const current = (id: string) =>
    statuses[id] ?? saved.find((r) => r.employeeId === id)?.status ?? "Present";

  /** Past attendance days, newest first (latest 14). */
  const pastDates = useMemo(
    () =>
      Array.from(new Set(s.staffAttendance.map((r) => r.date)))
        .sort()
        .reverse()
        .slice(0, 14),
    [s.staffAttendance],
  );

  /** Per-employee Present/Absent/Late/Leave counts for the selected month. */
  const monthly = useMemo(
    () =>
      s.employees.map((employee) => {
        const rows = s.staffAttendance.filter(
          (r) => r.employeeId === employee.id && r.date.startsWith(month),
        );
        return {
          employee,
          present: rows.filter((r) => r.status === "Present").length,
          absent: rows.filter((r) => r.status === "Absent").length,
          late: rows.filter((r) => r.status === "Late").length,
          leave: rows.filter((r) => r.status === "Leave").length,
        };
      }),
    [s.employees, s.staffAttendance, month],
  );

  function save() {
    if (!s.employees.length) {
      toast.error(t("Add staff members first."));
      return;
    }
    update((x) => {
      const rest = x.staffAttendance.filter(
        (r) => !(r.date === date && x.employees.some((e) => e.id === r.employeeId)),
      );
      const rows = x.employees.map((employee) => ({
        id: uid(),
        employeeId: employee.id,
        date,
        status: current(employee.id),
        note: "",
        savedAt: new Date().toISOString(),
      }));
      return { ...x, staffAttendance: [...rest, ...rows] };
    });
    toast.success(t("Staff attendance saved"));
  }
  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>{t("Staff attendance")}</CardTitle>
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <Field label={t("Date")}>
            <Input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                setStatuses({});
              }}
            />
          </Field>
          <Button onClick={save}>{t("Save attendance")}</Button>
        </div>
        {s.employees.length === 0 ? (
          <EmptyState>{t("Add staff members before taking attendance.")}</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Staff member")}</th>
                <th>{t("Role")}</th>
                <th>{t("Status")}</th>
              </tr>
            </thead>
            <tbody>
              {s.employees.map((employee) => (
                <tr key={employee.id}>
                  <td className="font-semibold">{employee.fullName}</td>
                  <td>{employee.role}</td>
                  <td>
                    <NativeSelect
                      value={current(employee.id)}
                      onChange={(e) =>
                        setStatuses((v) => ({
                          ...v,
                          [employee.id]: e.target.value as "Present" | "Absent" | "Late" | "Leave",
                        }))
                      }
                    >
                      <option value="Present">{t("Present")}</option>
                      <option value="Absent">{t("Absent")}</option>
                      <option value="Late">{t("Late")}</option>
                      <option value="Leave">{t("Leave")}</option>
                    </NativeSelect>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          {t("Daily staff attendance is stored separately from student attendance.")}
        </p>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>{t("Past records")}</CardTitle>
          {pastDates.length === 0 ? (
            <EmptyState>{t("No staff attendance records yet.")}</EmptyState>
          ) : (
            <ul className="divide-y">
              {pastDates.map((d) => {
                const rows = s.staffAttendance.filter((r) => r.date === d);
                const present = rows.filter((r) => r.status === "Present").length;
                const absent = rows.filter((r) => r.status === "Absent").length;
                const late = rows.filter((r) => r.status === "Late").length;
                const absentNames = rows
                  .filter((r) => r.status !== "Present")
                  .map(
                    (r) =>
                      `${s.employees.find((e) => e.id === r.employeeId)?.fullName ?? "—"} (${t(r.status)})`,
                  );
                return (
                  <li key={d} className="py-2 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-semibold">{formatDate(d)}</span>
                      <span className="text-muted-foreground">
                        {present} {t("Present")} · {absent} {t("Absent")} · {late} {t("Late")}
                      </span>
                    </div>
                    {absentNames.length > 0 && (
                      <div className="text-xs text-muted-foreground">{absentNames.join(", ")}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        <Card>
          <CardTitle>{t("Monthly summary")}</CardTitle>
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <Field label={t("Month")}>
              <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
            </Field>
          </div>
          {s.employees.length === 0 ? (
            <EmptyState>{t("Add staff members before taking attendance.")}</EmptyState>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>{t("Staff member")}</th>
                  <th className="text-center">{t("Present")}</th>
                  <th className="text-center">{t("Absent")}</th>
                  <th className="text-center">{t("Late")}</th>
                  <th className="text-center">{t("Leave")}</th>
                </tr>
              </thead>
              <tbody>
                {monthly.map(({ employee, present, absent, late, leave }) => (
                  <tr key={employee.id}>
                    <td className="font-semibold">
                      {employee.fullName}
                      <div className="text-xs font-normal text-muted-foreground">
                        {employee.role}
                      </div>
                    </td>
                    <td className="text-center font-bold">{present}</td>
                    <td className="text-center font-bold">{absent}</td>
                    <td className="text-center font-bold">{late}</td>
                    <td className="text-center font-bold">{leave}</td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ------------------------- Employment contracts (Phase 3) ------------------------- */

function Contracts() {
  const t = useT();
  const s = useAppState();
  const [f, setF] = useState({
    employeeId: "",
    type: "Permanent" as ContractType,
    startDate: todayISO(),
    endDate: "",
    salary: "",
    notes: "",
  });
  const [editing, setEditing] = useState<EmploymentContract | null>(null);

  function save(e: FormEvent) {
    e.preventDefault();
    const emp = s.employees.find((x) => x.id === f.employeeId);
    const salary = Number(f.salary);
    if (!emp) {
      toast.error(t("Choose a staff member."));
      return;
    }
    if (!f.startDate) {
      toast.error(t("Enter the contract start date."));
      return;
    }
    if (f.endDate && f.endDate < f.startDate) {
      toast.error(t("End date cannot be before the start date."));
      return;
    }
    if (!(salary > 0)) {
      toast.error(t("Enter a salary greater than 0."));
      return;
    }
    if (
      !editing &&
      s.contracts.some(
        (c) => c.employeeId === emp.id && (c.endDate === null || c.endDate >= f.startDate),
      )
    ) {
      toast.error(t("{name} already has an active contract.", { name: emp.fullName }));
      return;
    }
    const record: EmploymentContract = {
      id: editing?.id ?? uid(),
      employeeId: emp.id,
      type: f.type,
      startDate: f.startDate,
      endDate: f.endDate || null,
      salary: round2(salary),
      notes: f.notes.trim(),
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    };
    update((x) => ({
      ...x,
      contracts: editing
        ? x.contracts.map((c) => (c.id === editing.id ? record : c))
        : [...x.contracts, record],
    }));
    setF({
      employeeId: "",
      type: "Permanent",
      startDate: todayISO(),
      endDate: "",
      salary: "",
      notes: "",
    });
    setEditing(null);
    toast.success(editing ? t("Contract updated") : t("Contract added"));
  }

  function edit(c: EmploymentContract) {
    const emp = s.employees.find((x) => x.id === c.employeeId);
    setEditing(c);
    setF({
      employeeId: c.employeeId,
      type: c.type,
      startDate: c.startDate,
      endDate: c.endDate ?? "",
      salary: String(emp ? c.salary : c.salary),
      notes: c.notes,
    });
  }

  function remove(c: EmploymentContract) {
    const emp = s.employees.find((x) => x.id === c.employeeId);
    if (!window.confirm(t("Delete the contract for {name}?", { name: emp?.fullName ?? "" })))
      return;
    update((x) => ({ ...x, contracts: x.contracts.filter((v) => v.id !== c.id) }));
    toast.success(t("Contract deleted"));
  }

  const list = [...s.contracts].sort((a, b) => b.startDate.localeCompare(a.startDate));

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.5fr]">
      <Card>
        <CardTitle>{editing ? t("Edit contract") : t("New contract")}</CardTitle>
        {s.employees.length === 0 ? (
          <EmptyState>{t("Add a staff member first.")}</EmptyState>
        ) : (
          <form onSubmit={save} className="grid grid-cols-2 gap-3">
            <Field label={t("Staff member")} required className="col-span-2">
              <NativeSelect
                value={f.employeeId}
                onChange={(e) => {
                  const id = e.target.value;
                  const chosen = s.employees.find((v) => v.id === id);
                  setF({ ...f, employeeId: id, salary: chosen ? String(chosen.salary) : "" });
                }}
              >
                <option value="">{t("Choose a staff member…")}</option>
                {s.employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName} — {e.role}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={t("Contract type")} required>
              <NativeSelect
                value={f.type}
                onChange={(e) => setF({ ...f, type: e.target.value as ContractType })}
              >
                {CONTRACT_TYPES.map((ct) => (
                  <option key={ct} value={ct}>
                    {t(ct)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={t("Monthly salary (USD)")} required>
              <Input
                className="h-10"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={f.salary}
                onChange={(e) => setF({ ...f, salary: e.target.value })}
              />
            </Field>
            <Field label={t("Start date")} required>
              <Input
                className="h-10"
                type="date"
                value={f.startDate}
                onChange={(e) => setF({ ...f, startDate: e.target.value })}
              />
            </Field>
            <Field label={t("End date")}>
              <Input
                className="h-10"
                type="date"
                value={f.endDate}
                onChange={(e) => setF({ ...f, endDate: e.target.value })}
              />
            </Field>
            <Field label={t("Notes")} className="col-span-2">
              <Input
                className="h-10"
                value={f.notes}
                onChange={(e) => setF({ ...f, notes: e.target.value })}
                placeholder={t("e.g. Renewal terms, probation period")}
              />
            </Field>
            <div className="col-span-2 flex gap-2">
              <Button type="submit" className="h-10">
                {editing ? t("Save changes") : t("Add contract")}
              </Button>
              {editing && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  onClick={() => {
                    setEditing(null);
                    setF({
                      employeeId: "",
                      type: "Permanent",
                      startDate: todayISO(),
                      endDate: "",
                      salary: "",
                      notes: "",
                    });
                  }}
                >
                  {t("Cancel")}
                </Button>
              )}
            </div>
          </form>
        )}
      </Card>
      <Card>
        <CardTitle>
          {t("Contracts")} ({list.length})
        </CardTitle>
        {list.length === 0 ? (
          <EmptyState>{t("No contracts yet.")}</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Staff member")}</th>
                <th>{t("Type")}</th>
                <th className="hidden sm:table-cell">{t("Period")}</th>
                <th className="text-right">{t("Salary")}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const emp = s.employees.find((x) => x.id === c.employeeId);
                return (
                  <tr key={c.id}>
                    <td className="font-semibold">{emp?.fullName ?? t("Unknown staff")}</td>
                    <td>{t(c.type)}</td>
                    <td className="hidden whitespace-nowrap sm:table-cell">
                      {formatDate(c.startDate)} —{" "}
                      {c.endDate ? formatDate(c.endDate) : t("Open-ended")}
                    </td>
                    <td className="whitespace-nowrap text-right font-bold">{money(c.salary)}</td>
                    <td>
                      <Button size="icon" variant="ghost" onClick={() => edit(c)}>
                        <Pencil />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => remove(c)}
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
