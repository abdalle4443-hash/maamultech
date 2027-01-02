import { getFormatLanguage, money, phoneDigits } from "./format";
import { examsInSet } from "./report-card";
import { compareStudentsByAdmissionNo, round2, summarizeInvoice } from "./school";
import type { AppState, Student } from "./types";

export type BulkMessageKind = "absent" | "invoice" | "exam";

/**
 * Default bulk message templates. Written in Somali — the language the school
 * sends to parents — and editable in Messages → Templates. Placeholders:
 * {guardian} {student} {class} {date} {amount} {month} {school} {sender}
 * {exam} {marks}.
 */
export const DEFAULT_BULK_TEMPLATES: Record<BulkMessageKind, string> = {
  absent:
    "Assalaamu calaykum {guardian}, waxaan ku ogeysiinaynaa in {student} ({class}) uusan maanta ({date}) imaan dugsiga. Fadlan nala soo xiriir. - {school}",
  invoice:
    "Assalaamu calaykum {guardian}, {student} waxaa lagu leeyahay {amount} oo ah lacagta {month}. Fadlan bixi sida ugu dhaqsaha badan. - {school}",
  exam: "Assalaamu calaykum {guardian}, natiijada imtixaanka {exam} ({date}) ee {student}: {marks}. - {school}",
};

/**
 * Phase 37: a madrasa is Arabic only, so its default bulk messages are
 * Arabic. A stored template the admin edited is kept as written; only
 * the untouched Somali default (or a missing one) becomes Arabic.
 */
export const MADRASA_BULK_TEMPLATES: Record<BulkMessageKind, string> = {
  absent:
    "السلام عليكم {guardian}، نعلمكم أن {student} ({class}) لم يحضر اليوم ({date}) إلى المدرسة. يرجى التواصل معنا. - {school}",
  invoice:
    "السلام عليكم {guardian}، على {student} مبلغ {amount} وهو رسم شهر {month}. يرجى الدفع في أقرب وقت. - {school}",
  exam: "السلام عليكم {guardian}، نتيجة امتحان {exam} ({date}) للطالب {student}: {marks}. - {school}",
};

export function isMadrasaContext(orgType?: string): boolean {
  return orgType ? orgType === "madrasa" : getFormatLanguage() === "ar";
}

export function resolveBulkTemplate(
  kind: BulkMessageKind,
  stored: string | undefined,
  orgType?: string,
): string {
  if (isMadrasaContext(orgType) && (!stored || stored === DEFAULT_BULK_TEMPLATES[kind]))
    return MADRASA_BULK_TEMPLATES[kind];
  return stored ?? DEFAULT_BULK_TEMPLATES[kind];
}

export function fillBulkTemplate(body: string, vars: Record<string, string>): string {
  let out = body;
  for (const [key, value] of Object.entries(vars)) {
    out = out.replaceAll(`{${key}}`, value);
  }
  return out;
}

/** https://wa.me/<digits>?text=<encoded body> — opens WhatsApp with the text ready. */
export function whatsappLink(phone: string, body: string): string {
  return `https://wa.me/${phoneDigits(phone)}?text=${encodeURIComponent(body)}`;
}

/** Name that signs a bulk message: the configured sender, else the school name. */
export function senderName(s: AppState): string {
  return s.messageSenderName.trim() || s.school.name || "MaamulTech";
}

export interface AbsentRow {
  student: Student;
  className: string;
  guardianName: string;
  phone: string;
}

/** Students marked Absent on a date (optionally one class), sorted by name. */
export function absentStudents(s: AppState, date: string, classId?: string): AbsentRow[] {
  const rows: AbsentRow[] = [];
  for (const record of s.attendance.filter(
    (r) => r.date === date && (!classId || r.classId === classId),
  )) {
    const className = s.classes.find((c) => c.id === record.classId)?.name ?? "";
    for (const [studentId, status] of Object.entries(record.entries)) {
      if (status !== "Absent") continue;
      const student = s.students.find((x) => x.id === studentId);
      if (!student) continue;
      rows.push({
        student,
        className,
        guardianName: student.guardianName || "",
        phone: student.phone || "",
      });
    }
  }
  return rows.sort((a, b) => compareStudentsByAdmissionNo(a.student, b.student));
}

/** Total outstanding balance of one student across all invoices. */
export function studentBalance(s: AppState, studentId: string): number {
  return round2(
    s.invoices
      .filter((i) => i.studentId === studentId)
      .reduce((a, i) => a + summarizeInvoice(i, s.payments).balance, 0),
  );
}

export interface OutstandingRow {
  student: Student;
  balance: number;
}

/** Students with an outstanding balance, in admission-number order. */
export function outstandingGuardians(s: AppState): OutstandingRow[] {
  return s.students
    .map((student) => ({ student, balance: studentBalance(s, student.id) }))
    .filter((r) => r.balance > 0)
    .sort((a, b) => compareStudentsByAdmissionNo(a.student, b.student));
}

export interface ExamRow {
  student: Student;
  marksSummary: string;
}

