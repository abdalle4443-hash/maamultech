import { createFileRoute, Link } from "@tanstack/react-router";
import {
  CheckCircle2,
  Clock,
  MessageCircle,
  Plus,
  Printer,
  Save,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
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
} from "@/components/school/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, formatDMY, money, phoneDigits, todayISO, uid } from "@/lib/format";
import { queueExamSms, queueInvoiceReminders } from "@/lib/backend";
import { pageHead } from "@/lib/head";
import {
  absentMessage,
  absentStudents,
  DEFAULT_BULK_TEMPLATES,
  examMessage,
  examResults,
  examSetResults,
  fillBulkTemplate,
  invoiceMessage,
  monthLabel,
  MADRASA_BULK_TEMPLATES,
  outstandingGuardians,
  resolveBulkTemplate,
  senderName,
  studentBalance,
  whatsappLink,
  type BulkMessageKind,
} from "@/lib/bulk-messages";
import { useLanguage, useT, useErrorText } from "@/lib/i18n";
import { examsInSet, examSetNames } from "@/lib/report-card";
import { round2, summarizeInvoice } from "@/lib/school";
import { update, useAppState } from "@/lib/store";
import type { AppState, Message } from "@/lib/types";

export const Route = createFileRoute("/_school/messages")({
  head: () => pageHead("Messages", "Write messages to parents and open them in WhatsApp."),
  component: MessagesPage,
});

type Tab = "write" | "absent" | "invoices" | "exams" | "templates" | "log";

function MessagesPage() {
  const t = useT();
  const errorText = useErrorText();
  const [tab, setTab] = useState<Tab>("write");
  // Phase 7 (item 15c): on the 1st of the month, offer invoice reminders.
  const isFirstOfMonth = todayISO().endsWith("-01");
  return (
    <PageShell
      module="messages"
      description={t("Write a message to a parent and send it yourself through WhatsApp.")}
      actions={
        <Button variant="outline" onClick={() => window.print()}>
          <Printer /> {t("Print")}
        </Button>
      }
    >
      <Notice>
        {t(
          "The app does not send SMS by itself. “Open in WhatsApp” opens WhatsApp on this phone with the message ready — you press send.",
        )}
      </Notice>
      {isFirstOfMonth && (
        <div className="no-print">
          <Button className="h-10" onClick={() => setTab("invoices")}>
            <Send /> {t("Send invoices to all parents")}
          </Button>
        </div>
      )}
      <SegmentTabs
        value={tab}
        onChange={setTab}
        options={[
          { value: "write", label: t("Write message") },
          { value: "absent", label: t("Absent report") },
          { value: "invoices", label: t("Invoice reminders") },
          { value: "exams", label: t("Exam results") },
          { value: "templates", label: t("Templates") },
          { value: "log", label: t("Message log") },
        ]}
      />
      {tab === "write" && <WriteMessage />}
      {tab === "absent" && <AbsentReport />}
      {tab === "invoices" && <InvoiceReminders />}
      {tab === "exams" && <ExamMessages />}
      {tab === "templates" && <BulkTemplates />}
      {tab === "log" && <MessageLog />}
    </PageShell>
  );
}

/** The existing one-by-one composer (unchanged behaviour, translated). */
function fillTemplate(body: string, s: AppState, studentId: string, ar = false): string {
  const st = s.students.find((x) => x.id === studentId);
  if (!st) return body;
  const balance = round2(
    s.invoices
      .filter((i) => i.studentId === st.id)
      .reduce((a, i) => a + summarizeInvoice(i, s.payments).balance, 0),
  );
  return body
    .replaceAll("{guardian}", st.guardianName || (ar ? "ولي الأمر" : "Parent"))
    .replaceAll("{student}", st.fullName)
    .replaceAll("{balance}", money(balance))
    .replaceAll("{school}", s.school.name || (ar ? "المدرسة" : "the school"));
}

