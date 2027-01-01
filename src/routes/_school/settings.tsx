import { createFileRoute } from "@tanstack/react-router";
import { KeyRound, Plus, Printer, RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  Notice,
  PageShell,
  SampleNotice,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import {
  changePassword,
  createBackup,
  createInvitation,
  downloadBackup,
  listBackups,
  listInvitations,
  mySchoolUserCount,
  resendInvitation,
  restoreBackup,
  restoreBackupFile,
  revokeInvitation,
  sendTestSms,
  smsQueueStats,
  uploadFile,
  type BackupRow,
  type InvitationRow,
  type SmsQueueStats,
} from "@/lib/backend";
import { backupReasonLabel, formatBackupSize } from "@/lib/backup";
import { clearSchoolLogoCache, getSchoolLogoDataUrl } from "@/lib/school-logo";
import { DEFAULT_SMS_TRIGGERS, type SmsTriggerKind } from "@/lib/sms";
import { clearAllData, discardUnsavedChanges, resetToSampleData, syncNow, update, useAppState, useSession } from "@/lib/store";
import { useT } from "@/lib/i18n";

export const Route = createFileRoute("/_school/settings")({
  head: () =>
    pageHead(
      "Settings",
      "School details, classes, subjects and demo data for MaamulTech School Management.",
    ),
  component: SettingsPage,
});

function SettingsPage() {
  const session = useSession();
  const t = useT();
  if (session?.role !== "school_admin") {
    return (
      <PageShell module="settings">
        <Notice tone="warning">
          {t("Only the school administrator can access school settings and staff invitations.")}
        </Notice>
      </PageShell>
    );
  }
  return (
    <PageShell
      module="settings"
      description={t("School details, classes, subjects and demo data.")}
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <SampleNotice />
      <div className="grid gap-4 lg:grid-cols-2">
        <SchoolDetails />
        <DemoData />
        <NamedList kind="classes" title={t("Classes")} placeholder="e.g. Grade 10" />
        <NamedList kind="subjects" title={t("Subjects")} placeholder="e.g. History" />
        <AttendanceSettingsCard />
        <SmsSettings />
        <BackupSettings />
        <ChangePassword />
        <InvitationManagement />
      </div>
    </PageShell>
  );
}

function InvitationManagement() {
  const t = useT();
  const session = useSession();
  const schoolState = useAppState();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"teacher" | "cashier" | "parent" | "student" | "school_admin">(
    "teacher",
  );
  const [studentIds, setStudentIds] = useState<string[]>([]);
  const [classIds, setClassIds] = useState<string[]>([]);
  const [rows, setRows] = useState<InvitationRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [shareLink, setShareLink] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listInvitations());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t("Could not load invitations."));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    if (session?.role === "school_admin") void load();
  }, [session?.role, load]);
  if (session?.role !== "school_admin") return null;
  async function submit(e: FormEvent) {
    e.preventDefault();
    setMessage("");
    if (!email.trim()) {
      setMessage(t("Enter the person's email address."));
      return;
    }
    if (role === "parent" && studentIds.length === 0) {
      setMessage(t("Select at least one child for this parent."));
      return;
    }
    if (role === "student" && studentIds.length !== 1) {
      setMessage(t("Select exactly one student for this student account."));
      return;
    }
    if (role === "teacher" && classIds.length === 0) {
      setMessage(t("Select at least one class for this teacher."));
      return;
    }
    setBusy(true);
    try {
      const result = await createInvitation(email, role, studentIds, classIds);
      setMessage(
        result.emailSent
          ? t("Invitation email sent. It expires in 7 days.")
          : (result.emailMessage ?? t("Invitation created, but email delivery failed.")),
      );
      setShareLink(result.invitationUrl);
      setEmail("");
      setStudentIds([]);
      setClassIds([]);
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t("Could not create invitation."));
    } finally {
      setBusy(false);
    }
  }
  async function resend(row: InvitationRow) {
    setRowBusy(row.id);
    setMessage("");
    try {
      const result = await resendInvitation(row.id);
      setMessage(
        result.emailSent
          ? t("Invitation re-sent. It expires in 7 days.")
          : (result.emailMessage ?? t("Invitation renewed, but email delivery failed.")),
      );
      setShareLink(result.invitationUrl);
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t("Could not re-send invitation."));
    } finally {
      setRowBusy(null);
    }
  }
  async function cancel(row: InvitationRow) {
    if (!window.confirm(t("Cancel the invitation for {email}?", { email: row.email }))) return;
    setRowBusy(row.id);
    setMessage("");
    try {
      await revokeInvitation(row.id);
      setMessage(t("Invitation cancelled."));
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : t("Could not cancel invitation."));
    } finally {
      setRowBusy(null);
    }
  }
  return (
    <Card className="lg:col-span-2">
      <CardTitle>{t("Staff & student account invitations")}</CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        {t(
          "Invite a teacher, cashier, parent, student or school admin by email. Student accounts are linked to exactly one student record and receive read-only access. Each invitation is school-specific and expires after 7 days.",
        )}
      </p>
      <form onSubmit={submit} className="grid gap-2 sm:grid-cols-[1fr_150px_auto]">
        <Input
          type="email"
          className="h-10"
          placeholder={t("Invitee's email")}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <select
          className="h-10 rounded-md border bg-background px-3 text-sm"
          value={role}
          onChange={(e) =>
            setRole(e.target.value as "teacher" | "cashier" | "parent" | "student" | "school_admin")
          }
        >
          <option value="teacher">{t("Teacher")}</option>
          <option value="cashier">{t("Cashier")}</option>
          <option value="parent">{t("Parent")}</option>
          <option value="student">{t("Student")}</option>
          <option value="school_admin">{t("School Admin")}</option>
        </select>
        <Button type="submit" disabled={busy} className="h-10">
          {busy ? t("Sending…") : t("Send invitation")}
        </Button>
      </form>
      {(role === "parent" || role === "student") && (
        <label className="mt-3 block space-y-1 text-sm font-semibold">
          {role === "student"
            ? t("Link this account to one student")
            : t("Link this parent to student(s)")}
          <select
            multiple={role === "parent"}
            className="min-h-32 w-full rounded-md border bg-background p-2 text-sm"
            value={role === "parent" ? studentIds : (studentIds[0] ?? "")}
            onChange={(e) =>
              setStudentIds(Array.from(e.target.selectedOptions, (option) => option.value))
            }
          >
            {schoolState.students.map((student) => (
              <option key={student.id} value={student.id}>
                {student.fullName} · {student.admissionNo}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-muted-foreground">
            {role === "student"
              ? t("Select exactly one student record for this login.")
              : t("Hold Ctrl (Windows) or Command (Mac) to select more than one child.")}
          </span>
        </label>
      )}
      {role === "teacher" && (
        <label className="mt-3 block space-y-1 text-sm font-semibold">
          {t("Assign class(es) to this teacher")}
          <select
            multiple
            className="min-h-28 w-full rounded-md border bg-background p-2 text-sm"
            value={classIds}
            onChange={(e) =>
              setClassIds(Array.from(e.target.selectedOptions, (option) => option.value))
            }
          >
            {schoolState.classes.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <span className="text-xs font-normal text-muted-foreground">
            {t("The teacher will only see students, attendance and exams from these classes.")}
          </span>
        </label>
      )}
      {message && (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {message}
        </p>
      )}
      {shareLink && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-muted p-2">
          <span className="min-w-0 flex-1 truncate text-xs">{shareLink}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void navigator.clipboard.writeText(shareLink)}
          >
            {t("Copy invite link")}
          </Button>
        </div>
      )}
      <div className="mt-4 border-t pt-3">
        <div className="mb-2 text-sm font-bold">{t("Recent invitations")}</div>
        {loading ? (
          <EmptyState>{t("Loading invitations…")}</EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState>{t("No invitations yet.")}</EmptyState>
        ) : (
          <ul className="divide-y">
            {rows.map((row) => {
              const status = row.accepted_at
                ? "Accepted"
                : new Date(row.expires_at) < new Date()
                  ? "Expired"
                  : "Pending";
              return (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                >
                  <span>
                    <strong>{row.email}</strong>
                    <span className="ml-2 text-muted-foreground">
                      {row.role === "school_admin" ? t("School Admin") : row.role}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-muted-foreground">{t(status)}</span>
                    {status === "Pending" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={rowBusy === row.id}
                        onClick={() => void resend(row)}
                      >
                        {t("Resend")}
                      </Button>
                    )}
                    {(status === "Pending" || status === "Expired") && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="text-destructive"
                        disabled={rowBusy === row.id}
                        onClick={() => void cancel(row)}
                      >
                        {t("Cancel")}
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {t(
          "Parents and students receive read-only access to linked records. Student accounts see only their own profile, attendance, exam results and fee records. Teachers see only assigned classes; cashiers receive permitted finance and student data. School admins manage only this school's data.",
        )}
      </p>
    </Card>
  );
}

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? "");
      resolve(result.includes(",") ? (result.split(",")[1] ?? "") : result);
    };
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(file);
  });
}

function SchoolDetails() {
  const t = useT();
  const s = useAppState();
  const [form, setForm] = useState({ ...s.school, academicYear: s.academicYear });
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  // Phase 7 (item 9): how many users belong to this school (own school only).
  const [userCount, setUserCount] = useState<{ active: number; total: number } | null>(null);
  useEffect(() => {
    let live = true;
    void mySchoolUserCount()
      .then((c) => {
        if (live) setUserCount(c);
      })
      .catch(() => {
        // Count stays hidden if the server cannot be reached.
      });
    return () => {
      live = false;
    };
  }, []);
  useEffect(
    () => setForm({ ...s.school, academicYear: s.academicYear }),
    [s.school, s.academicYear],
  );
  useEffect(() => {
    let live = true;
    void getSchoolLogoDataUrl(s.school.logoFileId).then((url) => {
      if (live) setLogoUrl(url);
    });
    return () => {
      live = false;
    };
  }, [s.school.logoFileId]);

  async function uploadLogo(file: File) {
    setLogoBusy(true);
    try {
      const data = await readAsBase64(file);
      const row = await uploadFile({
        name: file.name,
        mime: file.type || "image/png",
        data,
        category: "Logo",
      });
      update((x) => ({
        ...x,
        school: { ...x.school, logoFileId: row.id, logoRemoved: false },
      }));
      clearSchoolLogoCache();
      toast.success(t("School logo saved"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Could not upload the logo."));
    } finally {
      setLogoBusy(false);
    }
  }

  function removeLogo() {
    // Explicit removal: logoRemoved distinguishes this from a stale copy.
    update((x) => ({
      ...x,
      school: { ...x.school, logoFileId: null, logoRemoved: true },
    }));
    clearSchoolLogoCache();
    setLogoUrl(null);
    toast.success(t("School logo removed"));
  }

  function save(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error(t("School name is required."));
      return;
    }
    const { academicYear, ...school } = form;
    update((x) => ({
      ...x,
      // Keep the current logo: the form may predate a logo upload/removal.
      school: {
        ...school,
        name: school.name.trim(),
        logoFileId: x.school.logoFileId ?? null,
        logoRemoved: x.school.logoRemoved ?? false,
      },
      academicYear: academicYear.trim(),
    }));
    toast.success(t("School details saved"));
  }

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <Card>
      <CardTitle>{t("School details")}</CardTitle>
      {userCount !== null && (
        <p className="mb-3 text-sm text-muted-foreground">
          {t("Users")}: {userCount.active}
          {userCount.total > userCount.active
            ? ` (${userCount.total} ${t("total")})`
            : ""}
        </p>
      )}
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
        <Field label={t("School name")} required className="sm:col-span-2">
          <Input className="h-10" value={form.name} onChange={set("name")} />
        </Field>
        <Field label={t("Address")} className="sm:col-span-2">
          <Input className="h-10" value={form.address} onChange={set("address")} />
        </Field>
        <Field label={t("Phone")}>
          <Input className="h-10" type="tel" value={form.phone} onChange={set("phone")} />
        </Field>
        <Field label={t("Email")}>
          <Input className="h-10" type="email" value={form.email} onChange={set("email")} />
        </Field>
        <Field label={t("Academic year")}>
          <Input
            className="h-10"
            placeholder="e.g. 2026–2027"
            value={form.academicYear}
            onChange={set("academicYear")}
          />
        </Field>
        <div className="rounded-lg border p-3 sm:col-span-2">
          <div className="mb-2 text-sm font-semibold">{t("School logo")}</div>
          {logoUrl ? (
            <img src={logoUrl} alt={t("School logo")} className="mb-2 h-16 w-auto" />
          ) : (
            <p className="mb-2 text-sm text-muted-foreground">{t("No logo uploaded yet.")}</p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="file"
              accept="image/*"
              className="h-10 max-w-xs"
              disabled={logoBusy}
              aria-label={t("Choose a logo image")}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void uploadLogo(f);
                e.target.value = "";
              }}
            />
            {logoUrl && (
              <Button type="button" variant="outline" onClick={removeLogo}>
                <Trash2 /> {t("Remove logo")}
              </Button>
            )}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {t("The logo appears on printed pages and PDF exports.")}
          </p>
        </div>
        <div className="flex items-end">
          <Button type="submit" className="h-10 w-full">
            {t("Save details")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function DemoData() {
  const t = useT();
  const s = useAppState();
  const session = useSession();
  if (session?.role !== "school_admin") {
    return (
      <Card>
        <CardTitle>{t("Demo data")}</CardTitle>
        <p className="text-sm text-muted-foreground">
          {t("Only the school administrator can clear or replace the school's records.")}
        </p>
      </Card>
    );
  }
  return (
    <Card>
      <CardTitle>{t("Demo data")}</CardTitle>
      <Notice tone="warning" className="mb-3">
        {t(
          "Demo records are stored in this school workspace. They are fictional and should be cleared before entering real school records.",
        )}
      </Notice>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          variant="destructive"
          className="h-10"
          onClick={() => {
            if (
              !window.confirm(
                t(
                  "Remove ALL records (students, invoices, payments, attendance…)? This cannot be undone.",
                ),
              )
            )
              return;
            clearAllData();
            toast.success(t("All data cleared — you can now enter real school data"));
          }}
        >
          <Trash2 /> {t("Clear all data")}
        </Button>
        <Button
          variant="outline"
          className="h-10"
          onClick={() => {
            if (!window.confirm(t("Replace everything with the sample data?"))) return;
            resetToSampleData();
            toast.success(t("Sample data loaded"));
          }}
        >
          <RotateCcw /> {t("Load sample data")}
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {s.sampleData ? t("Sample data is currently loaded.") : t("Sample data is not loaded.")}
      </p>
    </Card>
  );
}

function NamedList({
  kind,
  title,
  placeholder,
}: {
  kind: "classes" | "subjects";
  title: string;
  placeholder: string;
}) {
  const t = useT();
  const s = useAppState();
  const [name, setName] = useState("");
  const items = s[kind];

  function add(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    if (items.some((i) => i.name.toLowerCase() === n.toLowerCase())) {
      toast.error(t("{name} already exists.", { name: `"${n}"` }));
      return;
    }
    update((x) => ({ ...x, [kind]: [...x[kind], { id: uid(), name: n }] }));
    setName("");
  }

  function usedBy(id: string): number {
    if (kind === "classes")
      return (
        s.students.filter((st) => st.classId === id).length +
        s.exams.filter((e) => e.classId === id).length +
        s.attendance.filter((r) => r.classId === id).length
      );
    return s.exams.filter((e) => e.subjectId === id).length;
  }

  function remove(id: string, label: string) {
    if (usedBy(id) > 0) {
      toast.error(
        t(
          "{name} is still used by students, exams or attendance records, so it can't be deleted.",
          {
            name: `"${label}"`,
          },
        ),
      );
      return;
    }
    if (!window.confirm(t('Delete "{name}"?', { name: label }))) return;
    update((x) => ({ ...x, [kind]: x[kind].filter((i) => i.id !== id) }));
  }

  return (
    <Card>
      <CardTitle>
        {title} ({items.length})
      </CardTitle>
      <form onSubmit={add} className="mb-3 flex gap-2">
        <Input
          className="h-10"
          placeholder={placeholder}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label={t("New item name")}
        />
        <Button type="submit" className="h-10">
          <Plus /> {t("Add")}
        </Button>
      </form>
      {items.length === 0 ? (
        <EmptyState>{t("Nothing yet.")}</EmptyState>
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((i) => (
            <li key={i.id} className="flex items-center justify-between px-3 py-2 text-sm">
              <span className="font-semibold">{i.name}</span>
              <Button
                size="icon"
                variant="ghost"
                className="text-destructive"
                aria-label={t('Delete "{name}"?', { name: i.name })}
                onClick={() => remove(i.id, i.name)}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ChangePassword() {
  const t = useT();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (next.length < 8) {
      toast.error(t("New password must contain at least 8 characters."));
      return;
    }
    if (next !== again) {
      toast.error(t("The new passwords do not match."));
      return;
    }
    setBusy(true);
    try {
      await changePassword(current, next);
      setCurrent("");
      setNext("");
      setAgain("");
      toast.success(t("Password changed. Other devices have been signed out."));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("Could not change the password."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle>{t("Change password")}</CardTitle>
      <form onSubmit={submit} className="grid gap-3">
        <Field label={t("Current password")} required>
          <PasswordInput
            className="h-10"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </Field>
        <Field label={t("New password")} required hint={t("At least 8 characters.")}>
          <PasswordInput
            className="h-10"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        </Field>
        <Field label={t("Repeat new password")} required>
          <PasswordInput
            className="h-10"
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
          />
        </Field>
        <Button type="submit" className="h-10" disabled={busy}>
          <KeyRound /> {busy ? t("Please wait…") : t("Change password")}
        </Button>
      </form>
    </Card>
  );
}

/* ------------------------- Attendance settings (§13) ------------------------- */

/** Preset choices for the attendance edit window (minutes); anything else is custom. */
const EDIT_WINDOW_PRESETS = ["10", "15", "20", "30", "60"];

function AttendanceSettingsCard() {
  const s = useAppState();
  const t = useT();
  const settings = s.attendanceSettings ?? {
    lateThresholdMinutes: 15,
    enabledStatuses: ["Present", "Absent", "Late", "Excused"] as const,
    lowAttendanceWarningPct: 75,
    editWindowMinutes: 20,
  };
  const [threshold, setThreshold] = useState(String(settings.lateThresholdMinutes));
  const [warningPct, setWarningPct] = useState(String(settings.lowAttendanceWarningPct));
  const [enabled, setEnabled] = useState<string[]>([...settings.enabledStatuses]);
  // Phase 7: how long a teacher may still edit attendance after submitting.
  const initialWindow = String(settings.editWindowMinutes ?? 20);
  const [editWindow, setEditWindow] = useState(
    EDIT_WINDOW_PRESETS.includes(initialWindow) ? initialWindow : "custom",
  );
  const [editWindowCustom, setEditWindowCustom] = useState(
    EDIT_WINDOW_PRESETS.includes(initialWindow) ? "" : initialWindow,
  );

  function save() {
    const minutes = Number(threshold);
    if (!(minutes >= 0) || !Number.isFinite(minutes)) {
      toast.error(t("Late threshold must be 0 or more."));
      return;
    }
    const pct = Number(warningPct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      toast.error(t("Warning threshold must be between 0 and 100."));
      return;
    }
    if (enabled.length === 0) {
      toast.error(t("Keep at least one attendance status enabled."));
      return;
    }
    const windowMinutes =
      editWindow === "custom" ? Number(editWindowCustom) : Number(editWindow);
    if (!Number.isFinite(windowMinutes) || windowMinutes < 1 || windowMinutes > 480) {
      toast.error(t("Edit window must be between 1 and 480 minutes."));
      return;
    }
    update((x) => ({
      ...x,
      attendanceSettings: {
        lateThresholdMinutes: Math.round(minutes),
        enabledStatuses: enabled as ("Present" | "Absent" | "Late" | "Excused")[],
        lowAttendanceWarningPct: Math.round(pct),
        editWindowMinutes: Math.round(windowMinutes),
      },
    }));
    toast.success(t("Attendance settings saved"));
  }

  function toggle(status: string) {
    setEnabled((prev) =>
      prev.includes(status) ? prev.filter((x) => x !== status) : [...prev, status],
    );
  }

  return (
    <Card>
      <CardTitle>{t("Attendance settings")}</CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        {t(
          "Late = arriving more than this many minutes after the 07:30 bell. The enabled statuses are the ones shown when marking attendance.",
        )}
      </p>
      <div className="space-y-3">
        <Field label={t("Late threshold (minutes after 07:30)")}>
          <Input
            className="h-10 w-28"
            type="number"
            min="0"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
          />
        </Field>
        <Field label={t("Low-attendance warning below (%)")}>
          <Input
            className="h-10 w-28"
            type="number"
            min="0"
            max="100"
            value={warningPct}
            onChange={(e) => setWarningPct(e.target.value)}
          />
        </Field>
        <p className="-mt-1 text-xs text-muted-foreground">
          {t(
            "A student whose attendance falls below this % automatically gets a warning, shown on their profile and on the dashboard.",
          )}
        </p>
        <Field label={t("Attendance edit window (minutes)")}>
          <div className="flex items-center gap-2">
            <NativeSelect
              className="h-10 w-32"
              value={editWindow}
              onChange={(e) => setEditWindow(e.target.value)}
            >
              {EDIT_WINDOW_PRESETS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              <option value="custom">{t("Custom")}</option>
            </NativeSelect>
            {editWindow === "custom" && (
              <Input
                className="h-10 w-28"
                type="number"
                min="1"
                max="480"
                value={editWindowCustom}
                onChange={(e) => setEditWindowCustom(e.target.value)}
                aria-label={t("Attendance edit window (minutes)")}
              />
            )}
          </div>
        </Field>
        <p className="-mt-1 text-xs text-muted-foreground">
          {t(
            "After a teacher submits attendance, they can still edit it for this long. After that it locks until the admin re-opens it.",
          )}
        </p>
        <div>
          <div className="mb-1 text-sm font-semibold">{t("Statuses shown when marking")}</div>
          <div className="flex flex-wrap gap-4">
            {(["Present", "Absent", "Late", "Excused"] as const).map((st) => (
              <label key={st} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={enabled.includes(st)}
                  onChange={() => toggle(st)}
                />
                {t(st)}
              </label>
            ))}
          </div>
        </div>
        <Button onClick={save} className="h-10">
          {t("Save settings")}
        </Button>
      </div>
    </Card>
  );
}

/** Phase 13: automatic SMS settings (textbee gateway). School admin only. */
function SmsSettings() {
  const s = useAppState();
  const t = useT();
  const provider = s.smsProvider ?? "manual";
  const triggers = s.smsTriggers ?? DEFAULT_SMS_TRIGGERS;
  const [deviceId, setDeviceId] = useState(s.textbeeDeviceId ?? "");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [stats, setStats] = useState<SmsQueueStats | null>(null);
  const [statsError, setStatsError] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [testMessage, setTestMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const loadStats = useCallback(async () => {
    try {
      setStats(await smsQueueStats());
      setStatsError("");
    } catch (error) {
      setStatsError(
        error instanceof Error ? error.message : "Could not load SMS status.",
      );
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  function saveProvider(next: "manual" | "textbee" | "whatsapp") {
    update((x) => ({ ...x, smsProvider: next }));
    toast.success(t("SMS provider saved"));
    void loadStats();
  }

  function saveDeviceId() {
    update((x) => ({ ...x, textbeeDeviceId: deviceId.trim() }));
    toast.success(t("Gateway device saved"));
  }

  function saveApiKey() {
    if (!apiKeyInput.trim()) return;
    update((x) => ({ ...x, textbeeApiKey: apiKeyInput.trim() }));
    setApiKeyInput("");
    toast.success(t("API key saved"));
    void loadStats();
  }

  function clearApiKey() {
    update((x) => ({ ...x, textbeeApiKey: "" }));
    setApiKeyInput("");
    toast.success(t("API key cleared"));
    void loadStats();
  }

  function toggleTrigger(kind: SmsTriggerKind) {
    update((x) => ({
      ...x,
      smsTriggers: { ...triggers, [kind]: !triggers[kind] },
    }));
  }

  async function sendTest(e: FormEvent) {
    e.preventDefault();
    if (!testPhone.trim() || !testMessage.trim()) {
      toast.error(t("Enter a phone number and a message first."));
      return;
    }
    setBusy(true);
    try {
      await sendTestSms({ phone: testPhone.trim(), message: testMessage.trim() });
      toast.success(t("Test SMS sent. Check the phone."));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("The test SMS could not be sent."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardTitle>{t("Automatic SMS")}</CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        {t(
          "Send absence, exam result and invoice messages by SMS by themselves, using an old Android phone as the gateway (textbee). Turn it off to keep sending by hand in WhatsApp.",
        )}
      </p>
      <div className="space-y-3">
        <Field label={t("SMS provider")}>
          <NativeSelect
            value={provider}
            onChange={(e) => saveProvider(e.target.value as "manual" | "textbee" | "whatsapp")}
          >
            <option value="manual">{t("Manual (WhatsApp)")}</option>
            <option value="textbee">{t("Automatic (textbee)")}</option>
            <option value="whatsapp">{t("Automatic WhatsApp (absence only)")}</option>
          </NativeSelect>
        </Field>
        {provider === "textbee" && (
          <>
            <p className="text-sm">
              {stats?.configured
                ? t("Gateway key: configured ✓")
                : t(
                    "Gateway key: not configured — add this school's key below, or TEXTBEE_API_KEY in the server .env file.",
                  )}
            </p>
            {!stats?.configured && (
              <p className="-mt-1 text-xs text-muted-foreground">
                {t(
                  "Set up textbee first: create a free account at textbee.dev, install the app on the old phone, paste the school's API key below, then save.",
                )}
              </p>
            )}
            <Field label={t("Gateway API key (this school)")}>
              <div className="flex gap-2">
                <PasswordInput
                  className="h-10"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={t(
                    "Enter the school's API key from textbee.dev — it stays in this school only.",
                  )}
                />
                <Button variant="outline" onClick={saveApiKey} disabled={!apiKeyInput.trim()}>
                  {t("Save")}
                </Button>
                {stats?.configured && (
                  <Button variant="outline" onClick={clearApiKey}>
                    {t("Clear API key")}
                  </Button>
                )}
              </div>
            </Field>
            <Field label={t("Gateway device ID (optional)")}>
              <div className="flex gap-2">
                <Input
                  className="h-10"
                  value={deviceId}
                  onChange={(e) => setDeviceId(e.target.value)}
                  placeholder={t("Leave empty for the default device")}
                />
                <Button variant="outline" onClick={saveDeviceId}>
                  {t("Save")}
                </Button>
              </div>
            </Field>
            <p className="-mt-1 text-xs text-muted-foreground">
              {t(
                "The free textbee plan sends up to 50 SMS a day and 300 a month per school (with its own key). The phone must stay on with internet and a SIM card.",
              )}
            </p>
            <div>
              <div className="mb-1 text-sm font-semibold">
                {t("Which messages send by themselves?")}
              </div>
              <div className="flex flex-col gap-2">
                {(
                  [
                    { kind: "absence", label: t("Absence messages") },
                    { kind: "exam_result", label: t("Exam result messages") },
                    {
                      kind: "invoice_reminder",
                      label: t("Invoice reminder messages"),
                    },
                  ] as { kind: SmsTriggerKind; label: string }[]
                ).map(({ kind, label }) => (
                  <label key={kind} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4"
                      checked={triggers[kind]}
                      onChange={() => toggleTrigger(kind)}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          </>
        )}
        {provider === "whatsapp" && (
          <>
            <p className="text-sm">
              {stats?.whatsappConfigured
                ? t("WhatsApp server: configured ✓")
                : t(
                    "WhatsApp server: not configured — WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID must be set on the server.",
                  )}
            </p>
            <p className="-mt-1 text-xs text-muted-foreground">
              {t(
                "Only absence messages send by themselves, using the approved WhatsApp template. Exam and invoice messages stay manual. Each message is billed by Meta.",
              )}
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4"
                checked={triggers.absence}
                onChange={() => toggleTrigger("absence")}
              />
              {t("Absence messages")}
            </label>
          </>
        )}
        <div className="text-sm">
          {statsError ? (
            <span className="text-destructive">{statsError}</span>
          ) : stats ? (
            t("SMS queue: {pending} waiting · {sent} sent · {failed} failed.", {
              pending: stats.counts.pending,
              sent: stats.counts.sent,
              failed: stats.counts.failed,
            })
          ) : (
            t("Loading SMS status…")
          )}
          {stats && (
            <button
              type="button"
              className="ml-2 text-primary underline-offset-4 hover:underline"
              onClick={() => void loadStats()}
            >
              {t("Refresh")}
            </button>
          )}
        </div>
        {stats && provider === "textbee" && (
          <div className="text-sm">
            {t("Today: {today} / {daily} · This month: {month} / {monthly}", {
              today: stats.quota.sentToday,
              daily: stats.quota.dailyLimit,
              month: stats.quota.sentThisMonth,
              monthly: stats.quota.monthlyLimit,
            })}
            {stats.quota.blockedBy === "daily" && (
              <p className="mt-1 text-destructive">
                {t("Daily limit reached — waiting messages will go out tomorrow.")}
              </p>
            )}
            {stats.quota.blockedBy === "monthly" && (
              <p className="mt-1 text-destructive">
                {t("Monthly limit reached — waiting messages will go out next month.")}
              </p>
            )}
          </div>
        )}
        {stats && stats.recentFailed.length > 0 && (
          <ul className="space-y-1 text-xs text-destructive">
            {stats.recentFailed.map((f) => (
              <li key={`${f.recipient}-${f.createdAt}`}>
                {f.recipient} — {f.error || t("Send failed")}
              </li>
            ))}
          </ul>
        )}
        {provider === "textbee" && (
          <form onSubmit={sendTest} className="space-y-2 border-t pt-3">
            <div className="text-sm font-semibold">{t("Send a test SMS")}</div>
            <Field label={t("Phone number")}>
              <Input
                className="h-10"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder="612345678"
              />
            </Field>
            <Field label={t("Message")}>
              <Input
                className="h-10"
                value={testMessage}
                onChange={(e) => setTestMessage(e.target.value)}
                placeholder={t("Test message from {school}", {
                  school: s.school?.name ?? "",
                })}
              />
            </Field>
            <Button type="submit" disabled={busy} className="h-10">
              {busy ? t("Sending…") : t("Send test SMS")}
            </Button>
          </form>
        )}
      </div>
    </Card>
  );
}

/** Phase 14: in-app Backup & Restore. School admin only (the page itself is admin-gated). */
function BackupSettings() {
  const t = useT();
  const [rows, setRows] = useState<BackupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [fileBusy, setFileBusy] = useState(false);
  const [fileError, setFileError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await listBackups());
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Could not load backups."));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createNow() {
    setBusy(true);
    try {
      await createBackup();
      toast.success(t("Backup created."));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Could not create a backup."));
    } finally {
      setBusy(false);
    }
  }

  async function download(row: BackupRow) {
    try {
      const f = await downloadBackup(row.id);
      const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: f.mime }));
      const a = document.createElement("a");
      a.href = url;
      a.download = f.name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Could not download the backup."));
    }
  }

  /** After a restore, drop any unsaved local edits and pull the restored state. */
  async function afterRestore() {
    discardUnsavedChanges();
    await syncNow();
    await load();
  }

  async function confirmRestore(row: BackupRow) {
    setRowBusy(row.id);
    try {
      await restoreBackup(row.id);
      setConfirmId(null);
      toast.success(t("Backup restored. The school data now matches the backup."));
      await afterRestore();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Could not restore this backup."));
    } finally {
      setRowBusy(null);
    }
  }

  async function restoreFromFile(file: File) {
    setFileBusy(true);
    setFileError("");
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        throw new Error(t("The backup file is not valid."));
      }
      if (!parsed || typeof parsed !== "object")
        throw new Error(t("The backup file is not valid."));
      await restoreBackupFile(text);
      toast.success(t("Backup restored. The school data now matches the backup."));
      await afterRestore();
    } catch (e) {
      const message = e instanceof Error ? e.message : t("Could not restore this backup.");
      setFileError(message);
      toast.error(message);
    } finally {
      setFileBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <Card className="lg:col-span-2">
      <CardTitle>{t("Backup & Restore")}</CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        {t(
          "The server automatically takes a backup every hour and before a large deletion. The latest 30 backups are kept; older ones are deleted automatically.",
        )}
      </p>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void createNow()} disabled={busy} className="h-10">
            {busy ? t("Creating backup…") : t("Create backup now")}
          </Button>
          <Button variant="outline" onClick={() => void load()} disabled={loading} className="h-10">
            {t("Refresh")}
          </Button>
        </div>
        {loading ? (
          <p className="text-sm text-muted-foreground">{t("Loading backups…")}</p>
        ) : error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t(
              "No backups yet. The first automatic backup is taken within an hour, or create one now.",
            )}
          </p>
        ) : (
          <ul className="max-h-80 space-y-2 overflow-auto pr-1">
            {rows.map((row) => (
              <li key={row.id} className="rounded-lg border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">
                      {new Date(row.createdAt).toLocaleString()}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {t(backupReasonLabel(row.reason))} · {formatBackupSize(row.sizeBytes)} ·{" "}
                      {t("Version {version}", { version: row.version })}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={() => void download(row)}>
                      {t("Download")}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={rowBusy === row.id}
                      onClick={() => setConfirmId(confirmId === row.id ? null : row.id)}
                    >
                      {t("Restore")}
                    </Button>
                  </div>
                </div>
                {confirmId === row.id && (
                  <div className="mt-3 space-y-2 border-t pt-3">
                    <p className="text-sm font-semibold">{t("Restore this backup?")}</p>
                    <p className="text-sm text-muted-foreground">
                      {t(
                        "Restoring replaces all current data with this backup. A backup of the current data is taken first, so you can undo the restore.",
                      )}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        disabled={rowBusy === row.id}
                        onClick={() => void confirmRestore(row)}
                      >
                        {rowBusy === row.id ? t("Restoring…") : t("Yes, restore this backup")}
                      </Button>
                      <Button variant="outline" onClick={() => setConfirmId(null)}>
                        {t("Cancel")}
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="space-y-2 border-t pt-3">
          <div className="text-sm font-semibold">{t("Restore from a backup file")}</div>
          <p className="text-sm text-muted-foreground">
            {t("Choose a backup file (.json) you downloaded before.")}
          </p>
          {fileError && <p className="text-sm text-destructive">{fileError}</p>}
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void restoreFromFile(file);
            }}
          />
          <Button variant="outline" disabled={fileBusy} onClick={() => fileRef.current?.click()}>
            {fileBusy ? t("Restoring…") : t("Restore from file")}
          </Button>
        </div>
      </div>
    </Card>
  );
}
