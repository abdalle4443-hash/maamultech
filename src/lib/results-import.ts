/**
 * Pure rules for importing exam results read from a scanned result sheet: matching the names/IDs
 * on the sheet to real students, checking every mark, and merging the reviewed marks into an exam.
 * No React and no network here, so it can be unit-tested.
 */
import { parseCSV } from "./bulk-import";
import { getFormatLanguage } from "./format";

/** Phase 37: row messages in Arabic in the madrasa; English otherwise. */
const err = (en: string, ar: string) => (getFormatLanguage() === "ar" ? ar : en);
import type { Student } from "./types";

/** One row as read from the document (all text; nothing here is trusted yet). */
export interface ExtractedRow {
  name: string;
  studentId: string;
  subject: string;
  marks: string;
}

export type MatchHow = "id" | "name" | "similar" | "manual" | null;

export interface ImportRow extends ExtractedRow {
  key: string;
  /** The student this row will be saved for. */
  matchedId: string | null;
  how: MatchHow;
  /** True once the teacher picked the student by hand (editing the name no longer re-matches). */
  manual: boolean;
}

export interface RowIssue {
  level: "error" | "warning";
  message: string;
}

/* ------------------------------ text helpers ------------------------------ */

export function normalizeName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function normalizeId(value: string): string {
  return normalizeName(value).replace(/\s+/g, "");
}

const digitsOnly = (value: string) => value.replace(/\D+/g, "").replace(/^0+/, "");

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min((cur[j - 1] ?? 0) + 1, (prev[j] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    prev = cur;
  }
  return prev[b.length] ?? 0;
}

/** 0..1. 1 = same name; names written in a different order or with a part left out score high. */
export function nameSimilarity(a: string, b: string): number {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const tx = x.split(" ");
  const ty = y.split(" ");
  const [small, large] = tx.length <= ty.length ? [tx, ty] : [ty, tx];
  if (small.length >= 2 && small.every((t) => large.includes(t))) return 0.95;
  const sortedX = [...tx].sort().join(" ");
  const sortedY = [...ty].sort().join(" ");
  const longest = Math.max(sortedX.length, sortedY.length);
  return 1 - levenshtein(sortedX, sortedY) / longest;
}

/* -------------------------------- marks -------------------------------- */

export interface ParsedMarks {
  value: number | null;
  error?: string;
}

/** Accepts "85", "85.5", "85,5" and "85/100". Anything else (AB, absent, 8l) is reported. */
export function parseMarks(text: string): ParsedMarks {
  const raw = String(text ?? "").trim();
  if (!raw) return { value: null, error: err("Marks missing.", "الدرجات مفقودة.") };
  const first = (raw.split("/")[0] ?? "").trim().replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(first))
    return { value: null, error: err(`“${raw}” is not a number.`, `«${raw}» ليس رقماً.`) };
  return { value: Number(first) };
}

/* ------------------------------- matching ------------------------------- */

export interface MatchResult {
  studentId: string | null;
  how: MatchHow;
}

const NAME_SIMILAR_MIN = 0.85;

export function matchStudent(
  row: Pick<ExtractedRow, "name" | "studentId">,
  students: readonly Student[],
): MatchResult {
  const nid = normalizeId(row.studentId);
  if (nid) {
    const exact = students.filter((s) => normalizeId(s.admissionNo) === nid);
    if (exact.length === 1 && exact[0]) return { studentId: exact[0].id, how: "id" };
    const digits = digitsOnly(row.studentId);
    if (exact.length === 0 && digits && /^\d+$/.test(row.studentId.trim())) {
      const byDigits = students.filter((s) => digitsOnly(s.admissionNo) === digits);
      if (byDigits.length === 1 && byDigits[0]) return { studentId: byDigits[0].id, how: "id" };
    }
  }

  const nn = normalizeName(row.name);
  if (!nn) return { studentId: null, how: null };
  const sameName = students.filter((s) => normalizeName(s.fullName) === nn);
  if (sameName.length === 1 && sameName[0]) return { studentId: sameName[0].id, how: "name" };
  if (sameName.length > 1) return { studentId: null, how: null };

  const scored = students
    .map((s) => ({ s, score: nameSimilarity(row.name, s.fullName) }))
    .filter((x) => x.score >= NAME_SIMILAR_MIN)
    .sort((p, q) => q.score - p.score);
  const best = scored[0];
  const second = scored[1];
  if (best && (!second || best.score - second.score >= 0.05))
    return { studentId: best.s.id, how: "similar" };
  return { studentId: null, how: null };
}

export function buildRows(
  extracted: readonly ExtractedRow[],
  students: readonly Student[],
  newKey: () => string,
): ImportRow[] {
  return extracted.map((r) => {
    const m = matchStudent(r, students);
    return { ...r, key: newKey(), matchedId: m.studentId, how: m.how, manual: false };
  });
}