function WriteMessage() {
  const t = useT();
  const { lang } = useLanguage();
  const errorText = useErrorText();
  const s = useAppState();
  const [studentId, setStudentId] = useState("");
  const [body, setBody] = useState("");
  const [tpl, setTpl] = useState({ name: "", body: "" });
  const [reason, setReason] = useState<BulkMessageKind>("absent");
  const [examId, setExamId] = useState("");
  const sortedExams = useMemo(
    () => [...s.exams].sort((a, b) => b.date.localeCompare(a.date)),
    [s.exams],
  );
  // Latest state for the auto-fill effect, without making the effect re-run
  // (and overwrite the user's edits) on every unrelated state change.
  const sRef = useRef(s);
  useEffect(() => {
    sRef.current = s;
  });

  // Phase 7 (item 15b): when a student is chosen, fill the message from the
  // selected reason's bulk template with real values. Refills only when the
  // student, reason or exam changes — never while the user is editing.
  useEffect(() => {
    if (!studentId) return;
    const st = sRef.current;
    const student = st.students.find((x) => x.id === studentId);
    if (!student) return;
    const template = resolveBulkTemplate(reason, st.bulkTemplates?.[reason]);
    const ar = resolveBulkTemplate(reason, undefined) === MADRASA_BULK_TEMPLATES[reason];
    const common = {
      guardian: student.guardianName || (ar ? "ولي الأمر" : "Parent"),
      student: student.fullName,
      school: st.school.name || (ar ? "المدرسة" : "the school"),
      sender: senderName(st),
    };
    let filled = "";
    if (reason === "absent") {
      filled = fillBulkTemplate(template, {
        ...common,
        class: st.classes.find((c) => c.id === student.classId)?.name ?? "",
        date: formatDMY(todayISO()),
      });
    } else if (reason === "invoice") {
      filled = fillBulkTemplate(template, {
        ...common,
        amount: money(studentBalance(st, student.id)),
        month: monthLabel(todayISO().slice(0, 7)),
      });
    } else {
      const exam =
        st.exams.find((e) => e.id === examId) ??
        [...st.exams].sort((a, b) => b.date.localeCompare(a.date))[0];
      const marks = exam
        ? (examResults(st, exam.id).find((r) => r.student.id === student.id)?.marksSummary ?? "")
        : "";
      filled = fillBulkTemplate(template, {
        ...common,
        exam: exam?.name ?? "",
        date: exam ? formatDMY(exam.date) : "",
        marks,
      });
    }
    setBody(filled);
  }, [studentId, reason, examId]);

  const st = s.students.find((x) => x.id === studentId);
  const digits = st ? phoneDigits(st.phone) : "";

  function log(channel: "WhatsApp" | "Note") {
    if (!st) {
      toast.error(t("Choose a student."));
      return false;
    }
    if (!body.trim()) {
      toast.error(t("Write a message first."));
      return false;
    }
    update((x) => ({
      ...x,
      messages: [
        {
          id: uid(),
          studentId: st.id,
          toName: st.guardianName || st.fullName,
          toPhone: st.phone,
          body: body.trim(),
          channel,
          kind: "single",
          createdAt: new Date().toISOString(),
        },
        ...x.messages,
      ],
    }));
    return true;
  }

  function addTemplate(e: FormEvent) {
    e.preventDefault();
    if (!tpl.name.trim() || !tpl.body.trim()) {
      toast.error(t("Enter a template name and text."));
      return;
    }
    update((x) => ({
      ...x,
      templates: [...x.templates, { id: uid(), name: tpl.name.trim(), body: tpl.body.trim() }],
    }));
    setTpl({ name: "", body: "" });
    toast.success(t("Template saved"));
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardTitle>{t("Write message")}</CardTitle>
        <div className="grid gap-3">
          <Field label={t("Student (message goes to the guardian)")} required>
            <NativeSelect value={studentId} onChange={(e) => setStudentId(e.target.value)}>
              <option value="">{t("Choose…")}</option>
              {s.students.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.fullName} — {x.guardianName || t("no guardian")}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label={t("Message type")}>
            <NativeSelect
              value={reason}
              onChange={(e) => setReason(e.target.value as BulkMessageKind)}
            >
              <option value="absent">{t("Absent")}</option>
              <option value="invoice">{t("Invoice")}</option>
              <option value="exam">{t("Exam")}</option>
            </NativeSelect>
          </Field>
          {reason === "exam" && (
            <Field label={t("Exam")}>
              <NativeSelect
                value={examId || sortedExams[0]?.id || ""}
                onChange={(e) => setExamId(e.target.value)}
              >
                {sortedExams.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name} · {formatDate(e.date)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          {s.templates.length > 0 && (
            <Field label={t("Use a template")}>
              <NativeSelect
                value=""
                onChange={(e) => {
                  const found = s.templates.find((x) => x.id === e.target.value);
                  if (found) setBody(fillTemplate(found.body, s, studentId, lang === "ar"));
                }}
              >
                <option value="">{t("Choose a template…")}</option>
                {s.templates.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          <Field label={t("Message")} required>
            <Textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          <p className="text-xs text-muted-foreground">
            {t(
              "The message is filled in automatically when you choose a student. You can edit it before sending.",
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("To:")}{" "}
            {st ? `${st.guardianName || st.fullName} · ${st.phone || t("no phone")}` : "—"}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              className="h-10"
              disabled={!st || !digits || !body.trim()}
              onClick={() => {
                if (!log("WhatsApp")) return;
                window.open(
                  `https://wa.me/${digits}?text=${encodeURIComponent(body.trim())}`,
                  "_blank",
                  "noopener",
                );
                setBody("");
              }}
            >
              <MessageCircle /> {t("Open in WhatsApp")}
            </Button>
            <Button
              variant="outline"
              className="h-10"
              onClick={() => {
                if (log("Note")) {
                  setBody("");
                  toast.success(t("Saved to message log"));
                }
              }}
            >
              <Save /> {t("Save as note only")}
            </Button>
          </div>
        </div>
      </Card>
      <Card>
        <CardTitle>
          {t("Templates")} ({s.templates.length})
        </CardTitle>
        <p className="mb-2 text-xs text-muted-foreground">
          {t("You can use {guardian}, {student}, {balance} and {school} in the text.")}
        </p>
        <ul className="mb-3 divide-y rounded-lg border">
          {s.templates.length === 0 && (
            <li className="px-3 py-3 text-sm text-muted-foreground">{t("No templates yet.")}</li>
          )}
          {s.templates.map((x) => (
            <li key={x.id} className="flex items-start justify-between gap-2 px-3 py-2 text-sm">
              <div>
                <div className="font-semibold">{x.name}</div>
                <div className="text-muted-foreground">{x.body}</div>
              </div>
              <Button
                size="icon"
                variant="ghost"
                className="text-destructive"
                aria-label={t("Delete {name}", { name: x.name })}
                onClick={() =>
                  update((v) => ({ ...v, templates: v.templates.filter((y) => y.id !== x.id) }))
                }
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <form onSubmit={addTemplate} className="grid gap-2">
          <Input
            className="h-10"
            placeholder={t("Template name")}
            value={tpl.name}
            onChange={(e) => setTpl({ ...tpl, name: e.target.value })}
            aria-label={t("Template name")}
          />
          <Textarea
            rows={3}
            placeholder={t("Template text")}
            value={tpl.body}
            onChange={(e) => setTpl({ ...tpl, body: e.target.value })}
            aria-label={t("Template text")}
          />
          <Button type="submit" variant="outline" className="h-10">
            <Plus /> {t("Save template")}
          </Button>
        </form>
      </Card>
      <Card className="lg:col-span-2">
        <CardTitle>{t("Send SMS from this device")}</CardTitle>
        <p className="mb-3 text-sm text-muted-foreground">
          {t(
            "Open the phone or computer's SMS app with the selected guardian and message prefilled. Your device or mobile operator handles delivery; MaamulTech does not claim that an SMS was sent until you send it from that app.",
          )}
        </p>
        <Button
          disabled={!st || !digits || !body.trim()}
          variant="outline"
          onClick={() => {
            if (!st || !digits || !body.trim()) return;
            window.location.href = `sms:${digits}?body=${encodeURIComponent(body.trim())}`;
          }}
        >
          {t("Open SMS app")}
        </Button>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bulk WhatsApp flows (absent / invoice / exam)
// ---------------------------------------------------------------------------

interface BulkRowData {
  studentId: string;
  studentName: string;
  guardianName: string;
  phone: string;
  body: string;
  extra: string;
}

/** Find the log entry for one bulk row (one per kind + student + date). */
function bulkEntry(
  s: AppState,
  kind: BulkMessageKind,
  studentId: string,
  aboutDate: string,
): Message | undefined {
  return s.messages.find(
    (m) => m.kind === kind && m.studentId === studentId && m.aboutDate === aboutDate,
  );
}

/** Record that WhatsApp was opened for a row (status "pending" until confirmed). */
function logBulkOpen(kind: BulkMessageKind, row: BulkRowData, body: string, aboutDate: string) {
  update((x) => {
    const existing = x.messages.find(
      (m) => m.kind === kind && m.studentId === row.studentId && m.aboutDate === aboutDate,
    );
    const entry: Message = {
      id: existing?.id ?? uid(),
      studentId: row.studentId,
      toName: row.guardianName || row.studentName,
      toPhone: row.phone,
      body,
      channel: "WhatsApp",
      kind,
      status: "pending",
      aboutDate,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    };
    return {
      ...x,
      messages: existing
        ? x.messages.map((m) => (m.id === entry.id ? entry : m))
        : [entry, ...x.messages],
    };
  });
}

/** The user confirms they pressed send in WhatsApp. */
function markBulkSent(kind: BulkMessageKind, studentId: string, aboutDate: string) {
  update((x) => ({
    ...x,
    messages: x.messages.map((m) =>
      m.kind === kind && m.studentId === studentId && m.aboutDate === aboutDate
        ? { ...m, status: "sent", sentAt: new Date().toISOString() }
        : m,
    ),
  }));
}

function openBulkWhatsApp(
  kind: BulkMessageKind,
  row: BulkRowData,
  body: string,
  aboutDate: string,
) {
  logBulkOpen(kind, row, body, aboutDate);
  window.open(whatsappLink(row.phone, body), "_blank", "noopener");
}

function BulkRow({
  kind,
  row,
  text,
  onTextChange,
  aboutDate,
  checked,
  onToggle,
}: {
  kind: BulkMessageKind;
  row: BulkRowData;
  text: string;
  onTextChange: (text: string) => void;
  aboutDate: string;
  /** Phase 7 (item 15a): when set, the row can be selected/deselected. */
  checked?: boolean | undefined;
  onToggle?: (() => void) | undefined;
}) {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const [editing, setEditing] = useState(false);
  const entry = bulkEntry(s, kind, row.studentId, aboutDate);
  const digits = phoneDigits(row.phone);

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        {onToggle !== undefined && (
          <input
            type="checkbox"
            className="mt-1 size-4 shrink-0"
            checked={checked ?? true}
            onChange={onToggle}
            aria-label={t("Include {name}", { name: row.studentName })}
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{row.studentName}</div>
          <div className="text-xs text-muted-foreground">
            {row.guardianName || t("no guardian")} · {row.phone || t("no phone")}
            {row.extra ? ` · ${row.extra}` : ""}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {entry?.status === "sent" ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-1 text-xs font-bold text-success">
              <CheckCircle2 className="size-3" /> {t("Sent")}
              {entry.sentAt ? ` · ${entry.sentAt.slice(11, 16)}` : ""}
            </span>
          ) : entry?.status === "pending" ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning/20 px-2 py-1 text-xs font-bold text-warning-foreground">
              <Clock className="size-3" /> {t("Opened — waiting for confirmation")}
            </span>
          ) : null}
          {!digits ? (
            <span className="text-xs font-semibold text-destructive">
              {t("No phone number for this guardian.")}
            </span>
          ) : entry?.status === "sent" ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => openBulkWhatsApp(kind, row, text, aboutDate)}
            >
              {t("Open again")}
            </Button>
          ) : entry?.status === "pending" ? (
            <>
              <Button size="sm" onClick={() => markBulkSent(kind, row.studentId, aboutDate)}>
                <CheckCircle2 /> {t("Mark as sent")}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => openBulkWhatsApp(kind, row, text, aboutDate)}
              >
                {t("Open again")}
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={() => openBulkWhatsApp(kind, row, text, aboutDate)}>
              <Send /> {t("Open WhatsApp")}
            </Button>
          )}
        </div>
      </div>
      {editing ? (
        <Textarea
          rows={3}
          className="mt-2"
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          aria-label={t("Edit message")}
        />
      ) : (
        <p className="mt-1 text-sm text-muted-foreground">{text}</p>
      )}
      <button
        type="button"
        className="mt-1 text-xs font-semibold text-primary underline-offset-4 hover:underline"
        onClick={() => setEditing((v) => !v)}
      >
        {editing ? t("Done") : t("Edit message")}
      </button>
    </li>
  );
}

function BulkList({
  kind,
  aboutDate,
  rows,
  title,
  selectable,
  onSendSms,
}: {
  kind: BulkMessageKind;
  aboutDate: string;
  rows: BulkRowData[];
  title: string;
  /** Phase 7 (item 15a): show a checkbox per row, all selected by default. */
  selectable?: boolean;
  /** Phase 13: when set, a "Send via SMS" button queues the (selected) rows
   *  through the automatic SMS gateway instead of opening WhatsApp. */
  onSendSms?: (
    items: { studentId: string; body: string; detail: string }[],
  ) => Promise<void> | void;
}) {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  // Edited message texts, keyed by student. Remounted (via key) when the list changes.
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.studentId, r.body])),
  );
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(rows.map((r) => r.studentId)),
  );
  const [q, setQ] = useState("");
  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    const digits = term.replace(/\D/g, "");
    if (!term) return rows;
    return rows.filter(
      (r) =>
        r.studentName.toLowerCase().includes(term) ||
        r.guardianName.toLowerCase().includes(term) ||
        r.phone.toLowerCase().includes(term) ||
        (digits.length > 0 && phoneDigits(r.phone).includes(digits)),
    );
  }, [rows, q]);
  const counted = selectable ? rows.filter((r) => selected.has(r.studentId)) : rows;
  const sent = counted.filter(
    (r) => bulkEntry(s, kind, r.studentId, aboutDate)?.status === "sent",
  ).length;
  const opened = counted.filter(
    (r) => bulkEntry(s, kind, r.studentId, aboutDate)?.status === "pending",
  ).length;
  const next = visible.find(
    (r) =>
      (!selectable || selected.has(r.studentId)) && !bulkEntry(s, kind, r.studentId, aboutDate),
  );

  return (
    <Card>
      <CardTitle
        right={
          <span className="text-xs font-semibold text-muted-foreground">
            {t("{sent} sent · {opened} opened · {left} left", {
              sent,
              opened,
              left: counted.length - sent - opened,
            })}
          </span>
        }
      >
        {title} ({rows.length})
      </CardTitle>
      <div className="relative mb-3">
        <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="h-10 ps-9"
          placeholder={t("Search student or guardian")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {selectable && (
        <div className="mb-2 flex gap-4 text-xs font-semibold">
          <button
            type="button"
            className="text-primary underline-offset-4 hover:underline"
            onClick={() => setSelected(new Set(rows.map((r) => r.studentId)))}
          >
            {t("Select all")}
          </button>
          <button
            type="button"
            className="text-primary underline-offset-4 hover:underline"
            onClick={() => setSelected(new Set())}
          >
            {t("Deselect all")}
          </button>
          <span className="text-muted-foreground">
            {t("{count} selected", { count: selected.size })}
          </span>
        </div>
      )}
      {next && (
        <div className="mb-3">
          <Button
            onClick={() =>
              openBulkWhatsApp(kind, next, texts[next.studentId] ?? next.body, aboutDate)
            }
            disabled={!phoneDigits(next.phone)}
          >
            <Send /> {t("Open next")} — {next.studentName}
          </Button>
        </div>
      )}
      {onSendSms && (
        <div className="mb-3">
          <Button
            variant="secondary"
            onClick={() =>
              void onSendSms(
                counted.map((r) => ({
                  studentId: r.studentId,
                  body: texts[r.studentId] ?? r.body,
                  // Structured detail for WhatsApp templates: balance
                  // (invoice) / marks summary (exam) — see backend.
                  detail: r.extra,
                })),
              )
            }
            disabled={counted.length === 0}
          >
            <Send /> {t("Send via SMS")} ({counted.length})
          </Button>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("Queued for automatic sending — no need to open WhatsApp for each guardian.")}
          </p>
        </div>
      )}
      <ul className="divide-y">
        {visible.map((row) => (
          <BulkRow
            key={row.studentId}
            kind={kind}
            row={row}
            text={texts[row.studentId] ?? row.body}
            onTextChange={(text) => setTexts((v) => ({ ...v, [row.studentId]: text }))}
            aboutDate={aboutDate}
            checked={selectable ? selected.has(row.studentId) : undefined}
            onToggle={
              selectable
                ? () =>
                    setSelected((prev) => {
                      const nextSet = new Set(prev);
                      if (nextSet.has(row.studentId)) nextSet.delete(row.studentId);
                      else nextSet.add(row.studentId);
                      return nextSet;
                    })
                : undefined
            }
          />
        ))}
      </ul>
    </Card>
  );
}

function AbsentReport() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const [date, setDate] = useState(todayISO());
  const [classId, setClassId] = useState("");
  const rows = useMemo(() => absentStudents(s, date, classId || undefined), [s, date, classId]);
  const hasAttendance = s.attendance.some(
    (r) => r.date === date && (!classId || r.classId === classId),
  );
  const bulkRows: BulkRowData[] = rows.map((r) => ({
    studentId: r.student.id,
    studentName: r.student.fullName,
    guardianName: r.guardianName,
    phone: r.phone,
    body: absentMessage(s, r, date),
    extra: r.className,
  }));

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap gap-3">
          <Field label={t("Date")}>
            <Input
              className="h-10"
              type="date"
              value={date}
              max={todayISO()}
              onChange={(e) => setDate(e.target.value)}
            />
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
      </Card>
      {!hasAttendance ? (
        <Card>
          <EmptyState>
            {t("No attendance marked for this date yet.")}{" "}
            <Link to="/attendance" className="font-semibold text-primary underline">
              {t("Take attendance")}
            </Link>
          </EmptyState>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState>{t("No absent students on this date.")}</EmptyState>
        </Card>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {s.smsProvider === "textbee" || s.smsProvider === "whatsapp"
              ? t(
                  "Automatic SMS is on — absence messages are sent by themselves when attendance is saved. The WhatsApp list below still works if you want to send by hand.",
                )
              : t(
                  "WhatsApp opens once per guardian — press send in WhatsApp for each message. The app does not send messages by itself.",
                )}
          </p>
          <BulkList
            key={`absent-${date}-${classId}`}
            kind="absent"
            aboutDate={date}
            rows={bulkRows}
            title={t("Absent report")}
            selectable
          />
        </>
      )}
    </div>
  );
}

