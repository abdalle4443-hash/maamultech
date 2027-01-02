import type { AppState, Gender, Scholarship, Student } from "./types";

/**
 * Bulk student registration from a CSV file (§10).
 *
 * Columns (header row, case-insensitive): fullName, gender, class, scholarship,
 * sponsor, guardianName, phone, address, boarding, employeeSponsored.
 * Phase 35 madrasa: an optional juz (or xifdiJuz / xifdi) column carries the
 * memorised juz count 0–30. School files without it import exactly as before.
 * - class and sponsor are matched by NAME (case-insensitive).
 * - gender: Male / Female. scholarship: None / Half / Full / Free (empty = None).
 * - boarding / employeeSponsored: yes / no (empty = no).
 * Every row is validated before anything is saved; rows with errors are listed
 * and skipped, valid rows are imported at once.
 */

export const STUDENT_CSV_HEADERS = [
  "fullName",
  "gender",
  "class",
  "scholarship",
  "sponsor",
  "guardianName",
  "phone",
  "address",
  "boarding",
  "employeeSponsored",
] as const;

/** Minimal CSV parser: quoted fields, embedded commas, escaped quotes, CRLF. */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i += 1;
        }
      } else {
        field += ch;
        i += 1;
      }
    } else if (ch === '"') {
      inQuotes = true;
      i += 1;
    } else if (ch === ",") {
      pushField();
      i += 1;
    } else if (ch === "\n") {
      pushRow();
      i += 1;
    } else if (ch === "\r") {
      i += 1;
    } else {
      field += ch;
      i += 1;
    }
  }
  if (field.length > 0 || row.length > 0) pushRow();
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export interface ValidStudentRow {
  fullName: string;
  gender: Gender;
  classId: string;
  scholarship: Scholarship;
  sponsorId: string | null;
  guardianName: string;
  phone: string;
  address: string;
  boarding: boolean;
  employeeSponsored: boolean;
  /** Phase 35 madrasa: memorised juz 0–30, only when the column is present. */
  xifdiJuz?: number;
}

export interface ParsedStudentRow {
  /** 1-based line number in the file (header = 1). */
  line: number;
  fullName: string;
  errors: string[];
  data: ValidStudentRow | null;
}

function parseYesNo(value: string): boolean {
  return ["yes", "true", "1", "y"].includes(value.trim().toLowerCase());
}

