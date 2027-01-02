import { createFileRoute, Link } from "@tanstack/react-router";
import { Eye, Pencil, Plus, Printer, Search, Trash2, Users } from "lucide-react";
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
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
import { BulkImportDialog, PromotionDialog } from "@/components/school/BulkRegistration";
import { ExportButtons } from "@/components/school/ExportButtons";
import { SponsorBalances } from "@/components/school/SponsorBalances";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { downloadFile, uploadFile } from "@/lib/backend";
import { studentWarning } from "@/lib/attendance-depth";
import { todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useLanguage, useT } from "@/lib/i18n";
import { isStudentActive } from "@/lib/report-card";
import { deactivateStudentManually, reactivateStudent } from "@/lib/auto-deactivate";
import { compareStudentsByAdmissionNo, issueNumber } from "@/lib/school";
import { update, useAppState, useSession } from "@/lib/store";
import {
  applyXifdiUpdate,
  madrasaScholarshipLabelKey,
  normalizeMadrasaScholarship,
  normalizeOrgType,
  scholarshipsForOrg,
  studentXifdiJuz,
  xifdiBracketForJuz,
  xifdiBracketLabel,
} from "@/lib/madrasa";
import { formatCurrentSurah, surahOptions } from "@/lib/surahs";
import { cn } from "@/lib/utils";
import {
  GENDERS,
  SPONSOR_TYPES,
  type Gender,
  type Scholarship,
  type SponsorType,
  type Student,
} from "@/lib/types";

export const Route = createFileRoute("/_school/registration")({
  head: () => pageHead("Registration", "Register students and sponsors, and view classes."),
  component: RegistrationPage,
});

type Tab = "students" | "sponsors" | "classes" | "balances";

/** Phase 38: auto-deactivated (3 absent weeks) reads "Deactivated". */
function studentStatusLabel(st: Student): string {
  if (isStudentActive(st)) return "Active";
  return st.autoDeactivatedAt ? "Deactivated" : "Inactive";
}

function RegistrationPage() {
  const [tab, setTab] = useState<Tab>("students");
  return (
    <PageShell module="registration" description="Students, sponsors and classes.">
      <SegmentTabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "students", label: "Students" },
          { value: "sponsors", label: "Sponsors" },
          { value: "classes", label: "Classes" },
          { value: "balances", label: "Sponsor Balances" },
        ]}
      />
      {tab === "students" && <StudentsTab />}
      {tab === "sponsors" && <SponsorsTab />}
      {tab === "classes" && <ClassesTab />}
      {tab === "balances" && <SponsorBalances />}
    </PageShell>
  );
}

/* ------------------------------- Students ------------------------------- */

/** Phase 7: cached student photo data URLs, keyed by uploaded-file id. */
const photoCache = new Map<string, string>();

