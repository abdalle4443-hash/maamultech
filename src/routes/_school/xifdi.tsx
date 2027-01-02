import { createFileRoute } from "@tanstack/react-router";
import { Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import {
  Card,
  CardTitle,
  EmptyState,
  Field,
  NativeSelect,
  PageShell,
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useLanguage, useT } from "@/lib/i18n";
import {
  applyXifdiUpdate,
  clampXifdiJuz,
  groupStudentsByXifdiBracket,
  latestXifdiRecord,
  studentXifdiJuz,
  xifdiBracketForJuz,
  xifdiBracketLabel,
} from "@/lib/madrasa";
import { isTeacherEmployee } from "@/lib/school";
import { formatCurrentSurah } from "@/lib/surahs";
import { update, useAppState } from "@/lib/store";
import type { Student } from "@/lib/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_school/xifdi")({
  head: () => pageHead("Xifdiga Qur'aanka", "Qur'aan memorisation by juz brackets."),
  component: XifdiPage,
});

/**
 * Phase 35 madrasa: Xifdiga Qur'aanka — students grouped by memorised
 * juz brackets (5-ta juz ee hoose, 10, 15, 20, 25, 30). A teacher/admin
 * records progress with +1 juz or by editing the count; every update is
 * dated and kept as history.
 */