function InvoiceReminders() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const [month, setMonth] = useState(todayISO().slice(0, 7));
  const rows = useMemo(() => outstandingGuardians(s), [s]);
  const bulkRows: BulkRowData[] = rows.map((r) => ({
    studentId: r.student.id,
    studentName: r.student.fullName,
    guardianName: r.student.guardianName || "",
    phone: r.student.phone || "",
    body: invoiceMessage(s, r, month),
    extra: money(r.balance),
  }));

  // Phase 13: queue the (edited) reminder texts for automatic SMS.
  const sendInvoiceSms = async (items: { studentId: string; body: string; detail: string }[]) => {
    try {
      const result = await queueInvoiceReminders({ month, items });
      if (result.provider === "manual") {
        toast.info(t("Automatic SMS is off. Turn it on in Settings → Messages."));
        return;
      }
      if (result.queued > 0) {
        toast.success(t("{count} invoice reminder messages queued.", { count: result.queued }));
      } else {
        toast.info(t("These invoice reminders are already queued for this month."));
      }
      if (result.skippedNoPhone > 0) {
        toast.warning(
          t("{count} guardian(s) have no phone number.", { count: result.skippedNoPhone }),
        );
      }
    } catch (error) {
      toast.error(errorText(error, "Could not queue invoice reminders."));
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap gap-3">
          <Field label={t("Month")}>
            <Input
              className="h-10"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
            />
          </Field>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {t("Guardians with an outstanding balance for {month}.", {
            month: monthLabel(month),
          })}
        </p>
      </Card>
      {rows.length === 0 ? (
        <Card>
          <EmptyState>{t("No outstanding balances.")}</EmptyState>
        </Card>
      ) : (
        <BulkList
          key={`invoice-${month}`}
          kind="invoice"
          aboutDate={month}
          rows={bulkRows}
          title={t("Invoice reminders")}
          onSendSms={sendInvoiceSms}
        />
      )}
    </div>
  );
}

