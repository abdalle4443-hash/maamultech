/**
 * Pure timetable rules (no React, no storage): the weekly schedule, colours, conflict checks and
 * moving/swapping lessons. The page in routes/_school/timetable.tsx only draws and calls these.
 * Lessons are stored exactly as before (`TimetableEntry` in the school workspace).
 */
import type { AppState, Subject, TimetableEntry } from "./types";
import { uid } from "./format";
import { isTeacherEmployee } from "./school";

/** Somali school week: five days. */
export const DAYS = ["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday"] as const;
export type Day = (typeof DAYS)[number];

export const TERMS = ["Term 1", "Term 2", "Term 3"] as const;

export type ScheduleRow =
  | { kind: "lesson"; period: number; start: string; end: string }
  | { kind: "break"; label: string; start: string; end: string };

/**
 * The bell schedule. To add a period (for example Period 7), add one `lesson` row with the next
 * period number; everything else (grid, counts, free periods) follows.
 */
export const SCHEDULE: readonly ScheduleRow[] = [
  { kind: "lesson", period: 1, start: "07:30", end: "08:15" },
  { kind: "lesson", period: 2, start: "08:15", end: "09:00" },
  { kind: "lesson", period: 3, start: "09:00", end: "09:45" },
  { kind: "break", label: "Break", start: "09:45", end: "10:00" },
  { kind: "lesson", period: 4, start: "10:00", end: "10:45" },
  { kind: "lesson", period: 5, start: "10:45", end: "11:30" },
  { kind: "lesson", period: 6, start: "11:30", end: "12:15" },
];

export const LESSON_PERIODS: readonly number[] = SCHEDULE.flatMap((r) =>
  r.kind === "lesson" ? [r.period] : [],
);

/** Lessons per class per week when every period is filled. */
export const SLOTS_PER_CLASS = DAYS.length * LESSON_PERIODS.length;

export interface SlotRef {
  day: string;
  period: number;
}
export interface Scope {
  academicYear: string;
  term: string;
}

export function isGridSlot(day: string, period: number): boolean {
  return (DAYS as readonly string[]).includes(day) && LESSON_PERIODS.includes(period);
}

const sameScope = (e: TimetableEntry, scope: Scope) =>
  e.academicYear === scope.academicYear && e.term === scope.term;

/** Lessons of one academic year and term that fit the current grid. */
export function entriesInScope(all: readonly TimetableEntry[], scope: Scope): TimetableEntry[] {
  return all.filter((e) => sameScope(e, scope) && isGridSlot(e.day, e.period));
}

/** Lessons kept in the data but not drawn (for example old Thursday/Friday or period 7-8 lessons). */
export function hiddenEntryCount(all: readonly TimetableEntry[], scope: Scope): number {
  return all.filter((e) => sameScope(e, scope) && !isGridSlot(e.day, e.period)).length;
}

export function lessonAt(
  all: readonly TimetableEntry[],
  scope: Scope,
  classId: string,
  slot: SlotRef,
): TimetableEntry | undefined {
  return all.find(
    (e) =>
      sameScope(e, scope) &&
      e.classId === classId &&
      e.day === slot.day &&
      e.period === slot.period,
  );
}

/* ------------------------------- conflicts ------------------------------- */

export type ConflictKind = "teacher" | "room";
export interface Conflict {
  kind: ConflictKind;
  /** The lesson in another class that is already using the teacher or the room. */
  entry: TimetableEntry;
}

const normRoom = (room: string) => room.trim().toLowerCase();

/** What a lesson would occupy: used to ask "would this clash with another class?" */
export interface Placement extends Scope, SlotRef {
  classId: string;
  teacherId: string;
  room: string;
}

/**
 * A teacher cannot teach two classes at once, and a room cannot hold two classes at once.
 * Only lessons of OTHER classes count (the same class's slot is being replaced or swapped).
 */
export function findConflict(
  all: readonly TimetableEntry[],
  p: Placement,
  ignoreIds: readonly string[] = [],
): Conflict | undefined {
  const room = normRoom(p.room);
  for (const e of all) {
    if (ignoreIds.includes(e.id)) continue;
    if (e.classId === p.classId || !sameScope(e, p)) continue;
    if (e.day !== p.day || e.period !== p.period) continue;
    if (p.teacherId && e.teacherId === p.teacherId) return { kind: "teacher", entry: e };
    if (room && normRoom(e.room) === room) return { kind: "room", entry: e };
  }
  return undefined;
}