export function parseStudentsCSV(text: string, s: AppState): ParsedStudentRow[] {
  const rows = parseCSV(text);
  if (rows.length === 0) return [];
  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const index = (name: string) => header.indexOf(name.toLowerCase());
  const get = (row: string[], name: string) => {
    const i = index(name);
    return i >= 0 ? (row[i] ?? "").trim() : "";
  };
  const seen = new Set<string>();
  const out: ParsedStudentRow[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    const line = r + 1;
    const errors: string[] = [];
    const fullName = get(row, "fullName");
    if (!fullName) errors.push("Full name is required.");
    const genderRaw = get(row, "gender");
    const gender =
      genderRaw.toLowerCase() === "male"
        ? "Male"
        : genderRaw.toLowerCase() === "female"
          ? "Female"
          : null;
    if (!gender) errors.push(`Gender must be Male or Female (got "${genderRaw}").`);
    const className = get(row, "class");
    const classId =
      s.classes.find((c) => c.name.toLowerCase() === className.toLowerCase())?.id ??
      s.classes.find((c) => c.id === className)?.id ??
      "";
    if (!className) errors.push("Class is required.");
    else if (!classId) errors.push(`Class "${className}" does not exist.`);
    const scholarshipRaw = get(row, "scholarship") || "None";
    const scholarship = (["None", "Half", "Full", "Free"] as const).find(
      (x) => x.toLowerCase() === scholarshipRaw.toLowerCase(),
    );
    if (!scholarship)
      errors.push(`Scholarship must be None, Half, Full or Free (got "${scholarshipRaw}").`);
    const sponsorName = get(row, "sponsor");
    const sponsorId = sponsorName
      ? (s.sponsors.find((x) => x.name.toLowerCase() === sponsorName.toLowerCase())?.id ?? "")
      : null;
    if (sponsorName && !sponsorId) errors.push(`Sponsor "${sponsorName}" does not exist.`);
    // Phase 35: optional madrasa xifdi column (juz / xifdiJuz / xifdi).
    const juzRaw = get(row, "juz") || get(row, "xifdiJuz") || get(row, "xifdi");
    let xifdiJuz: number | undefined;
    if (juzRaw !== "") {
      const n = Number(juzRaw);
      if (!Number.isInteger(n) || n < 0 || n > 30)
        errors.push(`Juz (xifdi) must be a whole number from 0 to 30 (got "${juzRaw}").`);
      else xifdiJuz = n;
    }
    const guardianName = get(row, "guardianName");
    if (!guardianName) errors.push("Guardian name is required.");
    const phone = get(row, "phone");
    if (!phone) errors.push("Phone is required.");
    const key = `${fullName.toLowerCase()}|${phone.replace(/\D/g, "")}`;
    if (fullName && phone) {
      // Only valid rows claim the key: a bad row must not block a good twin.
      if (errors.length === 0) {
        if (seen.has(key)) errors.push("Duplicate of another row in this file.");
        seen.add(key);
      }
      if (
        s.students.some(
          (st) =>
            st.fullName.toLowerCase() === fullName.toLowerCase() &&
            st.phone.replace(/\D/g, "") === phone.replace(/\D/g, ""),
        )
      ) {
        errors.push("A student with this name and phone already exists.");
      }
    }
    out.push({
      line,
      fullName: fullName || "(no name)",
      errors,
      data:
        errors.length === 0
          ? {
              fullName,
              gender: gender as Gender,
              classId,
              scholarship: scholarship as Scholarship,
              sponsorId,
              guardianName,
              phone,
              address: get(row, "address"),
              boarding: parseYesNo(get(row, "boarding")),
              employeeSponsored: parseYesNo(get(row, "employeeSponsored")),
              ...(xifdiJuz !== undefined ? { xifdiJuz } : {}),
            }
          : null,
    });
  }
  return out;
}

/** Downloadable template: header + 2 example rows to replace. */
export function studentsCSVTemplate(s: AppState): string {
  const className = s.classes[0]?.name ?? "Grade 1";
  const sponsorName = s.sponsors[0]?.name ?? "";
  const lines = [
    STUDENT_CSV_HEADERS.join(","),
    `Ahmed Hassan Ali,Male,${className},None,,Hassan Ali,+252 61 000 0001,,no,no`,
    `Fadumo Abdi Warsame,Female,${className},Half,${sponsorName},Abdi Warsame,+252 61 000 0002,,no,no`,
  ];
  return lines.join("\n") + "\n";
}

/** Next academic year from "2026–2027" → "2027–2028" (unchanged when unparsable). */
export function nextAcademicYear(current: string): string {
  const m = current.match(/(\d{4})\D+(\d{4})/);
  if (!m) return current;
  return `${Number(m[1]) + 1}–${Number(m[2]) + 1}`;
}

/**
 * Year-end promotion (§10). Moves every student of one class to a target class,
 * except the ones marked repeat (they stay). Each moved student gets a history
 * entry; the school's academic year is updated. Pure — returns the new values.
 */
export function applyPromotion(
  s: AppState,
  opts: {
    classId: string;
    targetClassId: string;
    repeatIds: Set<string>;
    newAcademicYear: string;
    date?: string;
  },
): { students: Student[]; academicYear: string; moved: number; repeated: number } {
  const fromName = s.classes.find((c) => c.id === opts.classId)?.name ?? "—";
  const toName = s.classes.find((c) => c.id === opts.targetClassId)?.name ?? "—";
  const date = opts.date ?? new Date().toISOString().slice(0, 10);
  let moved = 0;
  let repeated = 0;
  const students = s.students.map((st) => {
    if (st.classId !== opts.classId) return st;
    if (opts.repeatIds.has(st.id)) {
      repeated += 1;
      return st;
    }
    moved += 1;
    return {
      ...st,
      classId: opts.targetClassId,
      history: [
        ...(st.history ?? []),
        {
          date,
          kind: "promotion" as const,
          text: `Promoted from ${fromName} to ${toName} (${opts.newAcademicYear})`,
        },
      ],
    };
  });
  return { students, academicYear: opts.newAcademicYear, moved, repeated };
}
