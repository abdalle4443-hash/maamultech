/**
 * Phase 7 — report card, merit list and exam results dashboard (pure logic).
 *
 * An "exam set" is all exams of one class that share a name (e.g. all the
 * "Midterm" exams of Class 1, one per subject). Nothing here is hardcoded to
 * 7 subjects: the set is whatever subjects the class actually has exams for.
 * Follows the spec in goals/sanabil-style-school-management-system/files/
 * report-card-merit-list-spec.md.
 */
import { gradeLabelForOrg, type GradeLabelLang } from "./madrasa";
import { round2, sortStudentsByAdmissionNo } from "./school";
import type { AppState, Exam, OrgType, Student } from "./types";

/** A student counts as active unless explicitly deactivated (Phase 7). */
export function isStudentActive(s: Student): boolean {
  return s.isActive !== false;
}

export interface SubjectMark {
  subjectId: string;
  subjectName: string;
  /** null = no mark recorded (student did not sit this subject). */
  marks: number | null;
  maxMarks: number;
  pct: number | null;
  grade: string | null;
}

export interface ReportCard {
  student: Student;
  className: string;
  examName: string;
  subjects: SubjectMark[];
  /** Sum of marks the student actually sat. */
  total: number;
  /** Sum of max marks over all subjects in the set. */
  maxTotal: number;
  /** Average % over the subjects the student sat (null = sat nothing). */
  avgPct: number | null;
  overallGrade: string | null;
  /** Class position by avgPct; ties share a position (1, 2, 2, 4). 0 = not ranked. */
  position: number;
  /** Attendance % across all daily records for this class (null = no records). */
  attendancePct: number | null;
  /** True when the student sat none of the subjects in the set. */
  didNotSit: boolean;
  /** True when avgPct < 50 (grade F). */
  failed: boolean;
}

/** Exams of one class that share one name, in subject order. */
export function examsInSet(state: AppState, classId: string, examName: string): Exam[] {
  return state.exams
    .filter((e) => e.classId === classId && e.name === examName)
    .sort((a, b) => {
      const sa = state.subjects.find((s) => s.id === a.subjectId)?.name ?? "";
      const sb = state.subjects.find((s) => s.id === b.subjectId)?.name ?? "";
      return sa.localeCompare(sb);
    });
}

/** Distinct exam-set names that exist for a class, newest exam date first. */
export function examSetNames(state: AppState, classId: string): string[] {
  const names = new Map<string, string>();
  for (const e of state.exams.filter((x) => x.classId === classId)) {
    if (!names.has(e.name) || (names.get(e.name) ?? "") < e.date) names.set(e.name, e.date);
  }
  return [...names.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([n]) => n);
}

/** Attendance % of one student from daily records (Present counts, Late counts
 *  as half, Absent 0; Excused is excluded, like the existing rate calc). */
export function attendancePctForStudent(
  state: AppState,
  studentId: string,
  classId?: string,
): number | null {
  let present = 0;
  let counted = 0;
  for (const record of state.attendance) {
    if (classId && record.classId !== classId) continue;
    const status = record.entries[studentId];
    if (!status || status === "Excused") continue;
    counted += 1;
    if (status === "Present") present += 1;
    else if (status === "Late") present += 0.5;
  }
  if (counted === 0) return null;
  return round2((present / counted) * 100);
}

function rankPositions(cards: ReportCard[]): void {
  const ranked = cards
    .filter((c) => c.avgPct !== null)
    .sort((a, b) => (b.avgPct ?? 0) - (a.avgPct ?? 0));
  let position = 0;
  let prevAvg: number | null = null;
  ranked.forEach((card, i) => {
    if (card.avgPct !== prevAvg) {
      position = i + 1;
      prevAvg = card.avgPct;
    }
    card.position = position;
  });
}

/** One printable card per active student of the class for an exam set. */
export function buildReportCards(
  state: AppState,
  classId: string,
  examName: string,
  orgType: OrgType = "school",
  lang: GradeLabelLang = "ar",
): ReportCard[] {
  const exams = examsInSet(state, classId, examName);
  const className = state.classes.find((c) => c.id === classId)?.name ?? "";
  const students = sortStudentsByAdmissionNo(
    state.students.filter((s) => s.classId === classId && isStudentActive(s)),
  );
  const cards: ReportCard[] = students.map((student) => {
    const subjects: SubjectMark[] = exams.map((exam) => {
      const raw = exam.marks?.[student.id];
      const marks = typeof raw === "number" ? raw : null;
      const pct = marks === null ? null : round2((marks / exam.maxMarks) * 100);
      return {
        subjectId: exam.subjectId,
        subjectName: state.subjects.find((s) => s.id === exam.subjectId)?.name ?? "",
        marks,
        maxMarks: exam.maxMarks,
        pct,
        grade: pct === null ? null : gradeLabelForOrg(pct, orgType, lang),
      };
    });
    const sat = subjects.filter((s) => s.marks !== null);
    const total = round2(sat.reduce((a, s) => a + (s.marks ?? 0), 0));
    const maxTotal = exams.reduce((a, e) => a + e.maxMarks, 0);
    const avgPct =
      sat.length === 0 ? null : round2(sat.reduce((a, s) => a + (s.pct ?? 0), 0) / sat.length);
    return {
      student,
      className,
      examName,
      subjects,
      total,
      maxTotal,
      avgPct,
      overallGrade: avgPct === null ? null : gradeLabelForOrg(avgPct, orgType, lang),
      position: 0,
      attendancePct: attendancePctForStudent(state, student.id, classId),
      didNotSit: sat.length === 0,
      failed: avgPct !== null && avgPct < 50,
    };
  });
  rankPositions(cards);
  return cards;
}