/** Students with a mark in one exam, with a "Subject: mark/max" summary. */
export function examResults(s: AppState, examId: string): ExamRow[] {
  const exam = s.exams.find((e) => e.id === examId);
  if (!exam) return [];
  const subject = s.subjects.find((x) => x.id === exam.subjectId)?.name ?? "";
  const rows: ExamRow[] = [];
  for (const [studentId, mark] of Object.entries(exam.marks ?? {})) {
    const student = s.students.find((x) => x.id === studentId);
    if (!student) continue;
    rows.push({ student, marksSummary: `${subject}: ${mark}/${exam.maxMarks}` });
  }
  return rows.sort((a, b) => compareStudentsByAdmissionNo(a.student, b.student));
}

/**
 * Phase 8 (feature 3) — one row per student who sat at least one subject of
 * an exam set (all exams of one class sharing a name), with a summary of
 * every subject they sat plus a Total, e.g.
 * "Arabic: 70/100, English: 80/100, Mathematics: 90/100, Total: 240/300".
 * Subjects appear in the set's order (examsInSet: alphabetical by subject
 * name). A subject the student did not sit is skipped, not shown as 0.
 * Total is the sum of the marks they sat; its denominator is the sum of the
 * max marks of ALL exams in the set (same convention as buildReportCards),
 * so a missed subject shows up as a lower total. Students with no marks at
 * all in the set are excluded. Rows are sorted by admission number. The
 * existing examMessage() works unchanged with these rows — {marks} carries
 * the full summary.
 */
export function examSetResults(s: AppState, classId: string, examName: string): ExamRow[] {
  const exams = examsInSet(s, classId, examName);
  if (exams.length === 0) return [];
  const maxTotal = round2(exams.reduce((a, e) => a + e.maxMarks, 0));
  const perStudent = new Map<string, { student: Student; parts: string[]; total: number }>();
  for (const exam of exams) {
    const subject = s.subjects.find((x) => x.id === exam.subjectId)?.name ?? "";
    for (const [studentId, mark] of Object.entries(exam.marks ?? {})) {
      if (typeof mark !== "number") continue;
      const student = s.students.find((x) => x.id === studentId);
      if (!student) continue;
      let entry = perStudent.get(studentId);
      if (!entry) {
        entry = { student, parts: [], total: 0 };
        perStudent.set(studentId, entry);
      }
      entry.parts.push(`${subject}: ${mark}/${exam.maxMarks}`);
      entry.total = round2(entry.total + mark);
    }
  }
  return [...perStudent.values()]
    .map(({ student, parts, total }) => ({
      student,
      marksSummary: [
        ...parts,
        `${getFormatLanguage() === "ar" ? "المجموع" : "Total"}: ${total}/${maxTotal}`,
      ].join(", "),
    }))
    .sort((a, b) => compareStudentsByAdmissionNo(a.student, b.student));
}

/** Human-readable month label for the invoice reminder, e.g. "November 2026". */
export function monthLabel(month: string, orgType?: string): string {
  const [year, m] = month.split("-");
  const names = isMadrasaContext(orgType)
    ? [
        "يناير",
        "فبراير",
        "مارس",
        "أبريل",
        "مايو",
        "يونيو",
        "يوليو",
        "أغسطس",
        "سبتمبر",
        "أكتوبر",
        "نوفمبر",
        "ديسمبر",
      ]
    : [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
      ];
  const idx = Number(m) - 1;
  return idx >= 0 && idx < 12 ? `${names[idx]} ${year}` : month;
}

/** Fill a bulk template for one student (absent flow). */
export function absentMessage(s: AppState, row: AbsentRow, date: string, orgType?: string): string {
  const ar = isMadrasaContext(orgType);
  return fillBulkTemplate(resolveBulkTemplate("absent", s.bulkTemplates?.absent, orgType), {
    guardian: row.guardianName || (ar ? "ولي الأمر" : "Parent"),
    student: row.student.fullName,
    class: row.className,
    date,
    school: s.school.name || (ar ? "المدرسة" : "the school"),
    sender: senderName(s),
  });
}

/** Fill a bulk template for one student (invoice flow). */
export function invoiceMessage(
  s: AppState,
  row: OutstandingRow,
  month: string,
  orgType?: string,
): string {
  const ar = isMadrasaContext(orgType);
  return fillBulkTemplate(resolveBulkTemplate("invoice", s.bulkTemplates?.invoice, orgType), {
    guardian: row.student.guardianName || (ar ? "ولي الأمر" : "Parent"),
    student: row.student.fullName,
    amount: money(row.balance),
    month: monthLabel(month, orgType),
    school: s.school.name || (ar ? "المدرسة" : "the school"),
    sender: senderName(s),
  });
}

/** Fill a bulk template for one student (exam flow). */
export function examMessage(
  s: AppState,
  row: ExamRow,
  examName: string,
  examDate: string,
  orgType?: string,
): string {
  const ar = isMadrasaContext(orgType);
  return fillBulkTemplate(resolveBulkTemplate("exam", s.bulkTemplates?.exam, orgType), {
    guardian: row.student.guardianName || (ar ? "ولي الأمر" : "Parent"),
    student: row.student.fullName,
    exam: examName,
    date: examDate,
    marks: row.marksSummary,
    school: s.school.name || (ar ? "المدرسة" : "the school"),
    sender: senderName(s),
  });
}