type ExamMode = "single" | "all";

function ExamMessages() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const [mode, setMode] = useState<ExamMode>("single");
  const sorted = useMemo(
    () => [...s.exams].sort((a, b) => b.date.localeCompare(a.date)),
    [s.exams],
  );
  const [examId, setExamId] = useState(sorted[0]?.id ?? "");
  const exam = s.exams.find((e) => e.id === examId) ?? sorted[0];
  // Phase 8 (feature 3): "All subjects" mode — one class + one exam set.
  const [allClassId, setAllClassId] = useState(s.classes[0]?.id ?? "");
  const allClass = s.classes.find((c) => c.id === allClassId) ?? s.classes[0];
  const setNames = useMemo(() => (allClass ? examSetNames(s, allClass.id) : []), [s, allClass]);
  const [setName, setSetName] = useState("");
  const selectedSet = setNames.includes(setName) ? setName : (setNames[0] ?? "");
  const setExams = useMemo(
    () => (allClass && selectedSet ? examsInSet(s, allClass.id, selectedSet) : []),
    [s, allClass, selectedSet],
  );
  // Date shown in the message: the latest exam date in the set.
  const setDate = setExams.reduce((latest, e) => (e.date > latest ? e.date : latest), "");
  const rows = useMemo(
    () =>
      mode === "all"
        ? allClass && selectedSet
          ? examSetResults(s, allClass.id, selectedSet)
          : []
        : exam
          ? examResults(s, exam.id)
          : [],
    [s, mode, exam, allClass, selectedSet],
  );
  const bulkRows: BulkRowData[] = rows.map((r) => ({
    studentId: r.student.id,
    studentName: r.student.fullName,
    guardianName: r.student.guardianName || "",
    phone: r.student.phone || "",
    body:
      mode === "all"
        ? selectedSet
          ? examMessage(s, r, selectedSet, setDate)
          : ""
        : exam
          ? examMessage(s, r, exam.name, exam.date)
          : "",
    extra: r.marksSummary,
  }));
  const listKey =
    mode === "all" ? `exam-all-${allClass?.id ?? ""}-${selectedSet}` : `exam-${exam?.id ?? ""}`;
  const aboutDate = mode === "all" ? setDate : (exam?.date ?? "");
  const title =
    mode === "all"
      ? `${t("Exam results")} — ${allClass?.name ?? ""} · ${selectedSet}`
      : `${t("Exam results")} — ${exam?.name ?? ""}`;

  // Phase 13: queue the (edited) result texts for automatic SMS.
  const sendExamSms = async (items: { studentId: string; body: string; detail: string }[]) => {
    try {
      const result = await queueExamSms({ examKey: listKey, items });
      if (result.provider === "manual") {
        toast.info(t("Automatic SMS is off. Turn it on in Settings → Messages."));
        return;
      }
      if (result.queued > 0) {
        toast.success(t("{count} exam result messages queued.", { count: result.queued }));
      } else {
        toast.info(t("These exam result messages are already queued."));
      }
      if (result.skippedNoPhone > 0) {
        toast.warning(
          t("{count} student(s) have no phone number.", { count: result.skippedNoPhone }),
        );
      }
    } catch (error) {
      toast.error(errorText(error, "Could not queue exam result SMS."));
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="mb-3">
          <SegmentTabs
            value={mode}
            onChange={setMode}
            options={[
              { value: "single", label: t("One subject") },
              { value: "all", label: t("All subjects") },
            ]}
          />
        </div>
        {mode === "single" ? (
          <Field label={t("Exam")}>
            <NativeSelect value={exam?.id ?? ""} onChange={(e) => setExamId(e.target.value)}>
              {sorted.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} · {formatDate(e.date)}
                </option>
              ))}
            </NativeSelect>
          </Field>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("Class")}>
              <NativeSelect
                value={allClass?.id ?? ""}
                onChange={(e) => setAllClassId(e.target.value)}
              >
                {s.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label={t("Exam set")}>
              <NativeSelect value={selectedSet} onChange={(e) => setSetName(e.target.value)}>
                {setNames.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
        )}
      </Card>
      {mode === "single" ? (
        !exam ? (
          <Card>
            <EmptyState>{t("No exams yet.")}</EmptyState>
          </Card>
        ) : rows.length === 0 ? (
          <Card>
            <EmptyState>{t("No marks recorded for this exam yet.")}</EmptyState>
          </Card>
        ) : (
          <BulkList
            key={listKey}
            kind="exam"
            aboutDate={aboutDate}
            rows={bulkRows}
            title={title}
            onSendSms={sendExamSms}
          />
        )
      ) : !allClass || setNames.length === 0 ? (
        <Card>
          <EmptyState>{t("No exams yet.")}</EmptyState>
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState>{t("No marks recorded for this exam yet.")}</EmptyState>
        </Card>
      ) : (
        <BulkList
          key={listKey}
          kind="exam"
          aboutDate={aboutDate}
          rows={bulkRows}
          title={title}
          onSendSms={sendExamSms}
        />
      )}
    </div>
  );
}