/** Teachers who already teach another class in this slot (to grey them out in the picker). */
export function busyTeachers(
  all: readonly TimetableEntry[],
  scope: Scope,
  classId: string,
  slot: SlotRef,
): Map<string, TimetableEntry> {
  const out = new Map<string, TimetableEntry>();
  for (const e of all) {
    if (e.classId === classId || !sameScope(e, scope)) continue;
    if (e.day === slot.day && e.period === slot.period && e.teacherId) out.set(e.teacherId, e);
  }
  return out;
}

/* ------------------------------ save / move ------------------------------ */

export interface LessonDraft extends Scope, SlotRef {
  /** Present when editing an existing lesson. */
  id?: string;
  classId: string;
  subjectId: string;
  teacherId: string;
  room: string;
}

export type PlanResult =
  | { ok: true; next: TimetableEntry[]; changed: boolean }
  | { ok: false; reason: "invalid"; message: string }
  | { ok: false; reason: "conflict"; conflict: Conflict; subject: "lesson" | "swapped" };

/** Adds a lesson, or replaces the one already in that slot. */
export function planSave(
  all: readonly TimetableEntry[],
  draft: LessonDraft,
  newId: () => string,
): PlanResult {
  if (!draft.classId || !draft.subjectId || !draft.teacherId)
    return { ok: false, reason: "invalid", message: "Choose a subject and a teacher." };
  if (!draft.academicYear.trim())
    return { ok: false, reason: "invalid", message: "Enter the academic year." };
  if (!isGridSlot(draft.day, draft.period))
    return { ok: false, reason: "invalid", message: "That day or period is not in the timetable." };

  const scope = { academicYear: draft.academicYear.trim(), term: draft.term };
  const current =
    all.find((e) => e.id === draft.id) ??
    lessonAt(all, scope, draft.classId, { day: draft.day, period: draft.period });
  const conflict = findConflict(
    all,
    {
      ...scope,
      classId: draft.classId,
      day: draft.day,
      period: draft.period,
      teacherId: draft.teacherId,
      room: draft.room,
    },
    current ? [current.id] : [],
  );
  if (conflict) return { ok: false, reason: "conflict", conflict, subject: "lesson" };

  const row: TimetableEntry = {
    id: current?.id ?? newId(),
    classId: draft.classId,
    academicYear: scope.academicYear,
    term: draft.term,
    day: draft.day,
    period: draft.period,
    subjectId: draft.subjectId,
    teacherId: draft.teacherId,
    room: draft.room.trim(),
  };
  return {
    ok: true,
    changed: true,
    next: current ? all.map((e) => (e.id === current.id ? row : e)) : [...all, row],
  };
}

/** Moves a lesson to another slot of the same class; if the slot is taken, the two lessons swap. */
export function planMove(
  all: readonly TimetableEntry[],
  movingId: string,
  target: SlotRef,
): PlanResult {
  const moving = all.find((e) => e.id === movingId);
  if (!moving || !isGridSlot(target.day, target.period))
    return { ok: false, reason: "invalid", message: "That lesson or slot no longer exists." };
  if (moving.day === target.day && moving.period === target.period)
    return { ok: true, next: [...all], changed: false };

  const scope = { academicYear: moving.academicYear, term: moving.term };
  const occupant = lessonAt(all, scope, moving.classId, target);

  const movedClash = findConflict(
    all,
    {
      ...scope,
      classId: moving.classId,
      ...target,
      teacherId: moving.teacherId,
      room: moving.room,
    },
    [moving.id],
  );
  if (movedClash) return { ok: false, reason: "conflict", conflict: movedClash, subject: "lesson" };

  if (occupant) {
    const swappedClash = findConflict(
      all,
      {
        ...scope,
        classId: occupant.classId,
        day: moving.day,
        period: moving.period,
        teacherId: occupant.teacherId,
        room: occupant.room,
      },
      [occupant.id],
    );
    if (swappedClash)
      return { ok: false, reason: "conflict", conflict: swappedClash, subject: "swapped" };
  }

  const next = all.map((e) => {
    if (e.id === moving.id) return { ...e, day: target.day, period: target.period };
    if (occupant && e.id === occupant.id) return { ...e, day: moving.day, period: moving.period };
    return e;
  });
  return { ok: true, next, changed: true };
}

export function planRemove(all: readonly TimetableEntry[], id: string): TimetableEntry[] {
  return all.filter((e) => e.id !== id);
}

/* --------------------------- auto-generation (Phase 7) --------------------------- */