/** Lazily loads a student's photo (if any) as a data URL; cached per file id. */
function useStudentPhoto(photoFileId: string | null | undefined): string | null {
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

function StudentAvatar({ student, size }: { student: Student; size?: string }) {
  const src = useStudentPhoto(student.photoFileId);
  if (!src) return null;
  return (
    <img src={src} alt="" className={cn("shrink-0 rounded-full object-cover", size ?? "size-8")} />
  );
}

type StatusFilter = "all" | "active" | "inactive";

function StudentsTab() {
  const t = useT();
  const s = useAppState();
  const session = useSession();
  const isMadrasa = normalizeOrgType(session?.orgType) === "madrasa";
  const [q, setQ] = useState("");
  const [classId, setClassId] = useState("");
  const [gender, setGender] = useState("");
  const [scholarship, setScholarship] = useState("");
  const [sponsored, setSponsored] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [editing, setEditing] = useState<Student | null>(null);
  const [viewing, setViewing] = useState<Student | null>(null);
  const [open, setOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);

  const className = (id: string) => s.classes.find((c) => c.id === id)?.name ?? "—";
  const sponsorName = (id: string | null) =>
    id ? (s.sponsors.find((x) => x.id === id)?.name ?? "—") : "—";
  const busName = (id: string | null | undefined) => s.buses.find((x) => x.id === id)?.name ?? "—";

  const base = useMemo(() => {
    const term = q.trim().toLowerCase();
    const digits = term.replace(/\D/g, "");
    return s.students
      .filter((st) => {
        if (classId && st.classId !== classId) return false;
        if (gender && st.gender !== gender) return false;
        if (
          scholarship &&
          (isMadrasa ? normalizeMadrasaScholarship(st.scholarship) : st.scholarship) !== scholarship
        )
          return false;
        if (sponsored === "sponsored" && !st.sponsorId) return false;
        if (
          sponsored === "charity" &&
          s.sponsors.find((x) => x.id === st.sponsorId)?.type !== "Charity"
        )
          return false;
        if (sponsored === "boarding" && !st.boarding) return false;
        if (sponsored === "employee" && !st.employeeSponsored) return false;
        if (!term) return true;
        return (
          st.fullName.toLowerCase().includes(term) ||
          st.guardianName.toLowerCase().includes(term) ||
          st.admissionNo.toLowerCase().includes(term) ||
          st.phone.toLowerCase().includes(term) ||
          (digits.length > 0 && st.phone.replace(/\D/g, "").includes(digits))
        );
      })
      .sort(compareStudentsByAdmissionNo);
  }, [s.students, s.sponsors, q, classId, gender, scholarship, sponsored, isMadrasa]);

  const activeCount = base.filter(isStudentActive).length;
  // Phase 38: manual reactivation from the list (clears the auto
  // deactivation; only absence after today can deactivate again).
  function reactivate(st: Student) {
    update((x) => ({
      ...x,
      students: x.students.map((y) => (y.id === st.id ? reactivateStudent(y, todayISO()) : y)),
    }));
    toast.success(t("Student reactivated"));
  }
  const list = useMemo(
    () =>
      statusFilter === "all"
        ? base
        : base.filter((st) =>
            statusFilter === "active" ? isStudentActive(st) : !isStudentActive(st),
          ),
    [base, statusFilter],
  );

  return (
    <Card>
      <CardTitle
        right={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => window.print()}>
              <Printer /> {t("Print")}
            </Button>
            <Button variant="outline" onClick={() => setBulkOpen(true)}>
              {t("Bulk import")}
            </Button>
            <Button variant="outline" onClick={() => setPromoOpen(true)}>
              {t("Promote class")}
            </Button>
            <Button
              onClick={() => {
                if (s.classes.length === 0) {
                  toast.error(
                    t("Create at least one class in Settings before registering a student."),
                  );
                  return;
                }
                setEditing(null);
                setOpen(true);
              }}
            >
              <Plus /> {t("Add student")}
            </Button>
          </div>
        }
      >
        {t("Students ({shown} of {total})", { shown: list.length, total: s.students.length })}
      </CardTitle>
      {s.classes.length === 0 && (
        <p className="mb-3 text-sm text-muted-foreground">
          {t("Add a class in Settings before adding students.")}
        </p>
      )}

      <div className="mb-4">
        <SegmentTabs
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "all", label: `${t("All")} (${base.length})` },
            { value: "active", label: `${t("Active")} (${activeCount})` },
            { value: "inactive", label: `${t("Inactive")} (${base.length - activeCount})` },
          ]}
        />
      </div>

      <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative sm:col-span-2 lg:col-span-1">
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-10 ps-9"
            placeholder={t("Search name, guardian or phone")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <NativeSelect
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
        <NativeSelect
          value={gender}
          onChange={(e) => setGender(e.target.value)}
          aria-label={t("Filter by gender")}
        >
          <option value="">{t("All genders")}</option>
          {GENDERS.map((g) => (
            <option key={g} value={g}>
              {t(g)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          value={scholarship}
          onChange={(e) => setScholarship(e.target.value)}
          aria-label={t("Filter by scholarship")}
        >
          <option value="">{t("All scholarships")}</option>
          {scholarshipsForOrg(isMadrasa ? "madrasa" : "school").map((g) => (
            <option key={g} value={g}>
              {isMadrasa ? t(madrasaScholarshipLabelKey(g)) : t(g)}
            </option>
          ))}
        </NativeSelect>
        <NativeSelect
          value={sponsored}
          onChange={(e) => setSponsored(e.target.value)}
          aria-label={t("Filter by sponsorship")}
        >
          <option value="">{t("All students")}</option>
          <option value="sponsored">{t("Sponsored")}</option>
          <option value="charity">{t("Charity sponsored")}</option>
          {!isMadrasa && <option value="boarding">{t("Boarding")}</option>}
          {!isMadrasa && <option value="employee">{t("Employee sponsored")}</option>}
        </NativeSelect>
      </div>

      {list.length === 0 ? (
        <EmptyState>{t("No students match.")}</EmptyState>
      ) : (
        <>
          <ul className="divide-y sm:hidden">
            {list.map((st) => (
              <li key={st.id} className="flex items-start justify-between gap-2 py-3">
                <div className="flex min-w-0 items-start gap-2">
                  <StudentAvatar student={st} />
                  <div className="min-w-0">
                    <div className="font-bold">{st.fullName}</div>
                    <div className="text-xs text-muted-foreground">
                      {st.admissionNo} · {className(st.classId)} · {t(st.gender)} ·{" "}
                      {t("Scholarship:")}{" "}
                      {isMadrasa
                        ? t(madrasaScholarshipLabelKey(st.scholarship))
                        : t(st.scholarship)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {st.guardianName} · {st.phone}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {!isMadrasa && (
                        <>
                          {t("Bus")}: {busName(st.busId)} · {t("Address")}: {st.address || "—"}{" "}
                          ·{" "}
                        </>
                      )}
                      {t(studentStatusLabel(st))}
                    </div>
                  </div>
                </div>
                <RowActions
                  onView={() => setViewing(st)}
                  onEdit={() => {
                    setEditing(st);
                    setOpen(true);
                  }}
                  {...(!isStudentActive(st) ? { onReactivate: () => reactivate(st) } : {})}
                />
              </li>
            ))}
          </ul>
          <div className="mb-3 flex justify-end">
            <ExportButtons
              filename="students"
              title={t("Students")}
              columns={[
                "Admission No",
                "Name",
                "Gender",
                "Class",
                "Scholarship",
                "Sponsor",
                "Guardian",
                "Phone",
                ...(isMadrasa ? [] : ["Bus"]),
              ]}
              rows={list.map((st) => [
                st.admissionNo,
                st.fullName,
                t(st.gender),
                className(st.classId),
                isMadrasa ? t(madrasaScholarshipLabelKey(st.scholarship)) : t(st.scholarship),
                sponsorName(st.sponsorId),
                st.guardianName,
                st.phone,
                ...(isMadrasa ? [] : [busName(st.busId)]),
              ])}
            />
          </div>
          <div className="hidden sm:block">
            <TableWrap>
              <thead>
                <tr>
                  <th>{t("No.")}</th>
                  <th>{t("Name")}</th>
                  <th>{t("Gender")}</th>
                  <th>{t("Class")}</th>
                  <th>{t("Scholarship")}</th>
                  <th>{t("Sponsor")}</th>
                  <th>{t("Guardian")}</th>
                  <th>{t("Phone")}</th>
                  {!isMadrasa && <th>{t("Bus")}</th>}
                  {!isMadrasa && <th>{t("Address")}</th>}
                  <th>{t("Status")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((st) => (
                  <tr key={st.id}>
                    <td className="text-muted-foreground">{st.admissionNo}</td>
                    <td className="font-semibold">
                      <span className="flex items-center gap-2">
                        <StudentAvatar student={st} />
                        <span>
                          {st.fullName}
                          {(() => {
                            const w = studentWarning(s, st.id);
                            return w ? (
                              <span
                                className="ms-2 inline-block rounded-full bg-warning/20 px-2 py-0.5 text-xs font-bold text-warning-foreground"
                                title={w.detail}
                              >
                                ⚠️ {t("Warning")}
                              </span>
                            ) : null;
                          })()}
                        </span>
                      </span>
                    </td>
                    <td>{t(st.gender)}</td>
                    <td>{className(st.classId)}</td>
                    <td>
                      {isMadrasa
                        ? t(madrasaScholarshipLabelKey(st.scholarship))
                        : t(st.scholarship)}
                    </td>
                    <td>{sponsorName(st.sponsorId)}</td>
                    <td>{st.guardianName}</td>
                    <td className="whitespace-nowrap">{st.phone}</td>
                    {!isMadrasa && <td>{busName(st.busId)}</td>}
                    {!isMadrasa && <td>{st.address || "—"}</td>}
                    <td>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                          isStudentActive(st)
                            ? "bg-success/15 text-success"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {t(studentStatusLabel(st))}
                      </span>
                    </td>
                    <td>
                      <RowActions
                        onView={() => setViewing(st)}
                        onEdit={() => {
                          setEditing(st);
                          setOpen(true);
                        }}
                        {...(!isStudentActive(st) ? { onReactivate: () => reactivate(st) } : {})}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </div>
        </>
      )}

      <BulkImportDialog open={bulkOpen} onClose={() => setBulkOpen(false)} />
      <PromotionDialog open={promoOpen} onClose={() => setPromoOpen(false)} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? t("Edit student") : t("Add student")}</DialogTitle>
          </DialogHeader>
          <StudentForm key={editing?.id ?? "new"} student={editing} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{viewing?.fullName}</DialogTitle>
          </DialogHeader>
          {viewing &&
            (() => {
              // Re-read the student from live state so photo/deactivate updates
              // show immediately inside the open dialog.
              const live = s.students.find((st) => st.id === viewing.id) ?? viewing;
              return (
                <StudentDetail
                  student={live}
                  onClose={() => setViewing(null)}
                  onEdit={() => {
                    setEditing(live);
                    setViewing(null);
                    setOpen(true);
                  }}
                />
              );
            })()}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function RowActions({
  onView,
  onEdit,
  onReactivate,
}: {
  onView: () => void;
  onEdit: () => void;
  /** Phase 38: shown for deactivated/inactive students. */
  onReactivate?: () => void;
}) {
  const t = useT();
  return (
    <div className="flex shrink-0 gap-1">
      {onReactivate && (
        <Button size="sm" variant="outline" onClick={onReactivate}>
          {t("Reactivate")}
        </Button>
      )}
      <Button size="icon" variant="ghost" aria-label={t("View")} onClick={onView}>
        <Eye />
      </Button>
      <Button size="icon" variant="ghost" aria-label={t("Edit")} onClick={onEdit}>
        <Pencil />
      </Button>
    </div>
  );
}

/** Phase 7: full student detail with photo upload and activate/deactivate. */
function StudentDetail({
  student,
  onClose,
  onEdit,
}: {
  student: Student;
  onClose: () => void;
  onEdit: () => void;
}) {
  const t = useT();
  const s = useAppState();
  const session = useSession();
  const { lang } = useLanguage();
  const isMadrasa = normalizeOrgType(session?.orgType) === "madrasa";
  const [uploading, setUploading] = useState(false);
  const photoSrc = useStudentPhoto(student.photoFileId);
  const active = isStudentActive(student);
  const className = s.classes.find((c) => c.id === student.classId)?.name ?? "—";
  const sponsorName = student.sponsorId
    ? (s.sponsors.find((x) => x.id === student.sponsorId)?.name ?? "—")
    : "—";
  const busName = s.buses.find((x) => x.id === student.busId)?.name ?? "—";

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
        studentId: student.id,
      });
      update((x) => ({
        ...x,
        students: x.students.map((y) => (y.id === student.id ? { ...y, photoFileId: row.id } : y)),
      }));
      toast.success(t("Photo uploaded"));
    } catch {
      toast.error(t("Could not upload the photo."));
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  function toggleActive() {
    update((x) => ({
      ...x,
      students: x.students.map((y) =>
        y.id === student.id
          ? active
            ? deactivateStudentManually(y)
            : reactivateStudent(y, todayISO())
          : y,
      ),
    }));
    toast.success(active ? t("Student deactivated") : t("Student reactivated"));
  }

  const rows: [string, string][] = [
    [t("Admission number"), student.admissionNo],
    [t("Full name"), student.fullName],
    [t("Gender"), t(student.gender)],
    [t("Class"), className],
    [
      t("Scholarship"),
      isMadrasa ? t(madrasaScholarshipLabelKey(student.scholarship)) : t(student.scholarship),
    ],
    [t("Sponsor"), sponsorName],
    [t("Guardian name"), student.guardianName],
    [t("Phone"), student.phone],
    // Phase 37: school-only rows stay out of the madrasa detail.
    ...(isMadrasa
      ? []
      : ([
          [t("Address"), student.address || "—"],
          [t("Bus"), busName],
          [t("Boarding"), student.boarding ? t("Yes") : t("No")],
          [t("Employee sponsored"), student.employeeSponsored ? t("Yes") : t("No")],
        ] as [string, string][])),
    [t("Status"), t(studentStatusLabel(student))],
    ...(isMadrasa
      ? ([
          [t("Current surah"), formatCurrentSurah(student.currentSurah) || "—"],
          [
            t("Juz memorised (xifdi)"),
            `${t("{juz} of 30 juz", { juz: studentXifdiJuz(student, s.xifdiRecords) })} · ${xifdiBracketLabel(xifdiBracketForJuz(studentXifdiJuz(student, s.xifdiRecords)), lang)}`,
          ],
        ] as [string, string][])
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-4">
        {photoSrc ? (
          <img
            src={photoSrc}
            alt={student.fullName}
            className="size-24 shrink-0 rounded-xl object-cover"
          />
        ) : (
          <div className="grid size-24 shrink-0 place-items-center rounded-xl bg-muted text-2xl font-extrabold text-muted-foreground">
            {student.fullName.charAt(0)}
          </div>
        )}
        <div className="min-w-0">
          <div className="font-bold">{student.fullName}</div>
          <div className="text-sm text-muted-foreground">
            {student.admissionNo} · {className}
          </div>
          <label className="mt-2 inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm font-semibold hover:bg-accent">
            <input
              type="file"
              accept="image/*"
              className="hidden"
              disabled={uploading}
              onChange={(e) => void onPhotoPicked(e)}
            />
            {uploading ? t("Uploading…") : t("Upload photo")}
          </label>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onEdit}>
          <Pencil /> {t("Edit")}
        </Button>
        <Button variant={active ? "outline" : "default"} onClick={toggleActive}>
          {active ? t("Deactivate") : t("Reactivate")}
        </Button>
        <Button variant="outline" onClick={onClose}>
          {t("Close")}
        </Button>
      </div>
    </div>
  );
}

function StudentForm({ student, onDone }: { student: Student | null; onDone: () => void }) {
  const t = useT();
  const s = useAppState();
  const session = useSession();
  const isMadrasa = normalizeOrgType(session?.orgType) === "madrasa";
  const [f, setF] = useState({
    fullName: student?.fullName ?? "",
    gender: (student?.gender ?? "Male") as Gender,
    classId: student?.classId ?? s.classes[0]?.id ?? "",
    // Phase 37: a madrasa has 3 options; legacy "Free" (100%) opens as
    // "Full" (also 100%), so saving never changes the amount.
    scholarship: (isMadrasa
      ? normalizeMadrasaScholarship(student?.scholarship ?? "None")
      : (student?.scholarship ?? "None")) as Scholarship,
    sponsorId: student?.sponsorId ?? "",
    busId: student?.busId ?? "",
    boarding: student?.boarding ?? false,
    employeeSponsored: student?.employeeSponsored ?? false,
    guardianName: student?.guardianName ?? "",
    phone: student?.phone ?? "",
    address: student?.address ?? "",
    // Phase 36: preselect the surah a legacy free-text value refers to.
    currentSurah: formatCurrentSurah(student?.currentSurah),
    xifdiJuz: String(student ? studentXifdiJuz(student, s.xifdiRecords) : 0),
  });
  const [error, setError] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const warning = student ? studentWarning(s, student.id) : null;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.fullName.trim() || !f.classId || !f.guardianName.trim() || !f.phone.trim()) {
      setError(t("Full name, class, guardian name and phone are required."));
      return;
    }
    const xifdiJuz = Number(f.xifdiJuz);
    if (isMadrasa && (!Number.isInteger(xifdiJuz) || xifdiJuz < 0 || xifdiJuz > 30)) {
      setError(t("Enter a whole number from 0 to 30 for the memorised juz."));
      return;
    }
    const data = {
      fullName: f.fullName.trim(),
      gender: f.gender,
      classId: f.classId,
      scholarship: f.scholarship,
      sponsorId: f.sponsorId || null,
      busId: f.busId || null,
      boarding: f.boarding,
      employeeSponsored: f.employeeSponsored,
      guardianName: f.guardianName.trim(),
      phone: f.phone.trim(),
      // Madrasa form has no address (Phase 33); keep any old value.
      address: isMadrasa ? (student?.address ?? "") : f.address.trim(),
      currentSurah: f.currentSurah.trim(),
      // Phase 35 madrasa xifdi starting value; a school keeps any old value.
      ...(isMadrasa
        ? { xifdiJuz }
        : student?.xifdiJuz !== undefined
          ? { xifdiJuz: student.xifdiJuz }
          : {}),
    };
    if (student) {
      const juzChanged = isMadrasa && xifdiJuz !== studentXifdiJuz(student, s.xifdiRecords);
      update((x) => ({
        ...x,
        students: x.students.map((y) => (y.id === student.id ? { ...y, ...data } : y)),
        xifdiRecords: juzChanged
          ? applyXifdiUpdate(x.xifdiRecords, {
              id: uid(),
              student: { id: student.id, classId: f.classId },
              juz: xifdiJuz,
              date: todayISO(),
              createdAt: new Date().toISOString(),
            })
          : x.xifdiRecords,
      }));
      toast.success(t("Student updated"));
    } else {
      update((x) => {
        const issued = issueNumber(
          x.counters,
          "S",
          x.students.map((y) => y.admissionNo),
          3,
        );
        return {
          ...x,
          counters: issued.counters,
          students: [
            ...x.students,
            { id: uid(), admissionNo: issued.number, createdAt: new Date().toISOString(), ...data },
          ],
        };
      });
      toast.success(t("Student added"));
    }
    onDone();
  }

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      {warning && (
        <div className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm sm:col-span-2">
          <span className="font-bold">⚠️ {t("Attendance warning")}: </span>
          {warning.detail}
        </div>
      )}
      <Field label="Full name" required className="sm:col-span-2">
        <Input
          className="h-10"
          value={f.fullName}
          onChange={(e) => set("fullName", e.target.value)}
        />
      </Field>
      <Field label="Gender" required>
        <NativeSelect value={f.gender} onChange={(e) => set("gender", e.target.value as Gender)}>
          {GENDERS.map((g) => (
            <option key={g} value={g}>
              {t(g)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Class" required>
        <NativeSelect value={f.classId} onChange={(e) => set("classId", e.target.value)}>
          {s.classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Scholarship">
        <NativeSelect
          value={f.scholarship}
          onChange={(e) => set("scholarship", e.target.value as Scholarship)}
        >
          {scholarshipsForOrg(isMadrasa ? "madrasa" : "school").map((g) => (
            <option key={g} value={g}>
              {isMadrasa ? t(madrasaScholarshipLabelKey(g)) : t(g)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field label="Sponsor">
        <NativeSelect value={f.sponsorId} onChange={(e) => set("sponsorId", e.target.value)}>
          <option value="">{t("No sponsor")}</option>
          {s.sponsors.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {!isMadrasa && (
        <Field label="Bus">
          <NativeSelect value={f.busId} onChange={(e) => set("busId", e.target.value)}>
            <option value="">{t("No bus")}</option>
            {s.buses.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} — {b.route}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      {!isMadrasa && (
        <div className="flex flex-wrap gap-4 sm:col-span-2">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4"
              checked={f.boarding}
              onChange={(e) => set("boarding", e.target.checked)}
            />
            {t("Boarding")}
          </label>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4"
              checked={f.employeeSponsored}
              onChange={(e) => set("employeeSponsored", e.target.checked)}
            />
            {t("Employee sponsored")}
          </label>
        </div>
      )}
      <Field label="Guardian name" required>
        <Input
          className="h-10"
          value={f.guardianName}
          onChange={(e) => set("guardianName", e.target.value)}
        />
      </Field>
      <Field label="Phone" required>
        <Input
          className="h-10"
          type="tel"
          inputMode="tel"
          value={f.phone}
          onChange={(e) => set("phone", e.target.value)}
        />
      </Field>
      {isMadrasa ? (
        <>
          <Field label={t("Current surah")}>
            <NativeSelect
              value={f.currentSurah}
              onChange={(e) => set("currentSurah", e.target.value)}
            >
              <option value="">{t("Select surah")}</option>
              {surahOptions(f.currentSurah).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Juz memorised (xifdi)")}>
            <Input
              className="h-10"
              type="number"
              min={0}
              max={30}
              step={1}
              inputMode="numeric"
              value={f.xifdiJuz}
              onChange={(e) => set("xifdiJuz", e.target.value)}
              placeholder={t("Juz memorised, 0 to 30")}
            />
          </Field>
        </>
      ) : (
        <Field label="Address" className="sm:col-span-2">
          <Input
            className="h-10"
            value={f.address}
            onChange={(e) => set("address", e.target.value)}
          />
        </Field>
      )}
      {error && <p className="text-sm font-semibold text-destructive sm:col-span-2">{error}</p>}
      {student &&
        s.attendanceCases.filter((c) => c.studentId === student.id && c.status === "open").length >
          0 && (
          <div className="sm:col-span-2">
            <div className="mb-1 text-sm font-semibold">{t("Open cases")}</div>
            <ul className="space-y-1 rounded-lg border p-3 text-sm">
              {s.attendanceCases
                .filter((c) => c.studentId === student.id && c.status === "open")
                .map((c) => (
                  <li key={c.id}>
                    {c.title} — {t(c.kind)}
                  </li>
                ))}
            </ul>
          </div>
        )}
      {student && student.history && student.history.length > 0 && (
        <div className="sm:col-span-2">
          <div className="mb-1 text-sm font-semibold">{t("History")}</div>
          <ul className="space-y-1 rounded-lg border p-3 text-sm">
            {student.history.map((h, i) => (
              <li key={i}>
                {h.date} — {h.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button type="button" variant="outline" onClick={onDone}>
          {t("Cancel")}
        </Button>
        <Button type="submit">{student ? t("Save changes") : t("Add student")}</Button>
      </div>
    </form>
  );
}

/* ------------------------------- Sponsors ------------------------------- */

function SponsorsTab() {
  const t = useT();
  const s = useAppState();
  const session = useSession();
  const isMadrasa = normalizeOrgType(session?.orgType) === "madrasa";
  const [name, setName] = useState("");
  const [type, setType] = useState<SponsorType>("Charity");
  const [phone, setPhone] = useState("");
  const [viewId, setViewId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const sponsors = s.sponsors.filter((sp) => {
    const term = q.trim().toLowerCase();
    if (!term) return true;
    return (
      sp.name.toLowerCase().includes(term) ||
      sp.phone.toLowerCase().includes(term) ||
      sp.type.toLowerCase().includes(term)
    );
  });
  const viewing = s.sponsors.find((x) => x.id === viewId) ?? null;
  const sponsored = viewing ? s.students.filter((st) => st.sponsorId === viewing.id) : [];

  function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !phone.trim()) {
      toast.error(t("Sponsor name and phone are required."));
      return;
    }
    update((x) => ({
      ...x,
      sponsors: [
        ...x.sponsors,
        {
          id: uid(),
          name: name.trim(),
          type,
          phone: phone.trim(),
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    setName("");
    setPhone("");
    toast.success(t("Sponsor added"));
  }

  function remove(id: string) {
    const count = s.students.filter((st) => st.sponsorId === id).length;
    if (count > 0) {
      toast.error(
        t(
          "This sponsor supports {count} student(s). Remove the sponsor from those students first.",
          { count },
        ),
      );
      return;
    }
    if (!window.confirm(t("Delete this sponsor?"))) return;
    update((x) => ({ ...x, sponsors: x.sponsors.filter((y) => y.id !== id) }));
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_2fr]">
      <Card>
        <CardTitle>{t("Add sponsor")}</CardTitle>
        <form onSubmit={add} className="space-y-3">
          <Field label="Name" required>
            <Input className="h-10" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Type" required>
            <NativeSelect value={type} onChange={(e) => setType(e.target.value as SponsorType)}>
              {SPONSOR_TYPES.map((ty) => (
                <option key={ty} value={ty}>
                  {t(ty)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Phone" required>
            <Input
              className="h-10"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>
          <Button type="submit" className="w-full">
            <Plus /> Add sponsor
          </Button>
        </form>
      </Card>
      <Card>
        <CardTitle>{t("Sponsors ({count})", { count: s.sponsors.length })}</CardTitle>
        <div className="relative mb-3">
          <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-10 ps-9"
            placeholder={t("Search sponsor name or phone")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {sponsors.length === 0 ? (
          <EmptyState>
            {s.sponsors.length === 0 ? t("No sponsors yet.") : t("No sponsors match your search.")}
          </EmptyState>
        ) : (
          <ul className="divide-y">
            {sponsors.map((sp) => {
              const n = s.students.filter((st) => st.sponsorId === sp.id).length;
              return (
                <li key={sp.id} className="flex items-center justify-between gap-2 py-3">
                  <div className="min-w-0">
                    <div className="font-bold">{sp.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {t(sp.type)} · {sp.phone} · {t("{count} student(s)", { count: n })}
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button size="sm" variant="outline" onClick={() => setViewId(sp.id)}>
                      {t("View")}
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={t("Delete")}
                      className="text-destructive"
                      onClick={() => remove(sp.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{viewing?.name}</DialogTitle>
          </DialogHeader>
          {viewing && (
            <div className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="text-xs text-muted-foreground">{t("Type")}</div>
                  {t(viewing.type)}
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">{t("Phone")}</div>
                  {viewing.phone}
                </div>
              </div>
              <div>
                <div className="mb-1 font-bold">
                  {t("Sponsored students ({count})", { count: sponsored.length })}
                </div>
                {sponsored.length === 0 ? (
                  <p className="text-muted-foreground">
                    {t("None yet. Assign this sponsor when adding or editing a student.")}
                  </p>
                ) : (
                  <ul className="divide-y rounded-lg border">
                    {sponsored.map((st) => (
                      <li key={st.id} className="px-3 py-2">
                        {st.fullName}{" "}
                        <span className="text-muted-foreground">
                          · {s.classes.find((c) => c.id === st.classId)?.name} ·{" "}
                          {isMadrasa
                            ? t(madrasaScholarshipLabelKey(st.scholarship))
                            : t(st.scholarship)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* -------------------------------- Classes ------------------------------- */

function ClassesTab() {
  const t = useT();
  const s = useAppState();
  return (
    <Card>
      <CardTitle
        right={
          <Link to="/settings" className="text-sm font-semibold text-primary">
            {t("Manage classes")}
          </Link>
        }
      >
        {t("Classes ({count})", { count: s.classes.length })}
      </CardTitle>
      {s.classes.length === 0 ? (
        <EmptyState>{t("No classes yet. Add them in Settings.")}</EmptyState>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          {s.classes.map((c) => {
            const list = s.students.filter((st) => st.classId === c.id);
            const m = list.filter((x) => x.gender === "Male").length;
            return (
              <div key={c.id} className="rounded-xl border p-4">
                <div className="flex items-center gap-2 font-bold">
                  <Users className="size-4 text-primary" /> {c.name}
                </div>
                <div className="mt-2 text-3xl font-extrabold">{list.length}</div>
                <div className="text-xs text-muted-foreground">
                  {t("{count} students · {male} male · {female} female", {
                    count: list.length,
                    male: m,
                    female: list.length - m,
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
