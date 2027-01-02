import { createFileRoute } from "@tanstack/react-router";
import { CalendarOff, Check, ChevronDown, ChevronUp, Clock, Eye, X } from "lucide-react";
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  Notice,
  PageShell,
  SegmentTabs,
  TableWrap,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  assignmentsForTeacher,
  assignmentSummary,
  defaultAssignmentDueDate,
  submissionStatus,
} from "@/lib/assignments";
import { downloadFile, queueHomeworkMessages, uploadFile } from "@/lib/backend";
import { formatDate, money, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT, useErrorText } from "@/lib/i18n";
import { compareStudentsByAdmissionNo, isTeacherEmployee } from "@/lib/school";
import { update, useAppState, useSession } from "@/lib/store";
import { cn } from "@/lib/utils";
import { normalizeOrgType } from "@/lib/madrasa";
import type {
  AppState,
  Assignment,
  Employee,
  StaffAttendanceRecord,
  StaffAttendanceStatus,
} from "@/lib/types";

export const Route = createFileRoute("/_school/teachers")({
  head: () => pageHead("Teachers", "Teacher list, teacher attendance and assignments."),
  component: TeachersPage,
});

type Tab = "teachers" | "attendance" | "assignments";

/** The employee record linked to the signed-in account, by email. */
function useOwnEmployee(s: AppState) {
  const session = useSession();
  return useMemo(() => {
    const email = session?.email?.trim().toLowerCase();
    if (!email) return null;
    return s.employees.find((e) => e.email?.trim().toLowerCase() === email) ?? null;
  }, [s.employees, session?.email]);
}

/* ------------------------------- Photos ------------------------------- */

/** Phase 8: cached teacher photo data URLs, keyed by uploaded-file id. */
const photoCache = new Map<string, string>();

/** Lazily loads a teacher's photo (if any) as a data URL; cached per file id. */
function useTeacherPhoto(photoFileId: string | null | undefined): string | null {
  const [src, setSrc] = useState<string | null>(() =>
    photoFileId ? (photoCache.get(photoFileId) ?? null) : null,
  );
  useEffect(() => {
    if (!photoFileId) {
      setSrc(null);
      return;
    }
    const cached = photoCache.get(photoFileId);
    if (cached) {
      setSrc(cached);
      return;
    }
    let live = true;
    void downloadFile(photoFileId)
      .then((f) => {
        const url = `data:${f.mime};base64,${f.data}`;
        photoCache.set(photoFileId, url);
        if (live) setSrc(url);
      })
      .catch(() => {
        // Photo stays hidden when it cannot be loaded.
      });
    return () => {
      live = false;
    };
  }, [photoFileId]);
  return src;
}

function TeacherAvatar({ employee, size }: { employee: Employee; size?: string }) {
  const src = useTeacherPhoto(employee.photoFileId);
  if (!src) {
    return (
      <div
        className={cn(
          "grid shrink-0 place-items-center rounded-full bg-muted font-extrabold text-muted-foreground",
          size ?? "size-8",
        )}
      >
        {employee.fullName.charAt(0)}
      </div>
    );
  }
  return (
    <img src={src} alt="" className={cn("shrink-0 rounded-full object-cover", size ?? "size-8")} />
  );
}

/* -------------------------------- Page -------------------------------- */

function TeachersPage() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const [tab, setTab] = useState<Tab>("teachers");
  return (
    <PageShell module="teachers" description={t("Teachers, their attendance and assignments.")}>
      <SegmentTabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "teachers", label: t("Teachers") },
          { value: "attendance", label: t("Attendance") },
          { value: "assignments", label: t("Assignments") },
        ]}
      />
      {tab === "teachers" && <TeachersTab />}
      {tab === "attendance" && <TeacherAttendance />}
      {tab === "assignments" && <AssignmentsTab />}
    </PageShell>
  );
}

/* ------------------------------ Teachers ------------------------------ */