/**
 * Greedy auto-generation for one academic year + term: every class gets one
 * lesson in every day × period slot (DAYS × LESSON_PERIODS), with the class's
 * subjects in rotation so each subject appears across the week (each subject
 * at least once, as long as there are no more subjects than slots). A slot's
 * teacher is a teacher whose subjects include the subject, who is assigned
 * to the class (classIds) and who is not already booked that day + period;
 * when no such teacher is free the slot keeps teacherId "" (shown as "—").
 * By construction a class never has two lessons in one slot and a teacher is
 * never double-booked in one slot. Entries outside this scope are not
 * touched — the caller replaces only the scope's entries with the result.
 */
export function generateTimetable(
  state: AppState,
  scope: Scope,
  newId: () => string = uid,
): TimetableEntry[] {
  const subjects = state.subjects;
  if (state.classes.length === 0 || subjects.length === 0) return [];
  const teachers = state.employees.filter(isTeacherEmployee);
  // teacherId -> "day|period" slots already taken in this generated week.
  const booked = new Set<string>();
  const out: TimetableEntry[] = [];
  for (const cls of state.classes) {
    let slotIndex = 0;
    for (const day of DAYS) {
      for (const period of LESSON_PERIODS) {
        const subject = subjects[slotIndex % subjects.length]!;
        slotIndex += 1;
        const teacher = teachers.find(
          (t) =>
            (t.subjects ?? []).includes(subject.id) &&
            (t.classIds ?? []).includes(cls.id) &&
            !booked.has(`${t.id}|${day}|${period}`),
        );
        if (teacher) booked.add(`${teacher.id}|${day}|${period}`);
        out.push({
          id: newId(),
          classId: cls.id,
          academicYear: scope.academicYear,
          term: scope.term,
          day,
          period,
          subjectId: subject.id,
          teacherId: teacher?.id ?? "",
          room: "",
        });
      }
    }
  }
  return out;
}

/* -------------------------------- summary -------------------------------- */

export interface TimetableStats {
  totalClasses: number;
  totalTeachers: number;
  /** Lessons across the whole school for the chosen academic year and term. */
  weeklyLessons: number;
  /** Lessons of the selected class. */
  classLessons: number;
  /** Empty periods of the selected class this week. */
  freePeriods: number;
}

export function timetableStats(input: {
  classCount: number;
  teacherCount: number;
  all: readonly TimetableEntry[];
  scope: Scope;
  classId: string;
}): TimetableStats {
  const inScope = entriesInScope(input.all, input.scope);
  const classLessons = inScope.filter((e) => e.classId === input.classId).length;
  return {
    totalClasses: input.classCount,
    totalTeachers: input.teacherCount,
    weeklyLessons: inScope.length,
    classLessons,
    freePeriods: input.classId ? Math.max(0, SLOTS_PER_CLASS - classLessons) : 0,
  };
}

/* --------------------------------- colours -------------------------------- */

export interface SubjectTone {
  /** Card background, border and text. */
  card: string;
  /** Small solid dot / legend swatch. */
  dot: string;
}

// Full class names so Tailwind can see them. The order is the subject order in Settings.
export const SUBJECT_TONES: readonly SubjectTone[] = [
  { card: "border-emerald-200 bg-emerald-50 text-emerald-950", dot: "bg-emerald-500" },
  { card: "border-sky-200 bg-sky-50 text-sky-950", dot: "bg-sky-500" },
  { card: "border-amber-200 bg-amber-50 text-amber-950", dot: "bg-amber-500" },
  { card: "border-violet-200 bg-violet-50 text-violet-950", dot: "bg-violet-500" },
  { card: "border-rose-200 bg-rose-50 text-rose-950", dot: "bg-rose-500" },
  { card: "border-teal-200 bg-teal-50 text-teal-950", dot: "bg-teal-500" },
  { card: "border-orange-200 bg-orange-50 text-orange-950", dot: "bg-orange-500" },
  { card: "border-indigo-200 bg-indigo-50 text-indigo-950", dot: "bg-indigo-500" },
  { card: "border-lime-200 bg-lime-50 text-lime-950", dot: "bg-lime-600" },
  { card: "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-950", dot: "bg-fuchsia-500" },
];

export const UNKNOWN_TONE: SubjectTone = {
  card: "border-slate-200 bg-slate-50 text-slate-800",
  dot: "bg-slate-400",
};

export function subjectTone(subjects: readonly Subject[], subjectId: string): SubjectTone {
  const index = subjects.findIndex((s) => s.id === subjectId);
  if (index < 0) return UNKNOWN_TONE;
  return SUBJECT_TONES[index % SUBJECT_TONES.length] ?? UNKNOWN_TONE;
}