function BulkTemplates() {
  const t = useT();
  const errorText = useErrorText();
  const { lang } = useLanguage();
  const s = useAppState();
  const [sender, setSender] = useState(s.messageSenderName ?? "");
  // Phase 37: in a madrasa (Arabic) the untouched Somali defaults show
  // as the Arabic defaults; saving stores the Arabic text.
  const [tpls, setTpls] = useState(() => ({
    absent: resolveBulkTemplate("absent", s.bulkTemplates?.absent),
    invoice: resolveBulkTemplate("invoice", s.bulkTemplates?.invoice),
    exam: resolveBulkTemplate("exam", s.bulkTemplates?.exam),
  }));

  function save() {
    update((x) => ({ ...x, bulkTemplates: tpls, messageSenderName: sender.trim() }));
    toast.success(t("Templates saved"));
  }

  const sections: { kind: BulkMessageKind; title: string; help: string }[] = [
    {
      kind: "absent",
      title: t("Absent message"),
      help: "{guardian} {student} {class} {date} {school} {sender}",
    },
    {
      kind: "invoice",
      title: t("Invoice message"),
      help: "{guardian} {student} {amount} {month} {school} {sender}",
    },
    {
      kind: "exam",
      title: t("Exam message"),
      help: "{guardian} {student} {exam} {date} {marks} {school} {sender}",
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <CardTitle>{t("Default sender")}</CardTitle>
        <Field label={t("Default sender")}>
          <Input
            className="h-10"
            value={sender}
            onChange={(e) => setSender(e.target.value)}
            placeholder={s.school.name || "MaamulTech"}
          />
        </Field>
        <p className="mt-2 text-xs text-muted-foreground">
          {t("This name signs the bulk messages ({sender}). Leave empty to use the school name.", {
            sender: "{sender}",
          })}
        </p>
      </Card>
      {sections.map((sec) => (
        <Card key={sec.kind}>
          <CardTitle
            right={
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setTpls((v) => ({
                    ...v,
                    [sec.kind]:
                      lang === "ar"
                        ? MADRASA_BULK_TEMPLATES[sec.kind]
                        : DEFAULT_BULK_TEMPLATES[sec.kind],
                  }))
                }
              >
                {t("Reset to default")}
              </Button>
            }
          >
            {sec.title}
          </CardTitle>
          <Textarea
            rows={4}
            value={tpls[sec.kind]}
            onChange={(e) => setTpls((v) => ({ ...v, [sec.kind]: e.target.value }))}
            aria-label={sec.title}
          />
          <p className="mt-2 text-xs text-muted-foreground">
            {t("You can use these placeholders:")} {sec.help}
          </p>
        </Card>
      ))}
      <Button className="h-10" onClick={save}>
        <Save /> {t("Save templates")}
      </Button>
    </div>
  );
}

