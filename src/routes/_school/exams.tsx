import { createFileRoute, Link } from "@tanstack/react-router";
import { Lock, Plus, Printer, Search, Sparkles, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { ResultsImportDialog } from "@/components/school/ResultsImportDialog";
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
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { examDeadlineFor, isExamLocked } from "@/lib/attendance-window";
import { formatDate, todayISO, uid } from "@/lib/format";
import { pageHead } from "@/lib/head";
import { useLanguage, useT } from "@/lib/i18n";
import { gradeLabelForOrg, normalizeOrgType } from "@/lib/madrasa";
import {
  buildReportCards,
  classAverages,
  classMeanScore,
  examResultsSummary,
  examSetNames,
  filterMeritCards,
  schoolTop10,
  sortMeritCards,
} from "@/lib/report-card";
import { compareStudentsByAdmissionNo, round2 } from "@/lib/school";
import { update, useAppState, useSession } from "@/lib/store";

export const Route = createFileRoute("/_school/exams")({
  head: () => pageHead("Exams", "Create exams, enter marks and view results."),
  component: ExamsPage,
});

type ExamsTab = "marks" | "report-cards" | "results" | "merit";

/** Phase 34: madrasa grades are Arabic levels, school grades are letters. */
function useOrgGrade() {
  const session = useSession();
  const { lang } = useLanguage();
  return { orgType: normalizeOrgType(session?.orgType), lang };
}

function ExamsPage() {
  const t = useT();
  const s = useAppState();
  const [tab, setTab] = useState<ExamsTab>("marks");
  const [selected, setSelected] = useState<string | null>(null);
  const exam = s.exams.find((e) => e.id === selected) ?? null;

  return (
    <PageShell
      module="exams"
      description="Create an exam, then enter marks for each student."
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <SegmentTabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "marks", label: t("Enter marks") },
          { value: "report-cards", label: t("Report cards") },
          { value: "results", label: t("Results dashboard") },
          { value: "merit", label: t("Merit List") },
        ]}
      />
      {tab === "marks" ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_1.6fr]">
          <div className="space-y-4">
            <NewExam onCreated={setSelected} />
            <Card>
              <CardTitle>{t("Exams ({count})", { count: s.exams.length })}</CardTitle>
              {s.exams.length === 0 ? (
                <EmptyState>{t("No exams yet. Create one above.")}</EmptyState>
              ) : (
                <ul className="divide-y">
                  {[...s.exams]
                    .sort((a, b) => b.date.localeCompare(a.date))
                    .map((e) => {
                      const entered = Object.keys(e.marks).length;
                      return (
                        <li key={e.id}>
                          <button
                            type="button"
                            onClick={() => setSelected(e.id)}
                            className={`w-full rounded-lg px-2 py-2.5 text-start hover:bg-accent ${selected === e.id ? "bg-accent" : ""}`}
                          >
                            <div className="font-semibold">
                              {e.name} · {s.subjects.find((x) => x.id === e.subjectId)?.name ?? "—"}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              {s.classes.find((c) => c.id === e.classId)?.name ?? "—"} ·{" "}
                              {formatDate(e.date)} ·{" "}
                              {t("out of {max} · {count} marks entered", {
                                max: e.maxMarks,
                                count: entered,
                              })}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                </ul>
              )}
            </Card>
          </div>
          {exam ? (
            <MarksEntry key={exam.id} examId={exam.id} onDeleted={() => setSelected(null)} />
          ) : (
            <Card>
              <EmptyState>{t("Select an exam to enter or view marks.")}</EmptyState>
            </Card>
          )}
        </div>
      ) : tab === "report-cards" ? (
        <ReportCards />
      ) : tab === "results" ? (
        <ResultsDashboard />
      ) : (
        <MeritList />
      )}
    </PageShell>
  );
}

