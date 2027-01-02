import { createFileRoute } from "@tanstack/react-router";
import {
  CheckCheck,
  Clock,
  FileCheck,
  Percent,
  Search,
  Trash2,
  UserCheck,
  Users,
  UserX,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  PageShell,
  SegmentTabs,
  TableWrap,
} from "@/components/school/ui";
import { ExportButtons } from "@/components/school/ExportButtons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate, todayISO, uid } from "@/lib/format";
import { queueAbsenceSms } from "@/lib/backend";
import { pageHead } from "@/lib/head";
import { isLate, minutesAfterBell } from "@/lib/attendance-depth";
import { canEditAttendance, editMinutesLeft, editWindowMinutes } from "@/lib/attendance-window";
import { attendancePercentage, compareStudentsByAdmissionNo, countStatuses } from "@/lib/school";
import { update, useAppState, useSession } from "@/lib/store";
import { useLanguage, useT, useErrorText } from "@/lib/i18n";
import type { AttendanceCaseKind, AttendanceStatus } from "@/lib/types";
import { ATTENDANCE_CASE_KINDS } from "@/lib/types";
import { cn } from "@/lib/utils";
import { madrasaWeek, monthAttendanceSummary, normalizeOrgType, shiftWeek } from "@/lib/madrasa";
import { applyAutoDeactivation } from "@/lib/auto-deactivate";

export const Route = createFileRoute("/_school/attendance")({
  head: () => pageHead("Attendance", "Mark daily attendance by class and view past records."),
  component: AttendancePage,
});

const statusOptions: { value: AttendanceStatus; icon: string; label: string; tone: string }[] = [
  {
    value: "Present",
    icon: "✅",
    label: "Present",
    tone: "border-success bg-success/10 text-success",
  },
  {
    value: "Absent",
    icon: "❌",
    label: "Absent",
    tone: "border-destructive bg-destructive/10 text-destructive",
  },
  {
    value: "Late",
    icon: "🟡",
    label: "Late",
    tone: "border-warning bg-warning/15 text-warning-foreground",
  },
  {
    value: "Excused",
    icon: "⚪",
    label: "Excused",
    tone: "border-muted-foreground/40 bg-muted text-foreground",
  },
];

/** Green >= 90%, yellow 75-89%, red below 75%. */
function pctTone(pct: number | null): string {
  if (pct === null) return "bg-muted text-muted-foreground";
  if (pct >= 90) return "bg-success/15 text-success";
  if (pct >= 75) return "bg-warning/20 text-warning-foreground";
  return "bg-destructive/12 text-destructive";
}

function AttendancePage() {
  const t = useT();
  const errorText = useErrorText();
  const session = useSession();
  const isMadrasa = normalizeOrgType(session?.orgType) === "madrasa";
  const [tab, setTab] = useState<"take" | "history" | "cases" | "exams">("take");
  return (
    <PageShell
      module="attendance"
      description={t("Mark each student Present, Absent, Late or Excused.")}
    >
      <SegmentTabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "take", label: t("Take attendance") },
          { value: "history", label: t("Past records") },
          { value: "cases", label: t("Case records") },
          { value: "exams", label: t("Exam attendance") },
        ]}
      />
      {tab === "take" ? (
        isMadrasa ? (
          <MadrasaWeekAttendance />
        ) : (
          <TakeAttendance />
        )
      ) : tab === "history" ? (
        <History />
      ) : tab === "cases" ? (
        <CaseRecords />
      ) : (
        <ExamAttendance />
      )}
    </PageShell>
  );
}

