import { createFileRoute, Link } from "@tanstack/react-router";
import {
  BookOpen,
  CalendarCheck,
  GraduationCap,
  GripVertical,
  Hourglass,
  Plus,
  Printer,
  School,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { useMemo, useState, type DragEvent, type ReactNode } from "react";
import { toast } from "sonner";

import {
  Card,
  EmptyState,
  Field,
  NativeSelect,
  PageShell,
  SampleNotice,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useT } from "@/lib/i18n";
import { isTeacherEmployee } from "@/lib/school";
import { update, useAppState, useSession } from "@/lib/store";
import {
  busyTeachers,
  DAYS,
  entriesInScope,
  generateTimetable,
  hiddenEntryCount,
  lessonAt,
  planMove,
  planRemove,
  planSave,
  SCHEDULE,
  subjectTone,
  TERMS,
  timetableStats,
  type Conflict,
  type SlotRef,
} from "@/lib/timetable";
import type { TimetableEntry } from "@/lib/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_school/timetable")({
  head: () =>
    pageHead("Timetable", "Build and manage the weekly class timetable by academic year and term."),
  component: TimetablePage,
});

interface Target {
  slot: SlotRef;
  entry?: TimetableEntry;
}

function academicYearOptions(current: string, used: string[]): string[] {
  const year = Number(todayISO().slice(0, 4));
  const generated = [-1, 0, 1].map((d) => `${year + d}/${year + d + 1}`);
  return [...new Set([current, ...used, ...generated].filter(Boolean))].sort();
}

