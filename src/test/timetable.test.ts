import { describe, expect, it } from "vitest";

import {
  busyTeachers,
  DAYS,
  entriesInScope,
  findConflict,
  hiddenEntryCount,
  LESSON_PERIODS,
  planMove,
  planSave,
  SCHEDULE,
  SLOTS_PER_CLASS,
  subjectTone,
  timetableStats,
} from "@/lib/timetable";
import type { TimetableEntry } from "@/lib/types";

const scope = { academicYear: "2026/2027", term: "Term 1" };
const lesson = (id: string, o: Partial<TimetableEntry>): TimetableEntry => ({
  id,
  classId: "c1",
  ...scope,
  day: "Saturday",
  period: 1,
  subjectId: "math",
  teacherId: "t1",
  room: "",
  ...o,
});
let counter = 0;
const newId = () => `new${++counter}`;

describe("school week", () => {
  it("has the five Somali school days and the given bell schedule", () => {
    expect(DAYS).toEqual(["Saturday", "Sunday", "Monday", "Tuesday", "Wednesday"]);
    expect(LESSON_PERIODS).toEqual([1, 2, 3, 4, 5, 6]);
    expect(SCHEDULE.find((r) => r.kind === "break")).toMatchObject({
      start: "09:45",
      end: "10:00",
    });
    expect(SCHEDULE[0]).toMatchObject({ start: "07:30", end: "08:15" });
    expect(SLOTS_PER_CLASS).toBe(30);
  });
});

describe("conflicts", () => {
  const all = [lesson("a", { classId: "c2", teacherId: "t1", room: "Lab 1" })];
  const here = { ...scope, day: "Saturday", period: 1, classId: "c1" };

  it("blocks the same teacher in another class at the same time", () => {
    expect(findConflict(all, { ...here, teacherId: "t1", room: "" })?.kind).toBe("teacher");
  });
  it("blocks the same room (ignoring case) but allows other teachers and times", () => {
    expect(findConflict(all, { ...here, teacherId: "t2", room: " lab 1 " })?.kind).toBe("room");
    expect(findConflict(all, { ...here, teacherId: "t2", room: "Lab 2" })).toBeUndefined();
    expect(findConflict(all, { ...here, period: 2, teacherId: "t1", room: "" })).toBeUndefined();
  });
  it("does not mix up academic years or terms", () => {
    const other = [lesson("z", { classId: "c2", term: "Term 2" })];
    expect(findConflict(other, { ...here, teacherId: "t1", room: "" })).toBeUndefined();
  });
  it("lists busy teachers for the picker", () => {
    expect([...busyTeachers(all, scope, "c1", { day: "Saturday", period: 1 }).keys()]).toEqual([
      "t1",
    ]);
  });
});

describe("saving a lesson", () => {
  const draft = {
    ...scope,
    classId: "c1",
    day: "Sunday",
    period: 2,
    subjectId: "math",
    teacherId: "t1",
    room: "R1",
  };
  it("adds a lesson, then replaces the one in the same slot", () => {
    const first = planSave([], draft, newId);
    expect(first.ok && first.next).toHaveLength(1);
    if (!first.ok) throw new Error("expected ok");
    const second = planSave(first.next, { ...draft, subjectId: "eng", teacherId: "t2" }, newId);
    expect(second.ok && second.next).toHaveLength(1);
    expect(second.ok && second.next[0]?.subjectId).toBe("eng");
  });
  it("refuses a teacher clash and missing choices", () => {
    const busy = [lesson("a", { classId: "c2", day: "Sunday", period: 2, teacherId: "t1" })];
    expect(planSave(busy, draft, newId)).toMatchObject({ ok: false, reason: "conflict" });
    expect(planSave([], { ...draft, teacherId: "" }, newId)).toMatchObject({
      ok: false,
      reason: "invalid",
    });
    expect(planSave([], { ...draft, day: "Friday" }, newId)).toMatchObject({
      ok: false,
      reason: "invalid",
    });
  });
});

describe("drag and drop", () => {
  it("moves a lesson into an empty slot", () => {
    const all = [lesson("a", {})];
    const r = planMove(all, "a", { day: "Monday", period: 3 });
    expect(r.ok && r.next[0]).toMatchObject({ day: "Monday", period: 3 });
  });
  it("swaps two lessons of the same class", () => {
    const all = [lesson("a", {}), lesson("b", { day: "Sunday", period: 2, teacherId: "t2" })];
    const r = planMove(all, "a", { day: "Sunday", period: 2 });
    expect(r.ok && r.next.find((e) => e.id === "a")).toMatchObject({ day: "Sunday", period: 2 });
    expect(r.ok && r.next.find((e) => e.id === "b")).toMatchObject({ day: "Saturday", period: 1 });
  });
  it("blocks a move that would double-book the teacher", () => {
    const all = [
      lesson("a", {}),
      lesson("x", { classId: "c2", day: "Monday", period: 3, teacherId: "t1" }),
    ];
    expect(planMove(all, "a", { day: "Monday", period: 3 })).toMatchObject({
      ok: false,
      reason: "conflict",
      subject: "lesson",
    });
  });
  it("blocks a swap that would double-book the other lesson's teacher", () => {
    const all = [
      lesson("a", {}),
      lesson("b", { day: "Monday", period: 3, teacherId: "t2" }),
      lesson("x", { classId: "c2", day: "Saturday", period: 1, teacherId: "t2" }),
    ];
    expect(planMove(all, "a", { day: "Monday", period: 3 })).toMatchObject({
      ok: false,
      subject: "swapped",
    });
  });
  it("does nothing when dropped on its own slot", () => {
    expect(planMove([lesson("a", {})], "a", { day: "Saturday", period: 1 })).toMatchObject({
      ok: true,
      changed: false,
    });
  });
});

describe("summary and colours", () => {
  it("counts classes, teachers, weekly lessons and free periods", () => {
    const all = [
      lesson("a", {}),
      lesson("b", { day: "Sunday" }),
      lesson("c", { classId: "c2" }),
      lesson("old", { day: "Thursday" }),
      lesson("p7", { period: 7 }),
    ];
    expect(entriesInScope(all, scope)).toHaveLength(3);
    expect(hiddenEntryCount(all, scope)).toBe(2);
    expect(timetableStats({ classCount: 4, teacherCount: 6, all, scope, classId: "c1" })).toEqual({
      totalClasses: 4,
      totalTeachers: 6,
      weeklyLessons: 3,
      classLessons: 2,
      freePeriods: 28,
    });
  });
  it("gives each subject a stable colour", () => {
    const subjects = [
      { id: "m", name: "Math" },
      { id: "e", name: "English" },
    ];
    expect(subjectTone(subjects, "m")).not.toEqual(subjectTone(subjects, "e"));
    expect(subjectTone(subjects, "m")).toEqual(subjectTone(subjects, "m"));
    expect(subjectTone(subjects, "gone").dot).toBe("bg-slate-400");
  });
});