function TakeAttendance() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const session = useSession();
  const isAdmin = session?.role === "school_admin";
  const [classId, setClassId] = useState(s.classes[0]?.id ?? "");
  const [date, setDate] = useState(todayISO());
  const [q, setQ] = useState("");
  const existing = s.attendance.find((r) => r.classId === classId && r.date === date);
  // Phase 7 edit window: teachers may edit only within `windowMinutes` of saving.
  const windowMinutes = editWindowMinutes(s);
  const canEdit = !existing || canEditAttendance(existing, windowMinutes);
  const minutesLeft = existing ? editMinutesLeft(existing, windowMinutes) : windowMinutes;
  const [entries, setEntries] = useState<Record<string, AttendanceStatus>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [arrivedAt, setArrivedAt] = useState<Record<string, string>>({});
  const threshold = s.attendanceSettings.lateThresholdMinutes;
  const enabledOptions = statusOptions.filter((o) =>
    s.attendanceSettings.enabledStatuses.includes(o.value),
  );

  useEffect(() => {
    setEntries(existing ? { ...existing.entries } : {});
    setReasons(existing?.reasons ? { ...existing.reasons } : {});
    setArrivedAt(existing?.arrivedAt ? { ...existing.arrivedAt } : {});
    // Reload when class/date changes or a record is saved.
  }, [classId, date, existing?.id, existing?.savedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Phase 38: deactivated/inactive students leave the attendance list
  // (their past records stay in History untouched).
  const students = useMemo(
    () =>
      s.students
        .filter((st) => st.classId === classId && st.isActive !== false)
        .sort(compareStudentsByAdmissionNo),
    [s.students, classId],
  );
  // Search filters only the rows shown; saving still uses the full class list.
  const visibleStudents = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return students;
    return students.filter(
      (st) =>
        st.fullName.toLowerCase().includes(term) || st.admissionNo.toLowerCase().includes(term),
    );
  }, [students, q]);
  const marked = students.filter((st) => entries[st.id]).length;
  const markedEntries = (): Record<string, AttendanceStatus> => {
    const out: Record<string, AttendanceStatus> = {};
    for (const st of students) {
      const v = entries[st.id];
      if (v) out[st.id] = v;
    }
    return out;
  };
  const counts = countStatuses(markedEntries());
  // Attendance rate excludes approved Excused absences from the denominator.
  // Shows "—" until at least one non-excused student has been marked.
  const rateDenominator = marked - counts.Excused;
  const rate =
    rateDenominator > 0
      ? Math.round(((counts.Present + counts.Late) / rateDenominator) * 100)
      : null;
  const percentages = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const st of students) map.set(st.id, attendancePercentage(s.attendance, st.id));
    return map;
  }, [s.attendance, students]);

  const statCards = [
    {
      label: t("Total Students"),
      value: String(students.length),
      icon: Users,
      card: "border-primary/30 bg-primary/5",
      iconTone: "text-primary",
    },
    {
      label: t("Present Today"),
      value: String(counts.Present),
      icon: UserCheck,
      card: "border-success/30 bg-success/5",
      iconTone: "text-success",
    },
    {
      label: t("Absent Today"),
      value: String(counts.Absent),
      icon: UserX,
      card: "border-destructive/30 bg-destructive/5",
      iconTone: "text-destructive",
    },
    {
      label: t("Late Today"),
      value: String(counts.Late),
      icon: Clock,
      card: "border-warning/40 bg-warning/10",
      iconTone: "text-warning-foreground",
    },
    {
      label: t("Excused Today"),
      value: String(counts.Excused),
      icon: FileCheck,
      card: "border-muted-foreground/30 bg-muted/50",
      iconTone: "text-muted-foreground",
    },
    {
      label: t("Attendance Rate"),
      value: rate === null ? "—" : `${rate}%`,
      icon: Percent,
      card: "border-success/30 bg-success/5",
      iconTone: "text-success",
    },
  ];

  /** Only Excused students with a non-empty reason are stored. */
  function cleanReasons(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const st of students) {
      if (entries[st.id] === "Excused") {
        const reason = (reasons[st.id] ?? "").trim();
        if (reason) out[st.id] = reason;
      }
    }
    return out;
  }

  function save() {
    if (!classId || !date) {
      toast.error(t("Choose a class and date."));
      return;
    }
    if (students.length === 0) {
      toast.error(t("This class has no students."));
      return;
    }
    if (marked < students.length) {
      toast.error(t("{count} student(s) not marked yet.", { count: students.length - marked }));
      return;
    }
    const missingExcusedReason = students.find(
      (st) => entries[st.id] === "Excused" && !(reasons[st.id] ?? "").trim(),
    );
    if (missingExcusedReason) {
      toast.error(
        t("Add a valid reason for {name}'s excused absence.", {
          name: missingExcusedReason.fullName,
        }),
      );
      return;
    }
    const clean = markedEntries();
    const cleanReasonMap = cleanReasons();
    const cleanArrived: Record<string, string> = {};
    for (const st of students) {
      const v = (arrivedAt[st.id] ?? "").trim();
      if (v) cleanArrived[st.id] = v;
    }
    const savedAt = new Date().toISOString();
    // Entries for students no longer on the list (deactivated since) are
    // kept when an old record is re-saved — history is not rewritten.
    const listedIds = new Set(students.map((st) => st.id));
    const preserved = Object.fromEntries(
      Object.entries(existing?.entries ?? {}).filter(([id]) => !listedIds.has(id)),
    );
    const entriesToSave = { ...preserved, ...clean };
    let deactivatedNames: string[] = [];
    update((x) => {
      const found = x.attendance.find((r) => r.classId === classId && r.date === date);
      const next = {
        ...x,
        attendance: found
          ? x.attendance.map((r) =>
              r.id === found.id
                ? {
                    ...r,
                    entries: entriesToSave,
                    reasons: cleanReasonMap,
                    arrivedAt: cleanArrived,
                    savedAt,
                    // Phase 7: the edit window runs from this save.
                    submittedAt: savedAt,
                    reopened: false,
                  }
                : r,
            )
          : [
              ...x.attendance,
              {
                id: uid(),
                classId,
                date,
                entries: entriesToSave,
                reasons: cleanReasonMap,
                arrivedAt: cleanArrived,
                savedAt,
                submittedAt: savedAt,
                reopened: false,
              },
            ],
      };
      // Phase 38: completing 3 fully-absent weeks deactivates at once
      // (the server applies the same rule on save as the authority).
      const auto = applyAutoDeactivation(next, "school", todayISO());
      deactivatedNames = auto.deactivated.map((st) => st.fullName);
      return auto.state;
    });
    toast.success(existing ? t("Attendance record updated") : t("Attendance saved"));
    for (const name of deactivatedNames) {
      toast.warning(
        t("{name} was deactivated after 3 weeks absent. An admin can reactivate them.", {
          name,
        }),
      );
    }
    // Phase 13: automatic SMS — queue one message per absent guardian
    // (textbee only; with the manual provider this is a no-op and the
    // existing WhatsApp queue is used instead). The queue dedupes by
    // student + date, so re-saving cannot double-send.
    const absentIds = students.filter((st) => clean[st.id] === "Absent").map((st) => st.id);
    if (absentIds.length > 0) {
      void queueAbsenceSms({ date, classId, studentIds: absentIds })
        .then((result) => {
          if (result.provider !== "manual" && result.queued > 0) {
            toast.success(
              result.provider === "whatsapp"
                ? t("{count} absence WhatsApp messages queued.", {
                    count: result.queued,
                  })
                : t("{count} absence SMS queued.", { count: result.queued }),
            );
          }
          if (result.provider !== "manual" && result.skippedNoPhone > 0) {
            toast.warning(
              t("{count} absent student(s) have no phone number.", {
                count: result.skippedNoPhone,
              }),
            );
          }
        })
        .catch((error) => {
          toast.error(errorText(error, "Could not queue absence SMS."));
        });
    }
  }

  function reopenRecord() {
    if (!existing) return;
    update((x) => ({
      ...x,
      attendance: x.attendance.map((r) => (r.id === existing.id ? { ...r, reopened: true } : r)),
    }));
    toast.success(t("Attendance record re-opened"));
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {statCards.map((c) => (
          <div key={c.label} className={cn("rounded-xl border p-3", c.card)}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-muted-foreground">{c.label}</span>
              <c.icon className={cn("h-4 w-4 shrink-0", c.iconTone)} />
            </div>
            <div className="mt-1 text-2xl font-bold">{c.value}</div>
          </div>
        ))}
      </div>
      <Card>
        <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-md">
          <Field label={t("Class")}>
            <NativeSelect value={classId} onChange={(e) => setClassId(e.target.value)}>
              {s.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Date")}>
            <Input
              className="h-10"
              type="date"
              value={date}
              max={todayISO()}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
        </div>
        {existing && (
          <p className="mb-3 text-sm text-muted-foreground">
            {t("A record already exists for this class and date — saving will update it.")}
          </p>
        )}
        {existing && canEdit && existing.reopened && (
          <p className="mb-3 text-sm font-semibold text-success">
            {t("This record was re-opened by the admin and can be edited.")}
          </p>
        )}
        {existing && canEdit && !existing.reopened && existing.submittedAt && (
          <p className="mb-3 text-sm text-muted-foreground">
            {t("You can still edit this record for {minutes} more minute(s).", {
              minutes: minutesLeft,
            })}
          </p>
        )}
        {existing && canEdit && !existing.reopened && !existing.submittedAt && (
          <p className="mb-3 text-sm text-muted-foreground">
            {t("This record was saved before the edit window started, so it can still be edited.")}
          </p>
        )}
        {existing && !canEdit && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm font-semibold text-destructive">
            <span>
              {t(
                "This record is locked. Teachers can edit attendance for {minutes} minutes after saving.",
                {
                  minutes: windowMinutes,
                },
              )}
            </span>
            {isAdmin && (
              <Button size="sm" variant="outline" onClick={reopenRecord}>
                {t("Re-open record")}
              </Button>
            )}
          </div>
        )}
        {students.length === 0 ? (
          <EmptyState>
            {s.classes.length
              ? t("No students in this class.")
              : t("No classes yet. Add them in Settings.")}
          </EmptyState>
        ) : (
          <>
            <div className="relative mb-3">
              <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-10 ps-9"
                placeholder={t("Search student name or ID")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground">
                {t("Marked {marked}/{total}", { marked, total: students.length })}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={!canEdit}
                onClick={() =>
                  setEntries(Object.fromEntries(students.map((st) => [st.id, "Present" as const])))
                }
              >
                <CheckCheck /> {t("Mark all present")}
              </Button>
            </div>
            <p className="mb-2 text-xs text-muted-foreground">
              {t(
                "Excused means an approved absence; it is excluded from the attendance-rate calculation and requires a reason.",
              )}
            </p>
            <p className="mb-2 text-xs text-muted-foreground">
              {t("Late = arriving more than {minutes} minutes after the 07:30 bell.", {
                minutes: threshold,
              })}
            </p>
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              {enabledOptions.map((option) => (
                <span key={option.value} className="inline-flex items-center gap-1.5">
                  <span aria-hidden="true" className="text-sm">
                    {option.icon}
                  </span>
                  <span className="font-medium">{t(option.label)}</span>
                  {option.value === "Excused" && (
                    <span>{t("(approved absence with valid reason)")}</span>
                  )}
                </span>
              ))}
            </div>
            <TableWrap>
              <thead>
                <tr>
                  <th>{t("Student Name")}</th>
                  <th>{t("Student ID")}</th>
                  <th>{t("Gender")}</th>
                  <th>{t("Attendance status")}</th>
                  <th>{t("Arrived at")}</th>
                  <th>{t("Attendance %")}</th>
                </tr>
              </thead>
              <tbody>
                {visibleStudents.map((st) => {
                  const pct = percentages.get(st.id) ?? null;
                  return (
                    <Fragment key={st.id}>
                      <tr>
                        <td className="font-semibold">{st.fullName}</td>
                        <td className="whitespace-nowrap">{st.admissionNo}</td>
                        <td>{t(st.gender)}</td>
                        <td>
                          <div className="flex min-w-[250px] items-center gap-2">
                            {enabledOptions.map((option) => {
                              const selected = entries[st.id] === option.value;
                              return (
                                <button
                                  key={option.value}
                                  type="button"
                                  disabled={!canEdit}
                                  onClick={() =>
                                    setEntries((e) => ({ ...e, [st.id]: option.value }))
                                  }
                                  aria-pressed={selected}
                                  aria-label={`${t(option.label)} — ${st.fullName}`}
                                  title={t(option.label)}
                                  className={cn(
                                    "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 text-lg transition-all",
                                    selected
                                      ? `${option.tone} scale-105 ring-2 ring-offset-2 ring-current shadow-sm`
                                      : "border-border bg-card text-muted-foreground opacity-75 hover:opacity-100 hover:bg-accent",
                                  )}
                                >
                                  <span aria-hidden="true">{option.icon}</span>
                                </button>
                              );
                            })}
                            <span className="ms-1 min-w-14 text-xs font-semibold text-muted-foreground">
                              {t(entries[st.id] ?? "Not marked")}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div className="flex flex-col gap-1">
                            <Input
                              className="h-9 w-24"
                              type="time"
                              value={arrivedAt[st.id] ?? ""}
                              disabled={!canEdit}
                              onChange={(e) =>
                                setArrivedAt((a) => ({ ...a, [st.id]: e.target.value }))
                              }
                              aria-label={t("Arrival time for {name}", { name: st.fullName })}
                            />
                            {(() => {
                              const late = isLate(arrivedAt[st.id], threshold);
                              if (late === null) return null;
                              const mins = minutesAfterBell(arrivedAt[st.id]);
                              return (
                                <span className="text-xs font-semibold text-muted-foreground">
                                  {late
                                    ? t("Late ({minutes} min after the bell)", {
                                        minutes: mins ?? 0,
                                      })
                                    : t("On time")}
                                </span>
                              );
                            })()}
                          </div>
                        </td>
                        <td>
                          <span
                            className={cn(
                              "inline-block rounded-full px-2 py-1 text-xs font-bold",
                              pctTone(pct),
                            )}
                          >
                            {pct === null ? "—" : `${pct}%`}
                          </span>
                        </td>
                      </tr>
                      {entries[st.id] === "Excused" && (
                        <tr>
                          <td colSpan={6}>
                            <Input
                              className="h-9"
                              disabled={!canEdit}
                              placeholder={t(
                                "Required reason for {name}'s approved absence — e.g. medical appointment",
                                { name: st.fullName },
                              )}
                              value={reasons[st.id] ?? ""}
                              onChange={(e) =>
                                setReasons((r) => ({ ...r, [st.id]: e.target.value }))
                              }
                              aria-label={t("Required excused absence reason for {name}", {
                                name: st.fullName,
                              })}
                              required
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </TableWrap>
            <div className="sticky bottom-0 -mx-4 mt-3 border-t bg-card px-4 py-3 sm:static sm:mx-0 sm:border-0 sm:p-0">
              <Button className="h-10 w-full sm:w-auto sm:px-8" onClick={save} disabled={!canEdit}>
                {existing ? t("Update record") : t("Save attendance")}
              </Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function History() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const session = useSession();
  const isAdmin = session?.role === "school_admin";
  const windowMinutes = editWindowMinutes(s);
  const [classId, setClassId] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const records = s.attendance
    .filter((r) => !classId || r.classId === classId)
    .filter((r) => {
      const term = q.trim().toLowerCase();
      if (!term) return true;
      const className = s.classes.find((x) => x.id === r.classId)?.name ?? "";
      if (className.toLowerCase().includes(term) || r.date.includes(term)) return true;
      return Object.keys(r.entries).some((id) => {
        const st = s.students.find((x) => x.id === id);
        return (
          st &&
          (st.fullName.toLowerCase().includes(term) || st.admissionNo.toLowerCase().includes(term))
        );
      });
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  function remove(id: string) {
    if (!window.confirm(t("Delete this attendance record?"))) return;
    update((x) => ({ ...x, attendance: x.attendance.filter((r) => r.id !== id) }));
  }

  function reopenRecord(id: string) {
    update((x) => ({
      ...x,
      attendance: x.attendance.map((r) => (r.id === id ? { ...r, reopened: true } : r)),
    }));
    toast.success(t("Attendance record re-opened"));
  }

  return (
    <Card>
      <CardTitle
        right={
          <NativeSelect
            className="h-9 w-40"
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
            aria-label={t("Filter by class")}
          >
            <option value="">{t("All classes")}</option>
            {s.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        }
      >
        {t("Past records")} ({records.length})
      </CardTitle>
      <div className="relative mb-3">
        <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="h-10 ps-9"
          placeholder={t("Search class, date or student")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className="mb-3 flex justify-end">
        <ExportButtons
          filename="attendance"
          title={t("Attendance")}
          columns={["Date", "Class", "Present", "Absent", "Late", "Excused", "Total"]}
          rows={records.map((r) => {
            const c = countStatuses(r.entries);
            return [
              r.date,
              s.classes.find((x) => x.id === r.classId)?.name ?? "—",
              c.Present,
              c.Absent,
              c.Late,
              c.Excused,
              c.Present + c.Absent + c.Late + c.Excused,
            ];
          })}
        />
      </div>
      {records.length === 0 ? (
        <EmptyState>{t("No attendance records yet.")}</EmptyState>
      ) : (
        <ul className="divide-y">
          {records.map((r) => {
            const c = countStatuses(r.entries);
            const open = openId === r.id;
            const locked = !canEditAttendance(r, windowMinutes);
            return (
              <li key={r.id} className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    className="min-w-0 text-start"
                    onClick={() => setOpenId(open ? null : r.id)}
                  >
                    <div className="font-semibold">
                      {formatDate(r.date)} ·{" "}
                      {s.classes.find((x) => x.id === r.classId)?.name ?? t("Deleted class")}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {t("Present {present} · Absent {absent} · Late {late} · Excused {excused}", {
                        present: c.Present,
                        absent: c.Absent,
                        late: c.Late,
                        excused: c.Excused,
                      })}
                      {locked ? ` · ${t("Locked")}` : ""}
                    </div>
                  </button>
                  <div className="flex shrink-0 gap-1">
                    {locked && isAdmin && (
                      <Button size="sm" variant="outline" onClick={() => reopenRecord(r.id)}>
                        {t("Re-open")}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setOpenId(open ? null : r.id)}
                    >
                      {open ? t("Hide") : t("View")}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      aria-label={t("Delete record")}
                      onClick={() => remove(r.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
                {open && (
                  <ul className="mt-2 divide-y rounded-lg border text-sm">
                    {Object.entries(r.entries).map(([sid, status]) => (
                      <li key={sid} className="flex justify-between px-3 py-1.5">
                        <span>
                          {s.students.find((x) => x.id === sid)?.fullName ?? t("Removed student")}
                        </span>
                        <span
                          className={cn(
                            "font-bold",
                            status === "Present" && "text-success",
                            status === "Absent" && "text-destructive",
                            status === "Late" && "text-warning-foreground",
                            status === "Excused" && "text-muted-foreground",
                          )}
                        >
                          {t(status)}
                          {status === "Excused" && r.reasons?.[sid] ? (
                            <span className="font-normal text-muted-foreground">
                              {" "}
                              — {r.reasons[sid]}
                            </span>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/* ------------------------------ Case records (§13) ------------------------------ */

function CaseRecords() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const [studentId, setStudentId] = useState(s.students[0]?.id ?? "");
  const [kind, setKind] = useState<AttendanceCaseKind>("Absence");
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  function addCase(e: FormEvent) {
    e.preventDefault();
    if (!studentId) {
      toast.error(t("Choose a student."));
      return;
    }
    if (!title.trim()) {
      toast.error(t("Enter a title for the case."));
      return;
    }
    const now = new Date().toISOString();
    update((x) => ({
      ...x,
      attendanceCases: [
        ...x.attendanceCases,
        {
          id: uid(),
          studentId,
          kind,
          title: title.trim(),
          status: "open" as const,
          notes: note.trim() ? [{ date: now.slice(0, 10), text: note.trim() }] : [],
          createdAt: now,
          resolvedAt: null,
        },
      ],
    }));
    setTitle("");
    setNote("");
    toast.success(t("Case added"));
  }

  function addNote(caseId: string) {
    const text = (noteDrafts[caseId] ?? "").trim();
    if (!text) return;
    const today = todayISO();
    update((x) => ({
      ...x,
      attendanceCases: x.attendanceCases.map((c) =>
        c.id === caseId ? { ...c, notes: [...c.notes, { date: today, text }] } : c,
      ),
    }));
    setNoteDrafts((d) => ({ ...d, [caseId]: "" }));
  }

  function setStatus(caseId: string, status: "open" | "resolved") {
    update((x) => ({
      ...x,
      attendanceCases: x.attendanceCases.map((c) =>
        c.id === caseId
          ? { ...c, status, resolvedAt: status === "resolved" ? new Date().toISOString() : null }
          : c,
      ),
    }));
  }

  const cases = [...s.attendanceCases].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>{t("New case")}</CardTitle>
        <form onSubmit={addCase} className="grid gap-3 sm:grid-cols-2">
          <Field label={t("Student")} required>
            <NativeSelect value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              {s.students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.fullName} — {st.admissionNo}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Kind")} required>
            <NativeSelect
              value={kind}
              onChange={(e) => setKind(e.target.value as AttendanceCaseKind)}
            >
              {ATTENDANCE_CASE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(k)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Title")} required className="sm:col-span-2">
            <Input
              className="h-10"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("e.g. Absent 3 days without a reason")}
            />
          </Field>
          <Field label={t("First note")} className="sm:col-span-2">
            <Input
              className="h-10"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("What happened, and what was agreed?")}
            />
          </Field>
          <div className="sm:col-span-2">
            <Button type="submit" className="h-10">
              {t("Add case")}
            </Button>
          </div>
        </form>
      </Card>
      <Card>
        <CardTitle>
          {t("Cases")} ({cases.length})
        </CardTitle>
        {cases.length === 0 ? (
          <EmptyState>{t("No case records yet.")}</EmptyState>
        ) : (
          <ul className="divide-y">
            {cases.map((c) => {
              const st = s.students.find((x) => x.id === c.studentId);
              return (
                <li key={c.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold">
                        {st?.fullName ?? t("Unknown student")} — {c.title}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {t(c.kind)} · {formatDate(c.createdAt)} ·{" "}
                        {c.status === "open" ? t("Open") : t("Resolved")}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setStatus(c.id, c.status === "open" ? "resolved" : "open")}
                    >
                      {c.status === "open" ? t("Resolve") : t("Reopen")}
                    </Button>
                  </div>
                  {c.notes.length > 0 && (
                    <ul className="mt-2 space-y-1 rounded-lg border p-3 text-sm">
                      {c.notes.map((n, i) => (
                        <li key={i}>
                          <span className="font-semibold">{formatDate(n.date)}</span> — {n.text}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-2 flex gap-2">
                    <Input
                      className="h-9"
                      value={noteDrafts[c.id] ?? ""}
                      onChange={(e) => setNoteDrafts((d) => ({ ...d, [c.id]: e.target.value }))}
                      placeholder={t("Add a follow-up note…")}
                    />
                    <Button size="sm" variant="outline" onClick={() => addNote(c.id)}>
                      {t("Add note")}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* ---------------------------- Exam attendance (§13) ---------------------------- */

function ExamAttendance() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const [examId, setExamId] = useState(s.exams[0]?.id ?? "");
  const [date, setDate] = useState(todayISO());
  const exam = s.exams.find((e) => e.id === examId) ?? s.exams[0];
  const existing = exam
    ? s.examAttendance.find((r) => r.examId === exam.id && r.date === date)
    : undefined;
  const [entries, setEntries] = useState<Record<string, AttendanceStatus>>({});
  const enabledOptions = statusOptions.filter((o) =>
    s.attendanceSettings.enabledStatuses.includes(o.value),
  );

  useEffect(() => {
    setEntries(existing ? { ...existing.entries } : {});
  }, [examId, date, existing?.id, existing?.savedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const students = useMemo(
    () =>
      exam
        ? s.students
            .filter((st) => st.classId === exam.classId && st.isActive !== false)
            .sort(compareStudentsByAdmissionNo)
        : [],
    [s.students, exam],
  );

  function save() {
    if (!exam) {
      toast.error(t("Add an exam first."));
      return;
    }
    if (students.some((st) => !entries[st.id])) {
      toast.error(t("Mark every student first."));
      return;
    }
    const savedAt = new Date().toISOString();
    update((x) => {
      const found = x.examAttendance.find((r) => r.examId === exam.id && r.date === date);
      const listedIds = new Set(students.map((st) => st.id));
      const record = {
        id: found?.id ?? uid(),
        examId: exam.id,
        date,
        // Keep marks of students deactivated since (history untouched).
        entries: {
          ...Object.fromEntries(
            Object.entries(found?.entries ?? {}).filter(([id]) => !listedIds.has(id)),
          ),
          ...entries,
        },
        savedAt,
      };
      return {
        ...x,
        examAttendance: found
          ? x.examAttendance.map((r) => (r.id === found.id ? record : r))
          : [...x.examAttendance, record],
      };
    });
    toast.success(existing ? t("Exam attendance updated") : t("Exam attendance saved"));
  }

  if (!exam) {
    return (
      <Card>
        <EmptyState>{t("No exams yet. Add one in Exams first.")}</EmptyState>
      </Card>
    );
  }

  return (
    <Card>
      <CardTitle>{t("Exam attendance")}</CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        {t(
          "Attendance taken during an exam — separate from daily attendance, so it never changes the daily rate.",
        )}
      </p>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:max-w-md">
        <Field label={t("Exam")}>
          <NativeSelect value={exam.id} onChange={(e) => setExamId(e.target.value)}>
            {s.exams.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name} — {s.classes.find((c) => c.id === e.classId)?.name ?? ""}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label={t("Date")}>
          <Input
            className="h-10"
            type="date"
            value={date}
            max={todayISO()}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
      </div>
      {existing && (
        <p className="mb-3 text-sm text-muted-foreground">
          {t("A record already exists for this exam and date — saving will update it.")}
        </p>
      )}
      {students.length === 0 ? (
        <EmptyState>{t("No students in this class.")}</EmptyState>
      ) : (
        <>
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Student Name")}</th>
                <th>{t("Attendance status")}</th>
              </tr>
            </thead>
            <tbody>
              {students.map((st) => (
                <tr key={st.id}>
                  <td className="font-semibold">{st.fullName}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      {enabledOptions.map((option) => {
                        const selected = entries[st.id] === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            onClick={() => setEntries((e) => ({ ...e, [st.id]: option.value }))}
                            aria-pressed={selected}
                            aria-label={`${t(option.label)} — ${st.fullName}`}
                            title={t(option.label)}
                            className={cn(
                              "flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 text-lg transition-all",
                              selected
                                ? `${option.tone} scale-105 ring-2 ring-offset-2 ring-current shadow-sm`
                                : "border-border bg-card text-muted-foreground opacity-75 hover:opacity-100 hover:bg-accent",
                            )}
                          >
                            <span aria-hidden="true">{option.icon}</span>
                          </button>
                        );
                      })}
                      <span className="ms-1 min-w-14 text-xs font-semibold text-muted-foreground">
                        {t(entries[st.id] ?? "Not marked")}
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Button className="mt-3 h-10" onClick={save}>
            {existing ? t("Update record") : t("Save exam attendance")}
          </Button>
        </>
      )}
    </Card>
  );
}

/**
 * Phase 33 madrasa weekly attendance (screenshot layout): Sabti–Khamiis
 * side by side, green tick / red cross / excuse per student per day,
 * "Dhammaan" mark-all per day, prev/next week, monthly counts + %.
 * Clicking a cell cycles Present -> Absent -> Excused -> clear.
 */
function MadrasaWeekAttendance() {
  const t = useT();
  const errorText = useErrorText();
  const { lang } = useLanguage();
  // Phase 37: Arabic weekday names in the madrasa (السبت–الخميس).
  const dayName = (d: { somali: string; arabic: string }) => (lang === "ar" ? d.arabic : d.somali);
  const s = useAppState();
  const [classId, setClassId] = useState(s.classes[0]?.id ?? "");
  const [weekDate, setWeekDate] = useState(todayISO());
  const days = madrasaWeek(weekDate);
  const students = s.students.filter((st) => st.classId === classId && st.isActive !== false);
  const month = days[0]!.date.slice(0, 7);

  const statusOf = (studentId: string, date: string) =>
    s.attendance.find((r) => r.classId === classId && r.date === date)?.entries[studentId];

  function setStatus(studentId: string, date: string, status: AttendanceStatus | null) {
    let deactivatedNames: string[] = [];
    update((x) => {
      const existing = x.attendance.find((r) => r.classId === classId && r.date === date);
      const entries = { ...(existing?.entries ?? {}) };
      if (status) entries[studentId] = status;
      else delete entries[studentId];
      const record = {
        id: existing?.id ?? uid(),
        classId,
        date,
        entries,
        savedAt: new Date().toISOString(),
        submittedAt: new Date().toISOString(),
      };
      const next = {
        ...x,
        attendance: existing
          ? x.attendance.map((r) => (r.id === existing.id ? { ...r, ...record } : r))
          : [...x.attendance, record],
      };
      // Phase 38: completing 3 fully-absent weeks (Sat–Thu) deactivates
      // at once; the server applies the same rule on save.
      const auto = applyAutoDeactivation(next, "madrasa", todayISO());
      deactivatedNames = auto.deactivated.map((st) => st.fullName);
      return auto.state;
    });
    for (const name of deactivatedNames) {
      toast.warning(
        t("{name} was deactivated after 3 weeks absent. An admin can reactivate them.", {
          name,
        }),
      );
    }
    if (status === "Absent") {
      const absentIds = students
        .filter((st) => st.id === studentId || statusOf(st.id, date) === "Absent")
        .map((st) => st.id);
      void queueAbsenceSms({ date, classId, studentIds: absentIds }).catch(() => undefined);
    }
  }

  function cycle(studentId: string, date: string) {
    const cur = statusOf(studentId, date);
    setStatus(
      studentId,
      date,
      cur === undefined
        ? "Present"
        : cur === "Present"
          ? "Absent"
          : cur === "Absent"
            ? "Excused"
            : null,
    );
  }

  function markAllPresent(date: string) {
    update((x) => {
      const existing = x.attendance.find((r) => r.classId === classId && r.date === date);
      const entries = { ...(existing?.entries ?? {}) };
      for (const st of students) entries[st.id] = "Present";
      const record = {
        id: existing?.id ?? uid(),
        classId,
        date,
        entries,
        savedAt: new Date().toISOString(),
        submittedAt: new Date().toISOString(),
      };
      return {
        ...x,
        attendance: existing
          ? x.attendance.map((r) => (r.id === existing.id ? { ...r, ...record } : r))
          : [...x.attendance, record],
      };
    });
  }

  const weekPresent = days.reduce(
    (n, d) => n + students.filter((st) => statusOf(st.id, d.date) === "Present").length,
    0,
  );
  const weekAbsent = days.reduce(
    (n, d) => n + students.filter((st) => statusOf(st.id, d.date) === "Absent").length,
    0,
  );

  return (
    <Card>
      <CardTitle>{t("Weekly attendance")}</CardTitle>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-green-600 p-3 text-white">
          <div className="text-2xl font-extrabold">{weekPresent}</div>
          <div className="text-xs">{t("Total days attended")}</div>
        </div>
        <div className="rounded-xl bg-orange-500 p-3 text-white">
          <div className="text-2xl font-extrabold">{weekAbsent}</div>
          <div className="text-xs">{t("Total days absent")}</div>
        </div>
        <Field label={t("Class / level")}>
          <NativeSelect value={classId} onChange={(e) => setClassId(e.target.value)}>
            {s.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => setWeekDate(shiftWeek(weekDate, -1))}
        >
          <span className="inline-block rtl:-scale-x-100">◀</span> {t("Previous week")}
        </Button>
        <span className="text-sm font-semibold">
          {dayName(days[0]!)} {formatDate(days[0]!.date)} – {dayName(days[5]!)}{" "}
          {formatDate(days[5]!.date)}
        </span>
        <Button type="button" variant="outline" onClick={() => setWeekDate(shiftWeek(weekDate, 1))}>
          {t("Next week")} <span className="inline-block rtl:-scale-x-100">▶</span>
        </Button>
        <span className="text-xs text-muted-foreground">
          ✓ {t("Present")} · ✗ {t("Absent")} · {t("Excused")}
        </span>
      </div>
      {students.length === 0 ? (
        <EmptyState>{t("No students in this class yet.")}</EmptyState>
      ) : (
        <TableWrap>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-start">{t("Student")}</th>
                {days.map((d) => (
                  <th key={d.date} className="px-1 text-center">
                    <div>{dayName(d)}</div>
                    <div className="text-xs font-normal text-muted-foreground">
                      {d.date.slice(8)}/{d.date.slice(5, 7)}
                    </div>
                    <button
                      type="button"
                      className="text-xs font-semibold text-green-700 underline"
                      onClick={() => markAllPresent(d.date)}
                    >
                      ✓ {t("All")}
                    </button>
                  </th>
                ))}
                <th className="text-center">{t("Present (month)")}</th>
                <th className="text-center">{t("Absent (month)")}</th>
                <th className="text-center">%</th>
              </tr>
            </thead>
            <tbody>
              {students.map((st) => {
                const sum = monthAttendanceSummary(s.attendance, st.id, month);
                return (
                  <tr key={st.id} className="border-t">
                    <td className="py-2">
                      <div className="font-semibold text-primary">{st.fullName}</div>
                      <div className="text-xs text-muted-foreground">{st.admissionNo}</div>
                    </td>
                    {days.map((d) => {
                      const status = statusOf(st.id, d.date);
                      return (
                        <td key={d.date} className="px-1 text-center">
                          <button
                            type="button"
                            aria-label={`${st.fullName} ${d.date} ${status ? t(status) : ""}`}
                            onClick={() => cycle(st.id, d.date)}
                            className={cn(
                              "grid size-10 place-items-center rounded-lg border-2 text-lg font-extrabold",
                              status === "Present" && "border-green-500 bg-green-50 text-green-600",
                              status === "Absent" && "border-red-400 bg-red-50 text-red-500",
                              status === "Excused" && "border-amber-400 bg-amber-50 text-amber-600",
                              !status && "border-muted bg-background text-muted-foreground",
                            )}
                          >
                            {status === "Present"
                              ? "✓"
                              : status === "Absent"
                                ? "✗"
                                : status === "Excused"
                                  ? "⏳"
                                  : ""}
                          </button>
                        </td>
                      );
                    })}
                    <td className="text-center">
                      <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-bold text-green-700">
                        {sum.present} {t("days")}
                      </span>
                    </td>
                    <td className="text-center">
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-600">
                        {sum.absent} {t("days")}
                      </span>
                    </td>
                    <td className="text-center font-bold">{sum.pct}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      )}
    </Card>
  );
}