function NewExam({ onCreated }: { onCreated: (id: string) => void }) {
  const t = useT();
  const s = useAppState();
  const [name, setName] = useState("");
  const [classId, setClassId] = useState(s.classes[0]?.id ?? "");
  const [subjectId, setSubjectId] = useState(s.subjects[0]?.id ?? "");
  const [maxMarks, setMaxMarks] = useState("100");
  const [date, setDate] = useState(todayISO());

  function submit(e: FormEvent) {
    e.preventDefault();
    const max = Number(maxMarks);
    if (!name.trim() || !classId || !subjectId || !date) {
      toast.error(t("Fill in all exam fields."));
      return;
    }
    if (!(max > 0)) {
      toast.error(t("Maximum marks must be more than 0."));
      return;
    }
    const id = uid();
    update((x) => ({
      ...x,
      exams: [
        ...x.exams,
        { id, name: name.trim(), classId, subjectId, maxMarks: max, date, marks: {} },
      ],
    }));
    setName("");
    toast.success(t("Exam created"));
    onCreated(id);
  }

  if (s.subjects.length === 0 || s.classes.length === 0) {
    return (
      <Card>
        <p className="text-sm text-muted-foreground">
          {t("Add classes and subjects in Settings first.")}
        </p>
      </Card>
    );
  }

  return (
    <Card>
      <CardTitle>{t("New exam")}</CardTitle>
      <form onSubmit={submit} className="grid grid-cols-2 gap-3">
        <Field label="Exam name" required className="col-span-2">
          <Input
            className="h-10"
            placeholder={t("e.g. Midterm")}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Class" required>
          <NativeSelect value={classId} onChange={(e) => setClassId(e.target.value)}>
            {s.classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Subject" required>
          <NativeSelect value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
            {s.subjects.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Max marks" required>
          <Input
            className="h-10"
            type="number"
            inputMode="numeric"
            min="1"
            value={maxMarks}
            onChange={(e) => setMaxMarks(e.target.value)}
          />
        </Field>
        <Field label="Date" required>
          <Input
            className="h-10"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Button type="submit" className="col-span-2">
          <Plus /> {t("Create exam")}
        </Button>
      </form>
    </Card>
  );
}

function MarksEntry({ examId, onDeleted }: { examId: string; onDeleted: () => void }) {
  const t = useT();
  const { orgType, lang } = useOrgGrade();
  const s = useAppState();
  const session = useSession();
  const isAdmin = session?.role === "school_admin";
  const exam = s.exams.find((e) => e.id === examId)!;
  const students = s.students
    .filter((st) => st.classId === exam.classId)
    .sort(compareStudentsByAdmissionNo);
  const [values, setValues] = useState<Record<string, string>>({});
  const [importOpen, setImportOpen] = useState(false);
  const [q, setQ] = useState("");
  // Submission deadline for this exam set (class + exam name), Phase 7.
  const deadline = examDeadlineFor(s, exam.classId, exam.name);
  const locked = isExamLocked(s, exam.classId, exam.name, todayISO());
  const [deadlineDate, setDeadlineDate] = useState(deadline?.deadline ?? todayISO());
  // Search filters only the rows shown; saving still uses the full class list.
  const visible = students.filter((st) => {
    const term = q.trim().toLowerCase();
    if (!term) return true;
    return st.fullName.toLowerCase().includes(term) || st.admissionNo.toLowerCase().includes(term);
  });

  useEffect(() => {
    setValues(Object.fromEntries(Object.entries(exam.marks).map(([k, v]) => [k, String(v)])));
  }, [exam.marks]);

  function save() {
    if (locked) return;
    // Start from the saved marks so students no longer listed in this class (moved
    // or removed) do not lose theirs; only the students shown here are changed.
    const marks: Record<string, number> = { ...exam.marks };
    for (const st of students) {
      const raw = values[st.id];
      if (raw === undefined) continue;
      if (raw === "") {
        delete marks[st.id];
        continue;
      }
      const n = Number(raw);
      if (!(n >= 0 && n <= exam.maxMarks)) {
        toast.error(
          t("{name}: marks must be between 0 and {max}.", {
            name: st.fullName,
            max: exam.maxMarks,
          }),
        );
        return;
      }
      marks[st.id] = n;
    }
    update((x) => ({ ...x, exams: x.exams.map((e) => (e.id === examId ? { ...e, marks } : e)) }));
    toast.success(t("Marks saved"));
  }

  function remove() {
    if (!window.confirm(t('Delete exam "{name}" and all its marks?', { name: exam.name }))) return;
    update((x) => ({ ...x, exams: x.exams.filter((e) => e.id !== examId) }));
    onDeleted();
  }

  function setDeadline() {
    if (!deadlineDate) {
      toast.error(t("Choose a deadline date."));
      return;
    }
    const now = new Date().toISOString();
    update((x) => {
      const found = (x.examDeadlines ?? []).find(
        (d) => d.classId === exam.classId && d.examName === exam.name,
      );
      const row = {
        id: found?.id ?? uid(),
        classId: exam.classId,
        examName: exam.name,
        deadline: deadlineDate,
        reopened: false,
        createdAt: found?.createdAt ?? now,
      };
      return {
        ...x,
        examDeadlines: found
          ? (x.examDeadlines ?? []).map((d) => (d.id === found.id ? row : d))
          : [...(x.examDeadlines ?? []), row],
      };
    });
    toast.success(t("Submission deadline saved"));
  }

  function setReopened(reopened: boolean) {
    update((x) => ({
      ...x,
      examDeadlines: (x.examDeadlines ?? []).map((d) =>
        d.classId === exam.classId && d.examName === exam.name ? { ...d, reopened } : d,
      ),
    }));
    toast.success(
      reopened ? t("Exam re-opened — teachers can enter marks again.") : t("Exam locked again."),
    );
  }

  const scored = Object.values(exam.marks);
  const avg = scored.length
    ? round2((scored.reduce((a, b) => a + b, 0) / scored.length / exam.maxMarks) * 100)
    : null;

  return (
    <Card>
      <CardTitle
        right={
          <div className="flex flex-wrap gap-2">
            {students.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                disabled={locked}
                onClick={() => setImportOpen(true)}
              >
                <Sparkles /> {t("Import Results")}
              </Button>
            )}
            <Button size="sm" variant="ghost" className="text-destructive" onClick={remove}>
              <Trash2 /> {t("Delete exam")}
            </Button>
          </div>
        }
      >
        {exam.name} — {s.subjects.find((x) => x.id === exam.subjectId)?.name}
      </CardTitle>
      <p className="mb-3 text-sm text-muted-foreground">
        {s.classes.find((c) => c.id === exam.classId)?.name} · {formatDate(exam.date)} ·{" "}
        {t("out of {max}", { max: exam.maxMarks })}
        {avg !== null && ` · ${t("Class average {avg}%", { avg })}`}
      </p>

      {/* Submission deadline (Phase 7): admin sets / re-opens, everyone sees the lock. */}
      {locked && deadline && (
        <p className="mb-3 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm font-semibold text-destructive">
          <Lock className="mt-0.5 size-4 shrink-0" />
          {t(
            "Marks are locked. The submission deadline was {date}. Ask the school admin to re-open this exam.",
            {
              date: formatDate(deadline.deadline),
            },
          )}
        </p>
      )}
      {!locked && deadline && (
        <p className="mb-3 text-sm text-muted-foreground">
          {t("Submission deadline: {date}", { date: formatDate(deadline.deadline) })}
        </p>
      )}
      {deadline?.reopened && !locked && (
        <p className="mb-3 text-sm font-semibold text-warning-foreground">
          {t("This exam is re-opened. Teachers can enter marks even after the deadline.")}
        </p>
      )}
      {isAdmin && (
        <div className="no-print mb-3 rounded-lg border p-3">
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t("Submission deadline")} className="w-44">
              <Input
                className="h-9"
                type="date"
                value={deadlineDate}
                onChange={(e) => setDeadlineDate(e.target.value)}
              />
            </Field>
            <Button size="sm" onClick={setDeadline}>
              {t("Set deadline")}
            </Button>
            {deadline && !deadline.reopened && (
              <Button size="sm" variant="outline" onClick={() => setReopened(true)}>
                {t("Re-open")}
              </Button>
            )}
            {deadline?.reopened && (
              <Button size="sm" variant="outline" onClick={() => setReopened(false)}>
                {t("Lock again")}
              </Button>
            )}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {t(
              "After the deadline, teachers cannot enter or edit marks until you re-open the exam.",
            )}
          </p>
        </div>
      )}

      {students.length === 0 ? (
        <EmptyState>{t("No students in this class.")}</EmptyState>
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
          <TableWrap>
            <thead>
              <tr>
                <th>{t("Student")}</th>
                <th>{t("Marks")}</th>
                <th className="text-end">%</th>
                <th className="text-end">{t("Grade")}</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((st) => {
                const v = values[st.id] ?? "";
                const n = Number(v);
                const pct =
                  v !== "" && n >= 0 && n <= exam.maxMarks
                    ? round2((n / exam.maxMarks) * 100)
                    : null;
                return (
                  <tr key={st.id}>
                    <td className="font-semibold">{st.fullName}</td>
                    <td>
                      <Input
                        className="h-9 w-24"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        max={exam.maxMarks}
                        value={v}
                        disabled={locked}
                        onChange={(e) => setValues((p) => ({ ...p, [st.id]: e.target.value }))}
                      />
                    </td>
                    <td className="text-end">{pct === null ? "—" : `${pct}%`}</td>
                    <td className="text-end font-bold">
                      {pct === null ? "—" : gradeLabelForOrg(pct, orgType, lang)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
          <Button className="mt-3 h-10" onClick={save} disabled={locked}>
            {t("Save marks")}
          </Button>
        </>
      )}
      <ResultsImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        exam={exam}
        students={students}
        subjectName={s.subjects.find((x) => x.id === exam.subjectId)?.name ?? ""}
        className={s.classes.find((c) => c.id === exam.classId)?.name ?? ""}
      />
    </Card>
  );
}

/* ------------------------------ Report cards ------------------------------ */

/** Class + exam-set picker shared by the report-card and results tabs. */
function useExamSetPicker() {
  const s = useAppState();
  const [classId, setClassId] = useState(s.classes[0]?.id ?? "");
  const [examName, setExamName] = useState("");
  const sets = examSetNames(s, classId);
  // The chosen set, or the newest set when the class changed / nothing chosen yet.
  const effective = sets.includes(examName) ? examName : (sets[0] ?? "");
  return { s, classId, setClassId, sets, examName: effective, setExamName };
}

function ReportCards() {
  const t = useT();
  const { orgType, lang } = useOrgGrade();
  const { s, classId, setClassId, sets, examName, setExamName } = useExamSetPicker();
  const cards = examName ? buildReportCards(s, classId, examName, orgType, lang) : [];

  function commentKey(studentId: string) {
    return `${classId}:${examName}:${studentId}`;
  }

  function saveComment(studentId: string, text: string) {
    const key = commentKey(studentId);
    update((x) => ({
      ...x,
      reportCardComments: { ...(x.reportCardComments ?? {}), [key]: text },
    }));
  }

  return (
    <div className="space-y-4">
      <Card className="no-print">
        <div className="grid gap-3 sm:max-w-lg sm:grid-cols-2">
          <Field label={t("Class")}>
            <NativeSelect value={classId} onChange={(e) => setClassId(e.target.value)}>
              {s.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Exam")}>
            <NativeSelect value={examName} onChange={(e) => setExamName(e.target.value)}>
              {sets.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {sets.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            {t("No exams for this class yet. Create exams in the Enter marks tab first.")}
          </p>
        )}
      </Card>

      {examName && cards.length === 0 && (
        <Card>
          <EmptyState>{t("No students in this class.")}</EmptyState>
        </Card>
      )}

      {cards.map((card) => (
        <div
          key={card.student.id}
          className="break-inside-avoid rounded-xl border bg-card p-4 shadow-sm"
        >
          <div className="border-b pb-3 text-center">
            <p className="text-lg font-extrabold">{s.school.name || "—"}</p>
            <p className="text-sm font-bold">
              {card.student.fullName} · {card.student.admissionNo}
            </p>
            <p className="text-xs text-muted-foreground">
              {card.className} · {card.examName}
            </p>
          </div>
          {card.didNotSit ? (
            <p className="py-3 text-center text-sm font-semibold text-destructive">
              {t("Did not sit this exam")}
            </p>
          ) : (
            <TableWrap>
              <thead>
                <tr>
                  <th>{t("Subject")}</th>
                  <th className="text-end">{t("Marks")}</th>
                  <th className="text-end">%</th>
                  <th className="text-end">{t("Grade")}</th>
                </tr>
              </thead>
              <tbody>
                {card.subjects.map((sub) => (
                  <tr key={sub.subjectId}>
                    <td className="font-semibold">{sub.subjectName}</td>
                    <td className="text-end">
                      {sub.marks === null ? "—" : `${sub.marks} / ${sub.maxMarks}`}
                    </td>
                    <td className="text-end">{sub.pct === null ? "—" : `${sub.pct}%`}</td>
                    <td className="text-end font-bold">{sub.grade ?? "—"}</td>
                  </tr>
                ))}
                <tr className="font-bold">
                  <td>{t("Total")}</td>
                  <td className="text-end">
                    {card.total} / {card.maxTotal}
                  </td>
                  <td className="text-end">{card.avgPct === null ? "—" : `${card.avgPct}%`}</td>
                  <td className="text-end">{card.overallGrade ?? "—"}</td>
                </tr>
              </tbody>
            </TableWrap>
          )}
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <span>
              {t("Average")}: <strong>{card.avgPct === null ? "—" : `${card.avgPct}%`}</strong>
            </span>
            <span>
              {t("Overall grade")}: <strong>{card.overallGrade ?? "—"}</strong>
            </span>
            <span>
              {t("Position")}: <strong>{card.position > 0 ? card.position : "—"}</strong>
            </span>
            <span>
              {t("Attendance")}:{" "}
              <strong>{card.attendancePct === null ? "—" : `${card.attendancePct}%`}</strong>
            </span>
          </div>
          <div className="mt-3">
            <Field label={t("Teacher comment (optional)")}>
              <Input
                className="h-10"
                value={(s.reportCardComments ?? {})[commentKey(card.student.id)] ?? ""}
                onChange={(e) => saveComment(card.student.id, e.target.value)}
                placeholder={t("Write a short comment for this student…")}
              />
            </Field>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------ Merit list ------------------------------ */

/** Ranked merit list: the whole class in one table, best first — not
 *  single per-student cards (those stay on the Report cards tab). */
function MeritList() {
  const t = useT();
  const { orgType, lang } = useOrgGrade();
  const { s, classId, setClassId, sets, examName, setExamName } = useExamSetPicker();
  const [q, setQ] = useState("");
  const cards = examName ? buildReportCards(s, classId, examName, orgType, lang) : [];
  const summary = examName ? examResultsSummary(s, classId, examName, orgType, lang) : null;
  const mean = classMeanScore(cards);
  const visible = filterMeritCards(sortMeritCards(cards), q);
  const subjects = cards[0]?.subjects ?? [];

  return (
    <div className="space-y-4">
      <Card className="no-print">
        <div className="grid gap-3 sm:max-w-lg sm:grid-cols-2">
          <Field label={t("Class")}>
            <NativeSelect value={classId} onChange={(e) => setClassId(e.target.value)}>
              {s.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Exam")}>
            <NativeSelect value={examName} onChange={(e) => setExamName(e.target.value)}>
              {sets.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {sets.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            {t("No exams for this class yet. Create exams in the Enter marks tab first.")}
          </p>
        )}
      </Card>

      {!examName ? null : cards.length === 0 ? (
        <Card>
          <EmptyState>{t("No students in this class.")}</EmptyState>
        </Card>
      ) : (
        <>
          <Card>
            <CardTitle>
              {t("Class mean score: {meanTotal} / {maxTotal} ({pct})", {
                meanTotal: mean.meanTotal,
                maxTotal: mean.maxTotal,
                pct:
                  summary?.classAvgPct === null || summary?.classAvgPct === undefined
                    ? "—"
                    : `${summary.classAvgPct}%`,
              })}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              {summary?.className} · {summary?.examName}
            </p>
          </Card>

          <Card>
            <div className="relative mb-3">
              <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-10 ps-9"
                placeholder={t("Search student name or ID")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            {visible.length === 0 ? (
              <EmptyState>{t("No students match your search.")}</EmptyState>
            ) : (
              <TableWrap>
                <thead>
                  <tr>
                    <th>{t("Rank")}</th>
                    <th>{t("Student")}</th>
                    {subjects.map((sub) => (
                      <th key={sub.subjectId} className="text-end">
                        {sub.subjectName}
                      </th>
                    ))}
                    <th className="text-end">{t("Total")}</th>
                    <th className="text-end">%</th>
                    <th className="text-end">{t("Grade")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((card) => (
                    <tr key={card.student.id}>
                      <td className="font-bold">{card.position > 0 ? card.position : "—"}</td>
                      <td className="font-semibold">
                        {card.student.fullName}{" "}
                        <span className="font-normal text-muted-foreground">
                          · {card.student.admissionNo}
                        </span>
                      </td>
                      {card.subjects.map((sub) => (
                        <td key={sub.subjectId} className="text-end">
                          {sub.marks === null ? "—" : sub.marks}
                        </td>
                      ))}
                      <td className="text-end font-bold">{card.total}</td>
                      <td className="text-end">{card.avgPct === null ? "—" : `${card.avgPct}%`}</td>
                      <td className="text-end font-bold">{card.overallGrade ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

/* ---------------------------- Results dashboard ---------------------------- */

function ResultsDashboard() {
  const t = useT();
  const { orgType, lang } = useOrgGrade();
  const { s, classId, setClassId, sets, examName, setExamName } = useExamSetPicker();
  const summary = examName ? examResultsSummary(s, classId, examName, orgType, lang) : null;
  const averages = examName ? classAverages(s, examName) : [];
  const top10 = examName ? schoolTop10(s, examName, 10, orgType, lang) : [];

  return (
    <div className="space-y-4">
      <Card className="no-print">
        <div className="grid gap-3 sm:max-w-lg sm:grid-cols-2">
          <Field label={t("Class")}>
            <NativeSelect value={classId} onChange={(e) => setClassId(e.target.value)}>
              {s.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Exam")}>
            <NativeSelect value={examName} onChange={(e) => setExamName(e.target.value)}>
              {sets.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        {sets.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            {t("No exams for this class yet. Create exams in the Enter marks tab first.")}
          </p>
        )}
      </Card>

      {!summary ? null : summary.totalStudents === 0 ? (
        <Card>
          <EmptyState>{t("No students in this class.")}</EmptyState>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              { label: t("Students"), value: String(summary.totalStudents) },
              { label: t("Sat the exam"), value: String(summary.satCount) },
              { label: t("Passed"), value: String(summary.passedCount) },
              { label: t("Failed"), value: String(summary.failedCount) },
              { label: t("Did not sit"), value: String(summary.notSatCount) },
            ].map((c) => (
              <div key={c.label} className="rounded-xl border bg-card p-3">
                <p className="text-xs font-semibold text-muted-foreground">{c.label}</p>
                <p className="mt-1 text-2xl font-bold">{c.value}</p>
              </div>
            ))}
          </div>
          <Card>
            <CardTitle>
              {t("Class average")}: {summary.classAvgPct === null ? "—" : `${summary.classAvgPct}%`}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              {summary.className} · {summary.examName}
            </p>
          </Card>

          <Card>
            <CardTitle>{t("Class averages")}</CardTitle>
            {averages.length === 0 ? (
              <EmptyState>{t("No class has this exam yet.")}</EmptyState>
            ) : (
              <TableWrap>
                <thead>
                  <tr>
                    <th>{t("Class")}</th>
                    <th className="text-end">{t("Average")}</th>
                    <th className="text-end">{t("Sat the exam")}</th>
                  </tr>
                </thead>
                <tbody>
                  {averages.map((a) => (
                    <tr key={a.className}>
                      <td className="font-semibold">{a.className}</td>
                      <td className="text-end">{a.avgPct === null ? "—" : `${a.avgPct}%`}</td>
                      <td className="text-end">
                        {a.satCount} / {a.totalStudents}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </Card>

          <Card>
            <CardTitle>{t("School top 10")}</CardTitle>
            {top10.length === 0 ? (
              <EmptyState>{t("No results yet.")}</EmptyState>
            ) : (
              <ol className="divide-y">
                {top10.map((c, i) => (
                  <li key={c.student.id} className="flex justify-between gap-2 py-2 text-sm">
                    <span>
                      <strong>{i + 1}.</strong> {c.student.fullName} · {c.className}
                    </span>
                    <strong>{c.avgPct === null ? "—" : `${c.avgPct}%`}</strong>
                  </li>
                ))}
              </ol>
            )}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardTitle>
                {t("Failed")} ({summary.failed.length})
              </CardTitle>
              {summary.failed.length === 0 ? (
                <EmptyState>{t("No student failed this exam.")}</EmptyState>
              ) : (
                <ul className="divide-y">
                  {summary.failed.map((c) => (
                    <li key={c.student.id} className="flex justify-between gap-2 py-2 text-sm">
                      <span>
                        {c.student.fullName} · {c.student.admissionNo}
                      </span>
                      <strong>{c.avgPct === null ? "—" : `${c.avgPct}%`}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <CardTitle>
                {t("Did not sit")} ({summary.notSat.length})
              </CardTitle>
              {summary.notSat.length === 0 ? (
                <EmptyState>{t("Every student sat this exam.")}</EmptyState>
              ) : (
                <ul className="divide-y">
                  {summary.notSat.map((c) => (
                    <li key={c.student.id} className="py-2 text-sm font-semibold">
                      {c.student.fullName} · {c.student.admissionNo}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