function MessageLog() {
  const t = useT();
  const errorText = useErrorText();
  const s = useAppState();
  const [filter, setFilter] = useState<"all" | "single" | BulkMessageKind>("all");
  const [q, setQ] = useState("");
  const rows = s.messages
    .filter((m) => filter === "all" || (m.kind ?? "single") === filter)
    .filter((m) => {
      const term = q.trim().toLowerCase();
      const digits = term.replace(/\D/g, "");
      if (!term) return true;
      return (
        m.toName.toLowerCase().includes(term) ||
        (m.toPhone ?? "").toLowerCase().includes(term) ||
        (digits.length > 0 && phoneDigits(m.toPhone ?? "").includes(digits))
      );
    });
  const kindLabel = (m: Message) =>
    m.kind === "absent"
      ? t("Absent report")
      : m.kind === "invoice"
        ? t("Invoice reminders")
        : m.kind === "exam"
          ? t("Exam results")
          : t("Single message");

  return (
    <Card>
      <CardTitle
        right={
          <NativeSelect
            className="h-9 w-44"
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
            aria-label={t("Filter")}
          >
            <option value="all">{t("All messages")}</option>
            <option value="single">{t("Single message")}</option>
            <option value="absent">{t("Absent report")}</option>
            <option value="invoice">{t("Invoice reminders")}</option>
            <option value="exam">{t("Exam results")}</option>
          </NativeSelect>
        }
      >
        {t("Message log")} ({rows.length})
      </CardTitle>
      <div className="relative mb-3">
        <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="h-10 ps-9"
          placeholder={t("Search name or phone")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState>{t("No messages yet.")}</EmptyState>
      ) : (
        <ul className="divide-y">
          {rows.map((m) => (
            <li key={m.id} className="py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  {m.toName} · {m.toPhone || t("no phone")}
                </span>
                <span className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>{kindLabel(m)}</span>
                  {m.status === "sent" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 font-bold text-success">
                      <CheckCircle2 className="size-3" /> {t("Sent")}
                    </span>
                  ) : m.status === "pending" ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-warning/20 px-2 py-0.5 font-bold text-warning-foreground">
                      <Clock className="size-3" /> {t("Opened — waiting for confirmation")}
                    </span>
                  ) : null}
                  <span>
                    {t(m.channel)} · {formatDate(m.createdAt.slice(0, 10))}
                  </span>
                </span>
              </div>
              {m.aboutDate && (
                <div className="text-xs text-muted-foreground">
                  {t("About {date}", { date: m.aboutDate })}
                </div>
              )}
              <p className="text-muted-foreground">{m.body}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
