import { createFileRoute, Link } from "@tanstack/react-router";
import { Printer } from "lucide-react";
import { useMemo, type ReactNode } from "react";

import { flaggedStudents } from "@/lib/attendance-depth";
import { autoDeactivatedStudents } from "@/lib/auto-deactivate";
import { assignmentsDueForStudent } from "@/lib/assignments";
import { schoolTop10 } from "@/lib/report-card";
import { newestExamSetName } from "@/lib/visual-reports";
import { AiReportSection } from "@/components/school/ai-report";
import { LiiskaCasSection } from "@/components/school/LiiskaCas";
import { Card, CardTitle, EmptyState, Notice } from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { formatDate, money, todayISO } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { MODULES } from "@/lib/modules";
import { MADRASA_MODULE_KEYS, moduleVisibleForOrg, normalizeOrgType } from "@/lib/madrasa";
import { moduleTitle, useLanguage, useT } from "@/lib/i18n";
import { countStatuses, isTeacherEmployee, round2, summarizeInvoice } from "@/lib/school";
import { useAppState, useSession } from "@/lib/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_school/dashboard")({
  head: () =>
    pageHead(
      "Dashboard",
      "School overview: students, balances, payments and attendance at a glance.",
    ),
  component: Dashboard,
});

function Dashboard() {
  const s = useAppState();
  const session = useSession();
  const role = session?.role ?? "";
  const t = useT();
  const { lang } = useLanguage();
  const showFinance = role === "school_admin" || role === "cashier";
  const showAttendance = role === "school_admin" || role === "teacher";
  const orgType = normalizeOrgType(session?.orgType);
  const visibleModules = MODULES.filter((m) => moduleVisibleForOrg(m.key, orgType))
    .filter((m) => {
      if (role === "teacher")
        return [
          "quraanka",
          "attendance",
          "subcis",
          "xifdi",
          "exams",
          "messages",
          "timetable",
          "teachers",
          "announcements",
        ].includes(m.key);
      if (role === "cashier")
        return [
          "invoices",
          "mobile-money",
          "payments",
          "services",
          "messages",
          "banking",
          "accounting",
          "reports",
          "announcements",
        ].includes(m.key);
      if (role === "parent") return ["application", "announcements"].includes(m.key);
      if (role === "student") return false;
      return true;
    })
    .sort((a, b) =>
      orgType === "madrasa"
        ? MADRASA_MODULE_KEYS.indexOf(a.key as never) - MADRASA_MODULE_KEYS.indexOf(b.key as never)
        : 0,
    );

  const stats = useMemo(() => {
    const today = todayISO();
    const sums = s.invoices.map((inv) => summarizeInvoice(inv, s.payments));
    const outstanding = round2(sums.reduce((a, x) => a + x.balance, 0));
    const outstandingCount = sums.filter((x) => x.balance > 0).length;
    const collected = round2(s.payments.reduce((a, p) => a + p.amount, 0));
    let present = 0;
    let late = 0;
    let marked = 0;
    s.attendance
      .filter((r) => r.date === today)
      .forEach((r) => {
        const c = countStatuses(r.entries);
        present += c.Present + c.Late;
        late += c.Late;
        marked += c.Present + c.Late + c.Absent + c.Excused;
      });
    return {
      total: s.students.length,
      male: s.students.filter((x) => x.gender === "Male").length,
      female: s.students.filter((x) => x.gender === "Female").length,
      sponsored: s.students.filter((x) => x.sponsorId).length,
      teachers: s.employees.filter(isTeacherEmployee).length,
      newThisMonth: s.students.filter(
        (x) => typeof x.createdAt === "string" && x.createdAt.slice(0, 7) === today.slice(0, 7),
      ).length,
      outstanding,
      outstandingCount,
      collected,
      present,
      late,
      marked,
      invoices: s.invoices.length,
      classes: s.classes.length,
    };
  }, [s]);

  const recent = useMemo(
    () =>
      [...s.payments]
        .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt))
        .slice(0, 5)
        .map((p) => {
          const inv = s.invoices.find((i) => i.id === p.invoiceId);
          const st = s.students.find((x) => x.id === inv?.studentId);
          return { p, inv, student: st?.fullName ?? t("Unknown student") };
        }),
    [s, t],
  );

  // Phase 8: top students with totals, from the newest exam set.
  const topStudents = useMemo(() => {
    if (role !== "school_admin" && role !== "teacher") return null;
    const examName = newestExamSetName(s);
    if (!examName)
      return { examName: null as string | null, rows: [] as ReturnType<typeof schoolTop10> };
    return { examName, rows: schoolTop10(s, examName, 5) };
  }, [s, role]);

  // Phase 8: a parent sees their own children's assignments, with ✓/✗ per subject.
  const parentAssignments = useMemo(() => {
    if (role !== "parent") return [];
    return s.students.map((child) => ({
      child,
      items: assignmentsDueForStudent(s, child.id),
    }));
  }, [s, role]);

  if (role === "student") {
    const student = s.students[0];
    const studentInvoices = s.invoices.filter((invoice) => invoice.studentId === student?.id);
    const balances = studentInvoices.map((invoice) => summarizeInvoice(invoice, s.payments));
    const balance = round2(balances.reduce((total, item) => total + item.balance, 0));
    const attendanceRows = s.attendance
      .filter((record) => student && record.entries?.[student.id])
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 8);
    const examRows = s.exams
      .filter(
        (exam) => student && Object.prototype.hasOwnProperty.call(exam.marks ?? {}, student.id),
      )
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 8);
    return (
      <div className="space-y-4">
        <Card>
          <CardTitle>{t("Student portal")}</CardTitle>
          {student ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <div className="text-xs text-muted-foreground">{t("Student name")}</div>
                <div className="font-bold">{student.fullName}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("Admission number")}</div>
                <div className="font-bold">{student.admissionNo}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("Class")}</div>
                <div className="font-bold">
                  {s.classes.find((item) => item.id === student.classId)?.name ?? "—"}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">{t("Academic year")}</div>
                <div className="font-bold">{s.academicYear || "—"}</div>
              </div>
            </div>
          ) : (
            <EmptyState>
              {t("No student record is linked to this account. Contact your school administrator.")}
            </EmptyState>
          )}
        </Card>
        <section className="grid grid-cols-2 gap-3">
          <Stat
            label={t("Attendance records")}
            value={
              s.attendance.filter((record) => !!student && !!record.entries?.[student.id]).length
            }
          />
          <Stat label={t("Exam results")} value={examRows.length} />
          <Stat label={t("Invoices")} value={studentInvoices.length} />
          <Stat label={t("Outstanding balance")} value={money(balance)} />
        </section>
        <Card>
          <CardTitle>{t("Recent attendance")}</CardTitle>
          {attendanceRows.length ? (
            <ul className="divide-y">
              {attendanceRows.map((record) => (
                <li key={record.id} className="flex justify-between py-2 text-sm">
                  <span>{formatDate(record.date)}</span>
                  <strong>{t(record.entries[student!.id]!)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>{t("No attendance records yet.")}</EmptyState>
          )}
        </Card>
        <Card>
          <CardTitle>{t("Exam results")}</CardTitle>
          {examRows.length ? (
            <ul className="divide-y">
              {examRows.map((exam) => (
                <li key={exam.id} className="flex justify-between gap-3 py-2 text-sm">
                  <span>
                    {exam.name} · {formatDate(exam.date)}
                  </span>
                  <strong>
                    {exam.marks[student!.id]} / {exam.maxMarks}
                  </strong>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState>{t("No exam results yet.")}</EmptyState>
          )}
        </Card>
        <Card>
          <CardTitle>{t("Fee invoices")}</CardTitle>
          {studentInvoices.length ? (
            <ul className="divide-y">
              {studentInvoices.map((invoice) => {
                const summary = summarizeInvoice(invoice, s.payments);
                return (
                  <li
                    key={invoice.id}
                    className="flex flex-wrap justify-between gap-2 py-2 text-sm"
                  >
                    <span>
                      {invoice.number} · {formatDate(invoice.date)}
                    </span>
                    <span className="font-semibold">
                      {money(summary.balance)} {t("due")}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState>{t("No invoices recorded.")}</EmptyState>
          )}
        </Card>
        <p className="text-xs text-muted-foreground">
          {t(
            "This is a read-only student account. Contact your school for changes to your records.",
          )}
        </p>
      </div>
    );
  }

  // Phase 38: students the system deactivated for 3 absent weeks.
  const autoDeactivated = role === "school_admin" ? autoDeactivatedStudents(s) : [];

  return (
    <div className="space-y-5">
      {autoDeactivated.length > 0 && (
        <Notice tone="warning">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {t(
                "{count} student(s) were deactivated after 3 weeks absent. They are out of attendance lists and new batch invoices; history is kept.",
                { count: autoDeactivated.length },
              )}{" "}
              {autoDeactivated.map((st) => st.fullName).join(", ")}
            </span>
            <Link to="/registration" className="font-bold underline">
              {t("Reactivate")}
            </Link>
          </span>
        </Notice>
      )}
      <div className="no-print flex justify-end">
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat
          label={t("Total Students")}
          value={stats.total}
          {...(role === "school_admin" ? { to: "/registration" as const } : {})}
        />
        <Stat label={t("Classes")} value={stats.classes} />
        {role === "school_admin" && (
          <>
            <Stat label={t("Male")} value={stats.male} />
            <Stat label={t("Female")} value={stats.female} />
            <Stat label={t("Sponsored")} value={stats.sponsored} hint={t("with a sponsor")} />
            <Stat label={t("Teachers")} value={stats.teachers} />
            <Stat
              label={t("New students this month")}
              value={stats.newThisMonth}
              hint={t("registered this month")}
            />
          </>
        )}
        {showFinance && (
          <>
            <Stat
              label={t("Outstanding Balances")}
              value={money(stats.outstanding)}
              hint={t("{count} invoices", { count: stats.outstandingCount })}
              tone="text-destructive"
              to="/invoices"
              outstanding
            />
            <Stat
              label={t("Payments Collected")}
              value={money(stats.collected)}
              hint={t("recorded")}
              tone="text-success"
              to="/payments"
            />
            <Stat label={t("Invoices")} value={stats.invoices} to="/invoices" />
          </>
        )}
        {showAttendance && (
          <Stat
            label={t("Present Today")}
            value={stats.present}
            hint={
              stats.marked
                ? t("of {marked} marked · {late} late", { marked: stats.marked, late: stats.late })
                : t("not marked yet")
            }
            to="/attendance"
          />
        )}
      </section>

      {orgType === "madrasa" && showAttendance && <LiiskaCasSection />}

      <section>
        <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-muted-foreground">
          {t("Modules")}
        </h2>
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-6">
          {visibleModules.map((m) => {
            const Icon = m.icon;
            return (
              <Link
                key={m.key}
                to={m.to}
                className="group relative flex flex-col items-center gap-2 rounded-xl border bg-card px-2 py-4 text-center shadow-card transition-all hover:-translate-y-0.5 hover:shadow-tile"
              >
                <span className={cn("grid size-12 place-items-center rounded-2xl", m.tone)}>
                  <Icon className="size-6" />
                </span>
                <span className="text-xs font-bold leading-tight sm:text-sm">
                  {moduleTitle(m, lang)}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Phase 11: AI Report on the dashboard. Finance roles see the full
          section (money KPIs + finance chart + link to /reports); teachers
          see the same charts without any finance; parents and students
          never see this section. */}
      {(role === "school_admin" || role === "cashier" || role === "teacher") && (
        <AiReportSection showFinance={showFinance} showFullReportLink={showFinance} />
      )}

      {topStudents && (
        <Card>
          <CardTitle
            right={
              <Link to="/exams" className="text-sm font-semibold text-primary">
                {t("Merit List")}
              </Link>
            }
          >
            {t("Top students")}
            {topStudents.examName ? ` · ${topStudents.examName}` : ""}
          </CardTitle>
          {topStudents.rows.length === 0 ? (
            <EmptyState>{t("No exam results yet.")}</EmptyState>
          ) : (
            <ul className="divide-y">
              {topStudents.rows.map((c, i) => (
                <li
                  key={c.student.id}
                  className="flex items-center justify-between gap-3 py-2 text-sm"
                >
                  <span className="min-w-0">
                    <span className="font-bold">{i + 1}. </span>
                    <span className="font-semibold">{c.student.fullName}</span>
                    <span className="text-muted-foreground"> · {c.className}</span>
                  </span>
                  <span className="shrink-0 font-bold">
                    {t("Total")}: {c.total} / {c.maxTotal}
                    {c.avgPct !== null ? ` (${Math.round(c.avgPct * 10) / 10}%)` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {role === "parent" && (
        <Card>
          <CardTitle>{t("Assignments")}</CardTitle>
          {parentAssignments.every((g) => g.items.length === 0) ? (
            <EmptyState>{t("No assignments yet.")}</EmptyState>
          ) : (
            <div className="space-y-4">
              {parentAssignments
                .filter((g) => g.items.length > 0)
                .map(({ child, items }) => (
                  <div key={child.id}>
                    <div className="mb-1 text-sm font-bold">
                      {child.fullName} ·{" "}
                      {s.classes.find((c) => c.id === child.classId)?.name ?? "—"}
                    </div>
                    <ul className="divide-y">
                      {items.map(({ assignment, subjectName, status }) => (
                        <li
                          key={assignment.id}
                          className="flex items-center justify-between gap-3 py-2 text-sm"
                        >
                          <span className="min-w-0">
                            <span className="font-semibold">{subjectName}</span>
                            <span className="text-muted-foreground"> · {assignment.title}</span>
                            <span className="block text-xs text-muted-foreground">
                              {t("Due date")}: {formatDate(assignment.dueDate)}
                              {assignment.dueDate < todayISO() && status !== "submitted"
                                ? ` · ${t("Overdue")}`
                                : ""}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "shrink-0 font-bold",
                              status === "submitted"
                                ? "text-success"
                                : status === "not_submitted"
                                  ? "text-destructive"
                                  : "text-muted-foreground",
                            )}
                          >
                            {status === "submitted"
                              ? `✓ ${t("Submitted")}`
                              : status === "not_submitted"
                                ? `✗ ${t("Not submitted")}`
                                : `… ${t("Pending")}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </div>
          )}
        </Card>
      )}

      {showAttendance && (
        <Card>
          <CardTitle
            right={
              <Link to="/attendance" className="text-sm font-semibold text-primary">
                {t("Open attendance")}
              </Link>
            }
          >
            {t("Attendance alerts")}
          </CardTitle>
          {(() => {
            const flags = flaggedStudents(s);
            if (flags.length === 0) {
              return <EmptyState>{t("No attendance concerns right now.")}</EmptyState>;
            }
            return (
              <ul className="divide-y">
                {flags.slice(0, 8).map((f) => (
                  <li key={f.student.id} className="flex justify-between gap-3 py-2 text-sm">
                    <span className="font-semibold">{f.student.fullName}</span>
                    <span className="text-muted-foreground">{f.detail}</span>
                  </li>
                ))}
              </ul>
            );
          })()}
        </Card>
      )}

      {showFinance && (
        <Card>
          <CardTitle
            right={
              <Link to="/payments" className="text-sm font-semibold text-primary">
                {t("All payments")}
              </Link>
            }
          >
            {t("Recent Payments")}
          </CardTitle>
          {recent.length === 0 ? (
            <EmptyState>{t("No payments recorded yet.")}</EmptyState>
          ) : (
            <ul className="divide-y">
              {recent.map(({ p, inv, student }) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{student}</div>
                    <div className="text-xs text-muted-foreground">
                      {p.number} · {inv?.number ?? "—"} · {t(p.method)} · {formatDate(p.date)}
                    </div>
                  </div>
                  <div className="shrink-0 font-bold text-success">{money(p.amount)}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  tone,
  to,
  outstanding,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: string;
  to?: "/registration" | "/invoices" | "/payments" | "/attendance";
  outstanding?: boolean;
}) {
  const t = useT();
  const body = (
    <>
      <div className="text-xs font-semibold text-muted-foreground">{t(label)}</div>
      <div className={cn("mt-1 text-xl font-extrabold sm:text-2xl", tone)}>{value}</div>
      {hint && <div className="text-xs text-muted-foreground">{t(hint)}</div>}
    </>
  );
  const cls = "block rounded-xl border bg-card p-3 shadow-card sm:p-4";
  if (!to) return <div className={cls}>{body}</div>;
  if (to === "/invoices" && outstanding)
    return (
      <Link
        to="/invoices"
        search={{ view: "outstanding" }}
        className={cn(cls, "hover:border-primary/40")}
      >
        {body}
      </Link>
    );
  return (
    <Link to={to} className={cn(cls, "hover:border-primary/40")}>
      {body}
    </Link>
  );
}