function TeachersTab() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const session = useSession();
  const isAdmin = session?.role === "school_admin";
  const isMadrasa = normalizeOrgType(session?.orgType) === "madrasa";
  const [viewing, setViewing] = useState<Employee | null>(null);
  const [nf, setNf] = useState({ fullName: "", phone: "", salary: "", classId: "" });
  const teachers = useMemo(() => s.employees.filter(isTeacherEmployee), [s.employees]);
  const subjectName = (id: string) => s.subjects.find((x) => x.id === id)?.name ?? "—";
  const className = (id: string) => s.classes.find((c) => c.id === id)?.name ?? "—";

  function addMadrasaTeacher(e: FormEvent) {
    e.preventDefault();
    if (!nf.fullName.trim()) return;
    update((x) => ({
      ...x,
      employees: [
        ...x.employees,
        {
          id: uid(),
          fullName: nf.fullName.trim(),
          role: "Teacher",
          phone: nf.phone.trim(),
          salary: Math.max(0, Number(nf.salary) || 0),
          startDate: todayISO(),
          subjects: [],
          classIds: nf.classId ? [nf.classId] : [],
        },
      ],
    }));
    setNf({ fullName: "", phone: "", salary: "", classId: "" });
    toast.success(t("Teacher registered"));
  }

  return (
    <Card>
      <CardTitle>{t("Teachers")}</CardTitle>
      {isMadrasa && isAdmin && (
        <form onSubmit={addMadrasaTeacher} className="mb-4 grid gap-3 sm:grid-cols-5">
          <Field label={t("Full name")} required>
            <Input
              value={nf.fullName}
              onChange={(e) => setNf({ ...nf, fullName: e.target.value })}
            />
          </Field>
          <Field label={t("Phone")}>
            <Input value={nf.phone} onChange={(e) => setNf({ ...nf, phone: e.target.value })} />
          </Field>
          <Field label={t("Monthly salary")}>
            <Input
              type="number"
              min="0"
              value={nf.salary}
              onChange={(e) => setNf({ ...nf, salary: e.target.value })}
            />
          </Field>
          <Field label={t("Class / level")}>
            <NativeSelect
              value={nf.classId}
              onChange={(e) => setNf({ ...nf, classId: e.target.value })}
            >
              <option value="">—</option>
              {s.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <div className="flex items-end">
            <Button type="submit">{t("Add teacher")}</Button>
          </div>
        </form>
      )}
      {teachers.length === 0 ? (
        <EmptyState>{t("No teachers registered yet.")}</EmptyState>
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <th>{t("Name")}</th>
              <th>{t("Role")}</th>
              <th>{t("Subjects")}</th>
              <th>{t("Classes")}</th>
              <th>{t("Phone")}</th>
              {!isMadrasa && <th>{t("Email")}</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {teachers.map((teacher) => (
              <tr key={teacher.id}>
                <td>
                  <div className="flex items-center gap-2">
                    <TeacherAvatar employee={teacher} />
                    <span className="font-semibold">{teacher.fullName}</span>
                  </div>
                </td>
                <td>{t(teacher.role)}</td>
                <td>{(teacher.subjects ?? []).map(subjectName).join(", ") || "—"}</td>
                <td>{(teacher.classIds ?? []).map(className).join(", ") || "—"}</td>
                <td>{teacher.phone || "—"}</td>
                {!isMadrasa && <td>{teacher.email || "—"}</td>}
                <td className="text-end">
                  <Button variant="outline" size="sm" onClick={() => setViewing(teacher)}>
                    <Eye className="size-4" /> {t("View")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}
      <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{viewing ? t("Teacher details") : ""}</DialogTitle>
          </DialogHeader>
          {viewing && <TeacherDetail teacher={viewing} isAdmin={isAdmin} />}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

/**
 * Full teacher detail with photo. The photo is visible to the school admin
 * and to the teacher themself; salary is shown only to the school admin.
 */
function TeacherDetail({ teacher, isAdmin }: { teacher: Employee; isAdmin: boolean }) {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const ownEmployee = useOwnEmployee(s);
  const [uploading, setUploading] = useState(false);
  const photoSrc = useTeacherPhoto(teacher.photoFileId);
  const canSeePhoto = isAdmin || ownEmployee?.id === teacher.id;
  const subjectName = (id: string) => s.subjects.find((x) => x.id === id)?.name ?? "—";
  const className = (id: string) => s.classes.find((c) => c.id === id)?.name ?? "—";

  async function onPhotoPicked(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error(t("Choose an image file."));
      e.target.value = "";
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.split(",", 2)[1] ?? "";
      const row = await uploadFile({
        name: file.name,
        mime: file.type,
        data: base64,
        category: "Photos",
      });
      update((x) => ({
        ...x,
        employees: x.employees.map((y) =>
          y.id === teacher.id ? { ...y, photoFileId: row.id } : y,
        ),
      }));
      toast.success(t("Photo uploaded"));
    } catch {
      toast.error(t("Could not upload the photo."));
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  const rows: [string, string][] = [
    [t("Full name"), teacher.fullName],
    [t("Role"), teacher.role],
    [t("Phone"), teacher.phone || "—"],
    [t("Email"), teacher.email || "—"],
    [t("Subjects"), (teacher.subjects ?? []).map(subjectName).join(", ") || "—"],
    [t("Classes"), (teacher.classIds ?? []).map(className).join(", ") || "—"],
    [t("Start date"), formatDate(teacher.startDate)],
  ];
  if (isAdmin) rows.push([t("Salary"), money(teacher.salary)]);

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-4">
        {canSeePhoto && photoSrc ? (
          <img
            src={photoSrc}
            alt={teacher.fullName}
            className="size-24 shrink-0 rounded-xl object-cover"
          />
        ) : (
          <div className="grid size-24 shrink-0 place-items-center rounded-xl bg-muted text-2xl font-extrabold text-muted-foreground">
            {teacher.fullName.charAt(0)}
          </div>
        )}
        <div className="min-w-0">
          <div className="font-bold">{teacher.fullName}</div>
          <div className="text-sm text-muted-foreground">
            {t(teacher.role)}
            {(teacher.classIds ?? []).length > 0 &&
              ` · ${(teacher.classIds ?? []).map(className).join(", ")}`}
          </div>
          {canSeePhoto && (
            <label className="mt-2 inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm font-semibold hover:bg-accent">
              {uploading
                ? t("Please wait…")
                : teacher.photoFileId
                  ? t("Change photo")
                  : t("Upload photo")}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploading}
                onChange={onPhotoPicked}
              />
            </label>
          )}
        </div>
      </div>
      <dl className="space-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 border-t pt-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-end font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ----------------------------- Attendance ----------------------------- */

const ATTENDANCE_OPTIONS: { value: StaffAttendanceStatus; icon: typeof Check }[] = [
  { value: "Present", icon: Check },
  { value: "Absent", icon: X },
  { value: "Late", icon: Clock },
  { value: "Leave", icon: CalendarOff },
];

const STATUS_BUTTON_STYLE: Record<StaffAttendanceStatus, string> = {
  Present: "border-success bg-success/15 text-success",
  Absent: "border-destructive bg-destructive/15 text-destructive",
  Late: "border-warning bg-warning/15 text-warning",
  Leave: "border-primary bg-primary/15 text-primary",
};

function TeacherAttendance() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const session = useSession();
  const isAdmin = session?.role === "school_admin";
  const ownEmployee = useOwnEmployee(s);
  const teachers = useMemo(() => s.employees.filter(isTeacherEmployee), [s.employees]);
  const [date, setDate] = useState(todayISO());
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const [statuses, setStatuses] = useState<Record<string, StaffAttendanceStatus>>({});

  const saved = s.staffAttendance.filter((r) => r.date === date);
  const current = (id: string): StaffAttendanceStatus =>
    statuses[id] ?? saved.find((r) => r.employeeId === id)?.status ?? "Present";

  /** A teacher may mark only their own row; the admin may mark anyone. */
  const canMark = (id: string) => isAdmin || ownEmployee?.id === id;

  /** Past attendance days for teachers only, newest first (latest 14). */
  const pastDates = useMemo(
    () =>
      Array.from(
        new Set(
          s.staffAttendance
            .filter((r) => teachers.some((e) => e.id === r.employeeId))
            .map((r) => r.date),
        ),
      )
        .sort()
        .reverse()
        .slice(0, 14),
    [s.staffAttendance, teachers],
  );

  /** Per-teacher Present/Absent/Late/Leave counts for the selected month. */
  const monthly = useMemo(
    () =>
      teachers.map((employee) => {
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
    [teachers, s.staffAttendance, month],
  );

  function save() {
    if (teachers.length === 0) {
      toast.error(t("Add teachers first."));
      return;
    }
    if (!isAdmin && !ownEmployee) {
      toast.error(
        t("Your account is not linked to a teacher record. Ask the school admin to link it."),
      );
      return;
    }
    update((x) => {
      const teacherIds = new Set(teachers.map((e) => e.id));
      if (!isAdmin && ownEmployee) {
        // Teacher role: upsert only their own row, keep everyone else's.
        const existing = x.staffAttendance.find(
          (r) => r.date === date && r.employeeId === ownEmployee.id,
        );
        const row: StaffAttendanceRecord = {
          id: existing?.id ?? uid(),
          employeeId: ownEmployee.id,
          date,
          status: current(ownEmployee.id),
          note: "",
          savedAt: new Date().toISOString(),
        };
        return {
          ...x,
          staffAttendance: existing
            ? x.staffAttendance.map((r) => (r.id === existing.id ? row : r))
            : [...x.staffAttendance, row],
        };
      }
      // Admin: write the whole teacher roster for this date (same as HR).
      const rest = x.staffAttendance.filter(
        (r) => !(r.date === date && teacherIds.has(r.employeeId)),
      );
      const rows = teachers.map((employee) => ({
        id: uid(),
        employeeId: employee.id,
        date,
        status: current(employee.id),
        note: "",
        savedAt: new Date().toISOString(),
      }));
      return { ...x, staffAttendance: [...rest, ...rows] };
    });
    toast.success(t("Teacher attendance saved"));
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>{t("Teacher attendance")}</CardTitle>
        {!isAdmin && !ownEmployee && teachers.length > 0 && (
          <Notice tone="warning" className="mb-3">
            {t("Your account is not linked to a teacher record. Ask the school admin to link it.")}
          </Notice>
        )}
        {!isAdmin && ownEmployee && (
          <p className="mb-3 text-sm text-muted-foreground">
            {t("You can only mark your own attendance.")}
          </p>
        )}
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
        {teachers.length === 0 ? (
          <EmptyState>{t("No teachers registered yet.")}</EmptyState>
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Teacher")}</th>
                <th>{t("Status")}</th>
              </tr>
            </thead>
            <tbody>
              {teachers.map((teacher) => (
                <tr key={teacher.id}>
                  <td className="font-semibold">
                    {teacher.fullName}
                    <div className="text-xs font-normal text-muted-foreground">
                      {(teacher.classIds ?? [])
                        .map((id) => s.classes.find((c) => c.id === id)?.name ?? "—")
                        .join(", ") || teacher.role}
                    </div>
                  </td>
                  <td>
                    <div className="flex gap-1">
                      {ATTENDANCE_OPTIONS.map(({ value, icon: Icon }) => {
                        const active = current(teacher.id) === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            title={t(value)}
                            aria-label={t(value)}
                            aria-pressed={active}
                            disabled={!canMark(teacher.id)}
                            onClick={() => setStatuses((v) => ({ ...v, [teacher.id]: value }))}
                            className={cn(
                              "grid size-9 place-items-center rounded-lg border transition-colors disabled:opacity-40",
                              active
                                ? STATUS_BUTTON_STYLE[value]
                                : "border-border bg-card hover:bg-accent",
                            )}
                          >
                            <Icon className="size-4" />
                          </button>
                        );
                      })}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
        <p className="mt-2 text-xs text-muted-foreground">
          {t("Daily teacher attendance is stored with staff attendance.")}
        </p>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>{t("Past records")}</CardTitle>
          {pastDates.length === 0 ? (
            <EmptyState>{t("No teacher attendance records yet.")}</EmptyState>
          ) : (
            <ul className="divide-y">
              {pastDates.map((d) => {
                const rows = s.staffAttendance.filter(
                  (r) => r.date === d && teachers.some((e) => e.id === r.employeeId),
                );
                const present = rows.filter((r) => r.status === "Present").length;
                const absent = rows.filter((r) => r.status === "Absent").length;
                const late = rows.filter((r) => r.status === "Late").length;
                const leave = rows.filter((r) => r.status === "Leave").length;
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
                        {present} {t("Present")} · {absent} {t("Absent")} · {late} {t("Late")} ·{" "}
                        {leave} {t("Leave")}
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
          {teachers.length === 0 ? (
            <EmptyState>{t("No teachers registered yet.")}</EmptyState>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>{t("Teacher")}</th>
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
                        {t(employee.role)}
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

/* ---------------------------- Assignments ----------------------------- */

function AssignmentsTab() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const session = useSession();
  const isAdmin = session?.role === "school_admin";
  const ownEmployee = useOwnEmployee(s);
  const teachers = useMemo(() => s.employees.filter(isTeacherEmployee), [s.employees]);
  const [teacherId, setTeacherId] = useState("");
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [dueDate, setDueDate] = useState(defaultAssignmentDueDate());
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // The teacher role creates only as themself; the admin picks a teacher.
  const effectiveTeacherId = isAdmin ? teacherId : (ownEmployee?.id ?? "");
  const effectiveTeacher = teachers.find((e) => e.id === effectiveTeacherId) ?? null;
  const classOptions = isAdmin
    ? s.classes
    : s.classes.filter((c) => (ownEmployee?.classIds ?? []).includes(c.id));
  const subjectOptions =
    !isAdmin && effectiveTeacher?.subjects && effectiveTeacher.subjects.length > 0
      ? s.subjects.filter((sub) => effectiveTeacher.subjects!.includes(sub.id))
      : s.subjects;

  const visible: Assignment[] = useMemo(() => {
    if (isAdmin) {
      return [...s.assignments].sort(
        (a, b) => b.dueDate.localeCompare(a.dueDate) || b.createdAt.localeCompare(a.createdAt),
      );
    }
    if (!ownEmployee) return [];
    return assignmentsForTeacher(s, ownEmployee.id);
  }, [isAdmin, ownEmployee, s]);

  const canCreate = isAdmin || ownEmployee !== null;

  function create(e: FormEvent) {
    e.preventDefault();
    if (!effectiveTeacher) {
      toast.error(t("Choose a teacher."));
      return;
    }
    if (!classId) {
      toast.error(t("Choose a class."));
      return;
    }
    if (!subjectId) {
      toast.error(t("Choose a subject."));
      return;
    }
    if (!title.trim()) {
      toast.error(t("Enter an assignment title."));
      return;
    }
    if (!dueDate) {
      toast.error(t("Choose a due date."));
      return;
    }
    update((x) => ({
      ...x,
      assignments: [
        ...x.assignments,
        {
          id: uid(),
          classId,
          subjectId,
          title: title.trim(),
          topic: topic.trim(),
          dueDate,
          createdBy: effectiveTeacher.id,
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setTitle("");
    setTopic("");
    setDueDate(defaultAssignmentDueDate());
    toast.success(t("Assignment created"));
  }

  function mark(assignmentId: string, studentId: string, submitted: boolean) {
    const wasNotSubmitted = submissionStatus(s, assignmentId, studentId) === "not_submitted";
    update((x) => {
      const existing = x.assignmentSubmissions.find(
        (r) => r.assignmentId === assignmentId && r.studentId === studentId,
      );
      const row = {
        id: existing?.id ?? uid(),
        assignmentId,
        studentId,
        submitted,
        markedAt: new Date().toISOString(),
        markedBy: ownEmployee?.id ?? "admin",
      };
      return {
        ...x,
        assignmentSubmissions: existing
          ? x.assignmentSubmissions.map((r) => (r.id === existing.id ? row : r))
          : [...x.assignmentSubmissions, row],
      };
    });
    // Phase 31: a fresh not-submitted mark queues the guardian notice
    // when the school opted in (Settings → Automatic WhatsApp/SMS →
    // Homework). Manual provider / toggle off = server no-op, and the
    // dedupe key means re-marking never sends twice.
    if (!submitted && !wasNotSubmitted) {
      void queueHomeworkMessages({ assignmentId, studentIds: [studentId] })
        .then((result) => {
          if (result.queued > 0) toast.success(t("Homework message queued for the guardian."));
        })
        .catch((error) => {
          toast.error(errorText(error, "Could not queue homework message."));
        });
    }
  }

  const className = (id: string) => s.classes.find((c) => c.id === id)?.name ?? "—";
  const subjectName = (id: string) => s.subjects.find((x) => x.id === id)?.name ?? "—";
  const teacherName = (id: string) => s.employees.find((e) => e.id === id)?.fullName ?? "—";

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>{t("Create assignment")}</CardTitle>
        {!canCreate && (
          <Notice tone="warning" className="mb-3">
            {t("Your account is not linked to a teacher record. Ask the school admin to link it.")}
          </Notice>
        )}
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-2">
          {isAdmin ? (
            <Field label={t("Teacher")}>
              <NativeSelect
                value={teacherId}
                onChange={(e) => setTeacherId(e.target.value)}
                disabled={!canCreate}
              >
                <option value="">{t("Choose…")}</option>
                {teachers.map((teacher) => (
                  <option key={teacher.id} value={teacher.id}>
                    {teacher.fullName}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          ) : (
            <Field label={t("Teacher")}>
              <Input value={ownEmployee?.fullName ?? "—"} disabled />
            </Field>
          )}
          <Field label={t("Class")}>
            <NativeSelect
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              disabled={!canCreate}
            >
              <option value="">{t("Choose…")}</option>
              {classOptions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Subject")}>
            <NativeSelect
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              disabled={!canCreate}
            >
              <option value="">{t("Choose…")}</option>
              {subjectOptions.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Due date")}>
            <Input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              disabled={!canCreate}
            />
          </Field>
          <Field label={t("Title")}>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("Assignment title")}
              disabled={!canCreate}
            />
          </Field>
          <Field label={t("Topic")}>
            <Input
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={t("What should the students do?")}
              disabled={!canCreate}
            />
          </Field>
          <div className="flex items-end sm:col-span-2">
            <Button type="submit" disabled={!canCreate}>
              {t("Create assignment")}
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        <CardTitle>{t("Assignments")}</CardTitle>
        {visible.length === 0 ? (
          <EmptyState>{t("No assignments yet.")}</EmptyState>
        ) : (
          <div className="space-y-3">
            {visible.map((assignment) => {
              const summary = assignmentSummary(s, assignment.id);
              const overdue = assignment.dueDate < todayISO();
              const expanded = expandedId === assignment.id;
              const students = s.students
                .filter((st) => st.classId === assignment.classId)
                .sort(compareStudentsByAdmissionNo);
              return (
                <div key={assignment.id} className="rounded-xl border p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold">{assignment.title}</div>
                      <div className="text-sm text-muted-foreground">
                        {className(assignment.classId)} · {subjectName(assignment.subjectId)}
                        {assignment.topic ? ` · ${assignment.topic}` : ""}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {t("Due date")}: {formatDate(assignment.dueDate)}
                        {overdue && ` · ${t("Overdue")}`}
                        {" · "}
                        {t("Created by")}: {teacherName(assignment.createdBy)}
                      </div>
                      <div className="text-sm font-semibold">
                        {summary.submitted}/{summary.total} {t("Submitted")}
                        {summary.pending > 0 && ` · ${summary.pending} ${t("Pending")}`}
                      </div>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setExpandedId(expanded ? null : assignment.id)}
                    >
                      {expanded ? (
                        <>
                          <ChevronUp className="size-4" /> {t("Hide")}
                        </>
                      ) : (
                        <>
                          <ChevronDown className="size-4" /> {t("Submissions")}
                        </>
                      )}
                    </Button>
                  </div>
                  {expanded && (
                    <div className="mt-3 border-t pt-2">
                      {students.length === 0 ? (
                        <EmptyState>{t("No students in this class.")}</EmptyState>
                      ) : (
                        <TableWrap>
                          <thead>
                            <tr>
                              <th>{t("Student")}</th>
                              <th>{t("Status")}</th>
                              <th className="text-end">{t("Submitted?")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {students.map((student) => {
                              const status = submissionStatus(s, assignment.id, student.id);
                              return (
                                <tr key={student.id}>
                                  <td className="font-semibold">
                                    {student.fullName}
                                    <div className="text-xs font-normal text-muted-foreground">
                                      {student.admissionNo}
                                    </div>
                                  </td>
                                  <td>
                                    {status === "submitted"
                                      ? t("Submitted")
                                      : status === "not_submitted"
                                        ? t("Not submitted")
                                        : t("Pending")}
                                  </td>
                                  <td>
                                    <div className="flex justify-end gap-1">
                                      <button
                                        type="button"
                                        title={t("Mark submitted")}
                                        aria-label={t("Mark submitted")}
                                        aria-pressed={status === "submitted"}
                                        onClick={() => mark(assignment.id, student.id, true)}
                                        className={cn(
                                          "grid size-9 place-items-center rounded-lg border transition-colors",
                                          status === "submitted"
                                            ? "border-success bg-success/15 text-success"
                                            : "border-border bg-card hover:bg-accent",
                                        )}
                                      >
                                        <Check className="size-4" />
                                      </button>
                                      <button
                                        type="button"
                                        title={t("Mark not submitted")}
                                        aria-label={t("Mark not submitted")}
                                        aria-pressed={status === "not_submitted"}
                                        onClick={() => mark(assignment.id, student.id, false)}
                                        className={cn(
                                          "grid size-9 place-items-center rounded-lg border transition-colors",
                                          status === "not_submitted"
                                            ? "border-destructive bg-destructive/15 text-destructive"
                                            : "border-border bg-card hover:bg-accent",
                                        )}
                                      >
                                        <X className="size-4" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </TableWrap>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