function XifdiPage() {
  const s = useAppState();
  const t = useT();
  const { lang } = useLanguage();
  const [q, setQ] = useState("");
  const [classId, setClassId] = useState("");
  const [bracketKey, setBracketKey] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return s.students.filter((st) => {
      if (st.isActive === false) return false;
      if (classId && st.classId !== classId) return false;
      if (term && !st.fullName.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [s.students, q, classId]);

  const groups = useMemo(
    () => groupStudentsByXifdiBracket(filtered, s.xifdiRecords),
    [filtered, s.xifdiRecords],
  );
  const shown = bracketKey ? groups.filter((g) => g.bracket.key === bracketKey) : groups;
  const shownCount = shown.reduce((n, g) => n + g.students.length, 0);

  function recordJuz(student: Student, juz: number) {
    const next = clampXifdiJuz(juz);
    update((x) => ({
      ...x,
      xifdiRecords: applyXifdiUpdate(x.xifdiRecords, {
        id: uid(),
        student,
        juz: next,
        date: todayISO(),
        createdAt: new Date().toISOString(),
      }),
    }));
    toast.success(t("Xifdi updated"));
  }

  return (
    <PageShell
      module="xifdi"
      description={t("Students grouped by the juz they have memorised: 5, 10, 15, 20, 25, 30.")}
    >
      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          <Field label={t("Search")}>
            <div className="relative">
              <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-10 ps-9"
                placeholder={t("Search student name")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          </Field>
          <Field label={t("Class")}>
            <NativeSelect value={classId} onChange={(e) => setClassId(e.target.value)}>
              <option value="">{t("All classes")}</option>
              {s.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>

        <div className="mb-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setBracketKey(null)}
            className={cn(
              "rounded-xl border px-3 py-2 text-start text-sm font-semibold",
              bracketKey === null ? "border-primary bg-primary/10" : "hover:bg-accent",
            )}
          >
            {t("All brackets")} · {filtered.length} {t("students")}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {groups.map(({ bracket, students }) => (
            <button
              key={bracket.key}
              type="button"
              onClick={() => setBracketKey(bracketKey === bracket.key ? null : bracket.key)}
              className={cn(
                "rounded-xl border p-3 text-start",
                bracketKey === bracket.key ? "border-primary bg-primary/10" : "hover:bg-accent",
              )}
            >
              <div className="text-2xl font-extrabold">{students.length}</div>
              <div className="text-xs font-semibold text-muted-foreground">
                {xifdiBracketLabel(bracket, lang)}
              </div>
            </button>
          ))}
        </div>
      </Card>

      {shownCount === 0 ? (
        <Card>
          <EmptyState>
            {bracketKey ? t("No students in this bracket yet.") : t("No students match.")}
          </EmptyState>
        </Card>
      ) : (
        shown
          .filter((g) => g.students.length > 0)
          .map(({ bracket, students }) => (
            <Card key={bracket.key}>
              <CardTitle>
                {xifdiBracketLabel(bracket, lang)} ({students.length})
              </CardTitle>
              <ul className="divide-y">
                {students.map((st) => (
                  <XifdiRow key={st.id} student={st} onRecord={(juz) => recordJuz(st, juz)} />
                ))}
              </ul>
            </Card>
          ))
      )}
    </PageShell>
  );
}

function XifdiRow({ student, onRecord }: { student: Student; onRecord: (juz: number) => void }) {
  const s = useAppState();
  const t = useT();
  const { lang } = useLanguage();
  const juz = studentXifdiJuz(student, s.xifdiRecords);
  const bracket = xifdiBracketForJuz(juz);
  const latest = latestXifdiRecord(s.xifdiRecords, student.id);
  const history = useMemo(
    () =>
      (s.xifdiRecords ?? [])
        .filter((r) => r.studentId === student.id)
        .sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt))
        .slice(0, 3),
    [s.xifdiRecords, student.id],
  );
  const className = s.classes.find((c) => c.id === student.classId)?.name ?? "—";
  const teachers = s.employees
    .filter((e) => isTeacherEmployee(e) && (e.classIds ?? []).includes(student.classId))
    .map((e) => e.fullName)
    .join(", ");
  const [draft, setDraft] = useState(String(juz));
  useEffect(() => setDraft(String(juz)), [juz]);

  function saveDraft() {
    const n = Number(draft);
    if (!Number.isInteger(n) || n < 0 || n > 30) {
      toast.error(t("Enter a whole number from 0 to 30 for the memorised juz."));
      setDraft(String(juz));
      return;
    }
    if (n !== juz) onRecord(n);
  }

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{student.fullName}</div>
          <div className="text-xs text-muted-foreground">
            {student.admissionNo} · {t("Class")}: {className}
            {teachers ? ` · ${t("Teacher")}: ${teachers}` : ""}
            {student.currentSurah
              ? ` · ${t("Current surah")}: ${formatCurrentSurah(student.currentSurah)}`
              : ""}
          </div>
          <div className="mt-1 text-sm font-bold">
            {t("{juz} of 30 juz", { juz })} · {xifdiBracketLabel(bracket, lang)}
            {juz === 30 ? ` · ${t("Memorised the whole Qur'aan (30 juz)")}` : ""}
          </div>
          <div
            className="mt-1 h-2 w-full max-w-xs overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={juz}
            aria-valuemin={0}
            aria-valuemax={30}
            aria-label={t("{juz} of 30 juz", { juz })}
          >
            <div
              className="h-full rounded-full bg-green-600"
              style={{ width: `${Math.round((juz / 30) * 100)}%` }}
            />
          </div>
          {latest && (
            <div className="mt-1 text-xs text-muted-foreground">
              {t("Last updated")}: {formatDate(latest.date)}
            </div>
          )}
          {history.length > 0 && (
            <div className="mt-1 text-xs text-muted-foreground">
              {t("History")}:{" "}
              {history.map((r) => `${formatDate(r.date)} — ${r.juz}/30`).join(" · ")}
            </div>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={juz >= 30}
            onClick={() => onRecord(juz + 1)}
          >
            <Plus /> {t("+1 juz")}
          </Button>
          <Input
            type="number"
            min={0}
            max={30}
            step={1}
            inputMode="numeric"
            className="h-10 w-20"
            aria-label={t("Juz memorised (xifdi)")}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          <Button type="button" variant="outline" onClick={saveDraft}>
            {t("Save")}
          </Button>
        </div>
      </div>
    </li>
  );
}