function TimetablePage() {
  const t = useT();
  const s = useAppState();
  const session = useSession();
  const canEdit = session?.role === "school_admin";

  const [classId, setClassId] = useState(s.classes[0]?.id ?? "");
  const [academicYear, setAcademicYear] = useState(s.academicYear || "2026/2027");
  const [term, setTerm] = useState<string>(TERMS[0]);
  const [teacherFilter, setTeacherFilter] = useState("all");
  const [mobileDay, setMobileDay] = useState<string>(DAYS[0]);
  const [target, setTarget] = useState<Target | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);

  const activeClassId = s.classes.some((c) => c.id === classId)
    ? classId
    : (s.classes[0]?.id ?? "");
  const className = s.classes.find((c) => c.id === activeClassId)?.name ?? "";
  const scope = useMemo(() => ({ academicYear, term }), [academicYear, term]);
  const teachers = useMemo(() => s.employees.filter(isTeacherEmployee), [s.employees]);
  const years = useMemo(
    () =>
      academicYearOptions(
        s.academicYear,
        s.timetable.map((e) => e.academicYear),
      ),
    [s.academicYear, s.timetable],
  );
  const stats = useMemo(
    () =>
      timetableStats({
        classCount: s.classes.length,
        teacherCount: teachers.length,
        all: s.timetable,
        scope,
        classId: activeClassId,
      }),
    [s.classes.length, teachers.length, s.timetable, scope, activeClassId],
  );
  const hidden = hiddenEntryCount(s.timetable, scope);
  const visibleEntries = useMemo(
    () => entriesInScope(s.timetable, scope).filter((e) => e.classId === activeClassId),
    [s.timetable, scope, activeClassId],
  );
  const usedSubjectIds = [...new Set(visibleEntries.map((e) => e.subjectId))];

  const teacherName = (id: string) =>
    !id ? "—" : (s.employees.find((e) => e.id === id)?.fullName ?? "Teacher removed");
  const classNameOf = (id: string) => s.classes.find((c) => c.id === id)?.name ?? "another class";

  function describe(conflict: Conflict): string {
    const e = conflict.entry;
    const where = `${classNameOf(e.classId)} on ${e.day}, period ${e.period}`;
    return conflict.kind === "teacher"
      ? `${teacherName(e.teacherId)} already teaches ${where}.`
      : `Room ${e.room} is already used by ${where}.`;
  }

  function move(id: string, slot: SlotRef) {
    const result = planMove(s.timetable, id, slot);
    if (!result.ok) {
      toast.error(
        result.reason === "conflict"
          ? `${result.subject === "swapped" ? "The lesson in that slot cannot move here: " : "Cannot move: "}${describe(result.conflict)}`
          : result.message,
      );
      return;
    }
    if (!result.changed) return;
    update((x) => {
      const again = planMove(x.timetable, id, slot);
      return again.ok ? { ...x, timetable: again.next } : x;
    });
    toast.success("Lesson moved");
  }

  function onDropAt(e: DragEvent, slot: SlotRef) {
    e.preventDefault();
    setOverKey(null);
    const id = dragId ?? e.dataTransfer.getData("text/plain");
    setDragId(null);
    if (id && canEdit) move(id, slot);
  }

  function openSlot(slot: SlotRef, entry?: TimetableEntry) {
    if (!canEdit) return;
    if (pickedId) {
      // Tap-to-move (touch screens): the lesson was picked up, now choose where it goes.
      const id = pickedId;
      setPickedId(null);
      if (entry?.id !== id) move(id, slot);
      return;
    }
    setTarget(entry ? { slot, entry } : { slot });
  }

  function removeLesson(entry: TimetableEntry) {
    if (!window.confirm("Remove this lesson from the timetable?")) return;
    update((x) => ({ ...x, timetable: planRemove(x.timetable, entry.id) }));
    setTarget(null);
    toast.success("Lesson removed");
  }

  function autoGenerate() {
    if (!canEdit) return;
    if (s.subjects.length === 0 || s.classes.length === 0) {
      toast.error(t("Add classes and subjects in Settings first."));
      return;
    }
    if (
      !window.confirm(
        t(
          "Auto-generate the timetable for {year} · {term}? This replaces the current timetable for all classes in this year and term. Lessons in other years or terms are kept. You can still edit any generated lesson afterwards.",
          { year: academicYear, term },
        ),
      )
    )
      return;
    update((x) => {
      const generated = generateTimetable(x, scope);
      const kept = x.timetable.filter(
        (e) => !(e.academicYear === scope.academicYear && e.term === scope.term),
      );
      return { ...x, timetable: [...kept, ...generated] };
    });
    toast.success(t("Timetable auto-generated"));
  }

  const cell = (day: string, period: number) => {
    const slot = { day, period };
    const entry = lessonAt(s.timetable, scope, activeClassId, slot);
    const key = `${day}-${period}`;
    return (
      <SlotCell
        key={key}
        entry={entry}
        canEdit={canEdit}
        picked={!!entry && entry.id === pickedId}
        pickingMode={!!pickedId}
        over={overKey === key}
        dimmed={!!entry && teacherFilter !== "all" && entry.teacherId !== teacherFilter}
        subjectName={s.subjects.find((x) => x.id === entry?.subjectId)?.name ?? "Subject removed"}
        teacher={entry ? teacherName(entry.teacherId) : ""}
        tone={entry ? subjectTone(s.subjects, entry.subjectId) : undefined}
        onOpen={() => openSlot(slot, entry)}
        onPick={() => entry && setPickedId(pickedId === entry.id ? null : entry.id)}
        onDragStart={(e) => {
          if (!entry) return;
          e.dataTransfer.setData("text/plain", entry.id);
          e.dataTransfer.effectAllowed = "move";
          setDragId(entry.id);
        }}
        onDragEnd={() => {
          setDragId(null);
          setOverKey(null);
        }}
        onDragOver={(e) => {
          if (!dragId || !canEdit) return;
          e.preventDefault();
          if (overKey !== key) setOverKey(key);
        }}
        onDragLeave={() => setOverKey((k) => (k === key ? null : k))}
        onDrop={(e) => onDropAt(e, slot)}
      />
    );
  };

  const noClasses = s.classes.length === 0;

  return (
    <PageShell
      module="timetable"
      description="Plan each class's week: pick the class, year and term, then add or drag lessons."
    >
      <SampleNotice />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Timetable summary">
        <StatCard icon={<School />} label="Total Classes" value={stats.totalClasses} />
        <StatCard icon={<Users />} label="Total Teachers" value={stats.totalTeachers} />
        <StatCard
          icon={<BookOpen />}
          label="Weekly Lessons"
          value={stats.weeklyLessons}
          hint={className ? `${stats.classLessons} for ${className}` : undefined}
        />
        <StatCard
          icon={<Hourglass />}
          label="Free Periods"
          value={stats.freePeriods}
          hint={className ? `${className} this week` : undefined}
        />
      </section>

      <Card className="rounded-2xl">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Class">
            <NativeSelect value={activeClassId} onChange={(e) => setClassId(e.target.value)}>
              {noClasses && <option value="">No classes yet</option>}
              {s.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Academic year">
            <NativeSelect value={academicYear} onChange={(e) => setAcademicYear(e.target.value)}>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Term">
            <NativeSelect value={term} onChange={(e) => setTerm(e.target.value)}>
              {TERMS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Highlight teacher">
            <NativeSelect value={teacherFilter} onChange={(e) => setTeacherFilter(e.target.value)}>
              <option value="all">All teachers</option>
              {teachers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.fullName}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      </Card>

      {canEdit && (s.subjects.length === 0 || teachers.length === 0) && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {s.subjects.length === 0 && (
            <>
              Add subjects in{" "}
              <Link to="/settings" className="font-semibold underline">
                Settings
              </Link>
              .{" "}
            </>
          )}
          {teachers.length === 0 && (
            <>
              Add staff whose role contains “Teacher” in{" "}
              <Link to="/hr" className="font-semibold underline">
                HR
              </Link>{" "}
              to assign them to lessons.
            </>
          )}
        </p>
      )}

      {pickedId && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm text-emerald-900">
          <span>Lesson picked up. Tap the slot where it should go.</span>
          <Button size="sm" variant="outline" onClick={() => setPickedId(null)}>
            Cancel
          </Button>
        </div>
      )}

      <Card className="rounded-2xl">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold">
            <CalendarCheck className="size-5 text-emerald-600" />
            {className || "Choose a class"} · {academicYear} · {term}
          </h2>
          <div className="no-print flex flex-wrap items-center gap-2">
            {canEdit && (
              <Button size="sm" variant="outline" onClick={autoGenerate}>
                <Sparkles /> {t("Auto-generate")}
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer /> {t("Print")}
            </Button>
            {canEdit && (
              <p className="hidden text-xs text-muted-foreground md:block">
                Drag a lesson to move it (dropping on another lesson swaps them). Click a slot to
                add or edit.
              </p>
            )}
          </div>
        </div>

        {noClasses ? (
          <EmptyState>
            Add a class in{" "}
            <Link to="/settings" className="font-semibold text-primary underline">
              Settings
            </Link>{" "}
            before creating a timetable.
          </EmptyState>
        ) : (
          <>
            {/* Desktop and tablet: the full week */}
            <div className="hidden overflow-x-auto md:block">
              <div className="grid min-w-[820px] grid-cols-[104px_repeat(5,minmax(0,1fr))] gap-2">
                <div />
                {DAYS.map((d) => (
                  <div
                    key={d}
                    className="rounded-xl bg-emerald-600 px-3 py-2 text-center text-sm font-bold text-white"
                  >
                    {d}
                  </div>
                ))}
                {SCHEDULE.map((row) =>
                  row.kind === "break" ? (
                    <BreakRow key="break" label={row.label} start={row.start} end={row.end} wide />
                  ) : (
                    <PeriodRow key={row.period} period={row.period} start={row.start} end={row.end}>
                      {DAYS.map((d) => cell(d, row.period))}
                    </PeriodRow>
                  ),
                )}
              </div>
            </div>

            {/* Phones: one day at a time */}
            <div className="md:hidden">
              <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1" role="tablist">
                {DAYS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="tab"
                    aria-selected={mobileDay === d}
                    onClick={() => setMobileDay(d)}
                    className={cn(
                      "shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors",
                      mobileDay === d
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-border bg-white hover:bg-emerald-50",
                    )}
                  >
                    {d}
                  </button>
                ))}
              </div>
              <div className="space-y-2">
                {SCHEDULE.map((row) =>
                  row.kind === "break" ? (
                    <BreakRow key="break" label={row.label} start={row.start} end={row.end} />
                  ) : (
                    <div key={row.period} className="grid grid-cols-[84px_1fr] items-stretch gap-2">
                      <TimeCell period={row.period} start={row.start} end={row.end} />
                      {cell(mobileDay, row.period)}
                    </div>
                  ),
                )}
              </div>
            </div>

            {usedSubjectIds.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 border-t pt-3 text-xs">
                {usedSubjectIds.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1.5">
                    <span
                      className={cn("size-2.5 rounded-full", subjectTone(s.subjects, id).dot)}
                    />
                    {s.subjects.find((x) => x.id === id)?.name ?? "Subject removed"}
                  </span>
                ))}
              </div>
            )}
          </>
        )}
      </Card>

      {hidden > 0 && (
        <p className="text-xs text-muted-foreground">
          {hidden} older lesson{hidden === 1 ? "" : "s"} for this year and term (Thursday, Friday or
          periods outside the current schedule) {hidden === 1 ? "is" : "are"} kept but not shown.
        </p>
      )}

      {target && (
        <LessonDialog
          key={`${target.slot.day}-${target.slot.period}-${target.entry?.id ?? "new"}`}
          target={target}
          classId={activeClassId}
          className={className}
          scope={scope}
          describeConflict={describe}
          teacherLabel={teacherName}
          classLabel={classNameOf}
          onClose={() => setTarget(null)}
          onRemove={removeLesson}
        />
      )}
    </PageShell>
  );
}