/** Re-runs automatic matching after the teacher edits the name or ID (unless they chose by hand). */
export function rematch(row: ImportRow, students: readonly Student[]): ImportRow {
  if (row.manual) return row;
  const m = matchStudent(row, students);
  return { ...row, matchedId: m.studentId, how: m.how };
}

/* ------------------------------- validation ------------------------------- */

export interface ValidationContext {
  students: readonly Student[];
  maxMarks: number;
  subjectName: string;
  /** Marks already saved on the exam. */
  existing: Readonly<Record<string, number>>;
}

function subjectLooksDifferent(sheet: string, exam: string): boolean {
  const a = normalizeName(sheet);
  const b = normalizeName(exam);
  if (!a || !b) return false;
  return !(a === b || a.includes(b) || b.includes(a));
}

export function validateRows(
  rows: readonly ImportRow[],
  ctx: ValidationContext,
): Map<string, RowIssue[]> {
  const out = new Map<string, RowIssue[]>();
  const add = (key: string, level: RowIssue["level"], message: string) => {
    const list = out.get(key) ?? [];
    list.push({ level, message });
    out.set(key, list);
  };

  const byStudent = new Map<string, number[]>();
  rows.forEach((r, i) => {
    if (r.matchedId) byStudent.set(r.matchedId, [...(byStudent.get(r.matchedId) ?? []), i + 1]);
  });

  rows.forEach((r) => {
    const student = r.matchedId ? ctx.students.find((s) => s.id === r.matchedId) : undefined;
    if (!student) {
      add(
        r.key,
        "error",
        err("Unmatched student — choose who this is.", "طالب غير مطابق — اختر من هذا."),
      );
    } else {
      const same = byStudent.get(student.id) ?? [];
      if (same.length > 1) {
        const rowNo = rows.indexOf(r) + 1;
        const others = same.filter((n) => n !== rowNo).join(", ");
        add(
          r.key,
          "error",
          err(
            `Duplicate: ${student.fullName} is also in row ${others}.`,
            `مكرر: ${student.fullName} موجود أيضاً في الصف ${others}.`,
          ),
        );
      }
      if (r.how === "similar")
        add(
          r.key,
          "warning",
          err(
            `Matched by similar name to ${student.fullName} — please confirm.`,
            `تمت المطابقة باسم مشابه لـ ${student.fullName} — يرجى التأكيد.`,
          ),
        );
      if (r.how === "id" && r.name.trim() && nameSimilarity(r.name, student.fullName) < 0.5)
        add(
          r.key,
          "warning",
          err(
            `ID matches ${student.fullName}, but the name on the sheet differs.`,
            `الرقم يطابق ${student.fullName}، لكن الاسم في الورقة مختلف.`,
          ),
        );
      const old = ctx.existing[student.id];
      const parsed = parseMarks(r.marks);
      if (old !== undefined && parsed.value !== null && parsed.value !== old)
        add(
          r.key,
          "warning",
          err(`Replaces the saved mark ${old}.`, `يستبدل الدرجة المحفوظة ${old}.`),
        );
    }

    const parsed = parseMarks(r.marks);
    if (parsed.error) add(r.key, "error", parsed.error);
    else if (parsed.value !== null) {
      if (parsed.value < 0)
        add(r.key, "error", err("Marks cannot be negative.", "لا يمكن أن تكون الدرجات سالبة."));
      else if (parsed.value > ctx.maxMarks)
        add(
          r.key,
          "error",
          err(`Marks cannot exceed ${ctx.maxMarks}.`, `لا يمكن أن تتجاوز الدرجات ${ctx.maxMarks}.`),
        );
    }

    if (subjectLooksDifferent(r.subject, ctx.subjectName))
      add(
        r.key,
        "warning",
        err(
          `Sheet says “${r.subject}”, this exam is ${ctx.subjectName}.`,
          `الورقة تقول «${r.subject}»، وهذا الامتحان ${ctx.subjectName}.`,
        ),
      );
  });
  return out;
}

export interface ImportSummary {
  total: number;
  errors: number;
  warnings: number;
  ready: number;
  unmatched: number;
}

export function summarize(
  rows: readonly ImportRow[],
  issues: ReadonlyMap<string, RowIssue[]>,
): ImportSummary {
  let errors = 0;
  let warnings = 0;
  let unmatched = 0;
  for (const r of rows) {
    const list = issues.get(r.key) ?? [];
    if (list.some((i) => i.level === "error")) errors++;
    else if (list.some((i) => i.level === "warning")) warnings++;
    if (!r.matchedId) unmatched++;
  }
  return { total: rows.length, errors, warnings, unmatched, ready: rows.length - errors };
}