/** Merit list: the class ranked by average, best first (top N). */
export function meritList(
  state: AppState,
  classId: string,
  examName: string,
  top = 10,
  orgType: OrgType = "school",
  lang: GradeLabelLang = "ar",
): ReportCard[] {
  return buildReportCards(state, classId, examName, orgType, lang)
    .filter((c) => c.avgPct !== null)
    .sort((a, b) => (b.avgPct ?? 0) - (a.avgPct ?? 0))
    .slice(0, top);
}

/** Class mean score for a set of report cards, over the students who sat at
 *  least one subject (so it matches the class average %): the mean of their
 *  totals, rounded to a whole mark, the set's max total, and the mean of
 *  their average % (null when nobody sat). Did-not-sit students (total 0)
 *  are excluded, otherwise the mean total would disagree with the mean %. */
export function classMeanScore(cards: ReportCard[]): {
  meanTotal: number;
  maxTotal: number;
  meanPct: number | null;
} {
  const maxTotal = cards[0]?.maxTotal ?? 0;
  const sat = cards.filter((c) => !c.didNotSit);
  if (sat.length === 0) return { meanTotal: 0, maxTotal, meanPct: null };
  return {
    meanTotal: Math.round(sat.reduce((a, c) => a + c.total, 0) / sat.length),
    maxTotal,
    meanPct: round2(sat.reduce((a, c) => a + (c.avgPct ?? 0), 0) / sat.length),
  };
}

/** Full ranked order for the merit-list table: ranked students best first
 *  (ties share a position, so they keep admission order between them);
 *  students who did not sit go last, in admission order. */
export function sortMeritCards(cards: ReportCard[]): ReportCard[] {
  return [...cards].sort((a, b) => {
    if (a.position === 0 && b.position === 0) return 0;
    if (a.position === 0) return 1;
    if (b.position === 0) return -1;
    return a.position - b.position;
  });
}

/** Merit-list search: matches student name or admission number,
 *  case-insensitive; an empty query returns the cards unchanged (in order). */
export function filterMeritCards(cards: ReportCard[], query: string): ReportCard[] {
  const term = query.trim().toLowerCase();
  if (!term) return cards;
  return cards.filter(
    (c) =>
      c.student.fullName.toLowerCase().includes(term) ||
      c.student.admissionNo.toLowerCase().includes(term),
  );
}

export interface ExamResultsSummary {
  className: string;
  examName: string;
  totalStudents: number;
  satCount: number;
  passedCount: number;
  failedCount: number;
  notSatCount: number;
  /** Class average % across students who sat at least one subject. */
  classAvgPct: number | null;
  notSat: ReportCard[];
  failed: ReportCard[];
  passed: ReportCard[];
  cards: ReportCard[];
}

/** The exam results dashboard for one class + exam set. */
export function examResultsSummary(
  state: AppState,
  classId: string,
  examName: string,
  orgType: OrgType = "school",
  lang: GradeLabelLang = "ar",
): ExamResultsSummary {
  const cards = buildReportCards(state, classId, examName, orgType, lang);
  const sat = cards.filter((c) => !c.didNotSit);
  const classAvgPct =
    sat.length === 0 ? null : round2(sat.reduce((a, c) => a + (c.avgPct ?? 0), 0) / sat.length);
  return {
    className: cards[0]?.className ?? "",
    examName,
    totalStudents: cards.length,
    satCount: sat.length,
    passedCount: sat.filter((c) => !c.failed).length,
    failedCount: sat.filter((c) => c.failed).length,
    notSatCount: cards.filter((c) => c.didNotSit).length,
    classAvgPct,
    notSat: cards.filter((c) => c.didNotSit),
    failed: sat.filter((c) => c.failed),
    passed: sat.filter((c) => !c.failed),
    cards,
  };
}

/** School-wide top 10: each class's exam set with this name, ranked by
 *  average across the whole school. */
export function schoolTop10(
  state: AppState,
  examName: string,
  top = 10,
  orgType: OrgType = "school",
  lang: GradeLabelLang = "ar",
): ReportCard[] {
  const all: ReportCard[] = [];
  for (const cls of state.classes) {
    if (examsInSet(state, cls.id, examName).length === 0) continue;
    all.push(...buildReportCards(state, cls.id, examName, orgType, lang));
  }
  return all
    .filter((c) => c.avgPct !== null)
    .sort((a, b) => (b.avgPct ?? 0) - (a.avgPct ?? 0))
    .slice(0, top);
}

/** Class averages for every class that has this exam set. */
export function classAverages(
  state: AppState,
  examName: string,
): { className: string; avgPct: number | null; satCount: number; totalStudents: number }[] {
  return state.classes
    .map((cls) => {
      const s = examResultsSummary(state, cls.id, examName);
      return {
        className: cls.name,
        avgPct: s.classAvgPct,
        satCount: s.satCount,
        totalStudents: s.totalStudents,
      };
    })
    .filter(
      (r) =>
        r.totalStudents > 0 &&
        examsInSet(state, state.classes.find((c) => c.name === r.className)?.id ?? "", examName)
          .length > 0,
    );
}