/* --------------------------------- pieces --------------------------------- */

function StatCard({
  icon,
  label,
  value,
  hint,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  hint?: string | undefined;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border bg-white p-4 shadow-sm transition-shadow hover:shadow-md">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-700 [&_svg]:size-5">
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-2xl font-extrabold leading-none text-emerald-800">{value}</p>
        <p className="mt-1 text-xs font-semibold text-muted-foreground">{label}</p>
        {hint && <p className="truncate text-[11px] text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

function TimeCell({ period, start, end }: { period: number; start: string; end: string }) {
  return (
    <div className="flex flex-col justify-center rounded-xl bg-emerald-50 px-2 py-2 text-center">
      <span className="text-xs font-bold text-emerald-800">Period {period}</span>
      <span className="text-[11px] text-emerald-700">
        {start}–{end}
      </span>
    </div>
  );
}

function PeriodRow({
  period,
  start,
  end,
  children,
}: {
  period: number;
  start: string;
  end: string;
  children: ReactNode;
}) {
  return (
    <>
      <TimeCell period={period} start={start} end={end} />
      {children}
    </>
  );
}

function BreakRow({
  label,
  start,
  end,
  wide,
}: {
  label: string;
  start: string;
  end: string;
  wide?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-dashed border-amber-300 bg-amber-50 py-1.5 text-center text-xs font-semibold text-amber-900",
        wide && "col-span-6",
      )}
    >
      {label} · {start}–{end}
    </div>
  );
}

interface CellProps {
  entry: TimetableEntry | undefined;
  canEdit: boolean;
  picked: boolean;
  pickingMode: boolean;
  over: boolean;
  dimmed: boolean;
  subjectName: string;
  teacher: string;
  tone: ReturnType<typeof subjectTone> | undefined;
  onOpen: () => void;
  onPick: () => void;
  onDragStart: (e: DragEvent) => void;
  onDragEnd: () => void;
  onDragOver: (e: DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: DragEvent) => void;
}

function SlotCell(p: CellProps) {
  const drop = {
    onDragOver: p.onDragOver,
    onDragLeave: p.onDragLeave,
    onDrop: p.onDrop,
  };
  if (!p.entry || !p.tone) {
    return (
      <button
        type="button"
        disabled={!p.canEdit}
        onClick={p.onOpen}
        aria-label="Add a lesson to this slot"
        className={cn(
          "group grid min-h-[76px] place-items-center rounded-xl border-2 border-dashed border-slate-200 bg-white text-slate-300 transition-all",
          p.canEdit && "hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-600",
          p.pickingMode && p.canEdit && "border-emerald-300 bg-emerald-50/50",
          p.over && "border-emerald-500 bg-emerald-100 ring-2 ring-emerald-400",
        )}
        {...drop}
      >
        {p.canEdit ? <Plus className="size-5" /> : <span className="text-xs">—</span>}
      </button>
    );
  }
  return (
    <div
      role={p.canEdit ? "button" : undefined}
      tabIndex={p.canEdit ? 0 : undefined}
      draggable={p.canEdit}
      onDragStart={p.onDragStart}
      onDragEnd={p.onDragEnd}
      onClick={p.onOpen}
      onKeyDown={(e) => {
        if (p.canEdit && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          p.onOpen();
        }
      }}
      className={cn(
        "relative min-h-[76px] rounded-xl border p-2.5 text-left text-xs shadow-sm transition-all",
        p.tone.card,
        p.canEdit && "cursor-grab hover:-translate-y-0.5 hover:shadow-md active:cursor-grabbing",
        p.dimmed && "opacity-30",
        p.picked && "ring-2 ring-emerald-500",
        p.over && "ring-2 ring-emerald-500",
      )}
      {...drop}
    >
      <div className="flex items-start justify-between gap-1">
        <p className="text-sm font-bold leading-tight">{p.subjectName}</p>
        {p.canEdit && (
          <button
            type="button"
            aria-label={p.picked ? "Cancel moving this lesson" : "Pick up this lesson to move it"}
            onClick={(e) => {
              e.stopPropagation();
              p.onPick();
            }}
            className="-mr-1 -mt-1 rounded p-1 opacity-60 hover:bg-black/5 hover:opacity-100"
          >
            <GripVertical className="size-4" />
          </button>
        )}
      </div>
      <p className="mt-0.5 flex items-center gap-1">
        <GraduationCap className="size-3.5 shrink-0" />
        <span className="truncate">{p.teacher}</span>
      </p>
      {p.entry.room && (
        <span className="mt-1 inline-block rounded-full bg-white/70 px-2 py-0.5 text-[11px] font-semibold">
          {p.entry.room}
        </span>
      )}
    </div>
  );
}

/* ------------------------------- lesson dialog ------------------------------ */

function LessonDialog({
  target,
  classId,
  className,
  scope,
  describeConflict,
  teacherLabel,
  classLabel,
  onClose,
  onRemove,
}: {
  target: Target;
  classId: string;
  className: string;
  scope: { academicYear: string; term: string };
  describeConflict: (c: Conflict) => string;
  teacherLabel: (id: string) => string;
  classLabel: (id: string) => string;
  onClose: () => void;
  onRemove: (entry: TimetableEntry) => void;
}) {
  const s = useAppState();
  const entry = target.entry;
  const [subjectId, setSubjectId] = useState(entry?.subjectId ?? "");
  const [teacherId, setTeacherId] = useState(entry?.teacherId ?? "");
  const [room, setRoom] = useState(entry?.room ?? "");

  const teachers = s.employees.filter((e) => /teacher|macallin/i.test(e.role));
  const busy = busyTeachers(s.timetable, scope, classId, target.slot);
  const rooms = [...new Set(s.timetable.map((e) => e.room.trim()).filter(Boolean))].sort();
  const period = SCHEDULE.find((r) => r.kind === "lesson" && r.period === target.slot.period);

  function save() {
    const draft = {
      ...scope,
      ...target.slot,
      ...(entry ? { id: entry.id } : {}),
      classId,
      subjectId,
      teacherId,
      room,
    };
    const result = planSave(s.timetable, draft, uid);
    if (!result.ok) {
      toast.error(
        result.reason === "conflict" ? describeConflict(result.conflict) : result.message,
      );
      return;
    }
    update((x) => {
      const again = planSave(x.timetable, draft, uid);
      return again.ok ? { ...x, timetable: again.next } : x;
    });
    toast.success("Lesson saved");
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{entry ? "Edit lesson" : "Add lesson"}</DialogTitle>
          <DialogDescription>
            {className} · {target.slot.day}
            {period && period.kind === "lesson"
              ? ` · Period ${period.period} (${period.start}–${period.end})`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Subject" required>
            <NativeSelect value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">Choose subject…</option>
              {s.subjects.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            label="Teacher"
            required
            hint="Teachers who already teach another class at this time are disabled."
          >
            <NativeSelect value={teacherId} onChange={(e) => setTeacherId(e.target.value)}>
              <option value="">Choose teacher…</option>
              {teachers.map((t) => {
                const clash = busy.get(t.id);
                return (
                  <option key={t.id} value={t.id} disabled={!!clash}>
                    {t.fullName}
                    {clash ? ` — busy with ${classLabel(clash.classId)}` : ""}
                  </option>
                );
              })}
              {teacherId && !teachers.some((t) => t.id === teacherId) && (
                <option value={teacherId}>{teacherLabel(teacherId)}</option>
              )}
            </NativeSelect>
          </Field>
          <Field label="Room (optional)">
            <Input
              className="h-10"
              list="timetable-rooms"
              value={room}
              onChange={(e) => setRoom(e.target.value)}
              placeholder="e.g. Room 4"
            />
            <datalist id="timetable-rooms">
              {rooms.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </Field>
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          {entry ? (
            <Button
              type="button"
              variant="ghost"
              className="text-destructive"
              onClick={() => onRemove(entry)}
            >
              <Trash2 /> Remove
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="button" className="bg-emerald-600 hover:bg-emerald-700" onClick={save}>
              Save lesson
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