/** Marks to save. Throws if any row still has an error, so a bad mark can never be stored. */
export function marksToSave(
  rows: readonly ImportRow[],
  issues: ReadonlyMap<string, RowIssue[]>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    if ((issues.get(r.key) ?? []).some((i) => i.level === "error"))
      throw new Error(
        err(
          "Fix or remove the rows marked in red before saving.",
          "أصلح الصفوف المميزة بالأحمر أو أزلها قبل الحفظ.",
        ),
      );
    const parsed = parseMarks(r.marks);
    if (r.matchedId && parsed.value !== null) out[r.matchedId] = parsed.value;
  }
  return out;
}

/* --------------------------- file limits (shared) --------------------------- */

export const IMPORT_ACCEPT = ["image/jpeg", "image/png", "application/pdf"] as const;
export const IMPORT_MAX_BYTES = 6 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 500;

/* --------------------------- CSV import (no OCR) --------------------------- */

const normHeader = (h: string) => h.toLowerCase().replace(/[\s_]+/g, "");
const ID_HEADERS = new Set([
  "admissionno",
  "admissionnumber",
  "id",
  "studentid",
  "studentnumber",
  "no",
]);
const NAME_HEADERS = new Set(["name", "fullname", "student", "studentname"]);
const MARKS_HEADERS = new Set(["marks", "mark", "score", "result"]);

export interface ParsedMarksCSV {
  /** Rows ready for buildRows(); rows with no marks are skipped, not kept. */
  rows: ExtractedRow[];
  /** Problems with the file itself (bad header, skipped rows, too many rows). */
  errors: string[];
  /** Rows left out because the marks cell was empty. */
  skippedEmpty: number;
}

const csvEscape = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/**
 * A marks template with every student of the class already listed, so the
 * teacher only fills in the marks column — the same idea as bulk import.
 * The file must use the columns: admissionNo, name, marks.
 */
export function marksCSVTemplate(students: readonly Student[]): string {
  const lines = ["admissionNo,name,marks"];
  for (const s of students)
    lines.push([csvEscape(s.admissionNo), csvEscape(s.fullName), ""].join(","));
  return lines.join("\n") + "\n";
}

/**
 * Reads a marks CSV the teacher typed by hand (Excel, Sheets, or any text
 * editor). Header row, case-insensitive: admissionNo / id, name, marks.
 * A student is found by admission number first, then by name — the same
 * matching the OCR path uses. Rows with an empty marks cell are skipped
 * (the teacher only fills in the students who sat the exam); a row with
 * neither a name nor an ID is reported and skipped.
 */
export function parseMarksCSV(text: string, subjectName: string): ParsedMarksCSV {
  const clean = text.replace(/^\uFEFF/, "");
  const table = parseCSV(clean).filter((r) => r.some((c) => c.trim() !== ""));
  const errors: string[] = [];
  if (table.length === 0)
    return { rows: [], errors: [err("The file is empty.", "الملف فارغ.")], skippedEmpty: 0 };

  const header = (table[0] ?? []).map(normHeader);
  const idIdx = header.findIndex((h) => ID_HEADERS.has(h));
  const nameIdx = header.findIndex((h) => NAME_HEADERS.has(h));
  const marksIdx = header.findIndex((h) => MARKS_HEADERS.has(h));
  if (marksIdx === -1)
    return {
      rows: [],
      errors: [
        err(
          "The file needs a 'marks' column (admissionNo, name, marks).",
          "يحتاج الملف إلى عمود 'marks' (admissionNo, name, marks).",
        ),
      ],
      skippedEmpty: 0,
    };
  if (idIdx === -1 && nameIdx === -1)
    return {
      rows: [],
      errors: [
        err(
          "The file needs an 'admissionNo' or a 'name' column.",
          "يحتاج الملف إلى عمود 'admissionNo' أو 'name'.",
        ),
      ],
      skippedEmpty: 0,
    };

  const rows: ExtractedRow[] = [];
  let skippedEmpty = 0;
  for (let i = 1; i < table.length; i++) {
    const line = table[i] ?? [];
    const cell = (idx: number) => (idx === -1 ? "" : (line[idx] ?? "").trim());
    const studentId = cell(idIdx);
    const name = cell(nameIdx);
    const marks = cell(marksIdx);
    if (!studentId && !name) {
      errors.push(
        err(
          `Row ${i + 1}: no student name or ID — skipped.`,
          `الصف ${i + 1}: لا اسم طالب ولا رقم — تم تخطيه.`,
        ),
      );
      continue;
    }
    if (!marks) {
      skippedEmpty++;
      continue;
    }
    rows.push({ name, studentId, subject: subjectName, marks });
  }
  if (rows.length > IMPORT_MAX_ROWS) {
    return {
      rows: [],
      errors: [
        err(
          `Too many rows (${rows.length}). The maximum is ${IMPORT_MAX_ROWS}.`,
          `صفوف كثيرة جداً (${rows.length}). الحد الأقصى ${IMPORT_MAX_ROWS}.`,
        ),
      ],
      skippedEmpty: 0,
    };
  }
  return { rows, errors, skippedEmpty };
}
