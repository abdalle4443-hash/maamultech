import { createEmptyState } from "./seed";
import type { AppState } from "./types";

/** Return only the linked student's learning and fee information. */
export function projectStudentWorkspace(state: AppState, linkedStudentIds: string[]): AppState {
  const ids = new Set(linkedStudentIds);
  const students = (state.students ?? [])
    .filter((student) => ids.has(student.id))
    .map((student) => ({
      ...student,
      guardianName: "",
      phone: "",
      address: "",
      sponsorId: null,
    }));
  const studentIds = new Set(students.map((student) => student.id));
  const classIds = new Set(students.map((student) => student.classId));
  const classes = (state.classes ?? []).filter((item) => classIds.has(item.id));
  const attendance = (state.attendance ?? []).flatMap((record) => {
    const entries = Object.fromEntries(
      Object.entries(record.entries ?? {}).filter(([id]) => studentIds.has(id)),
    );
    return Object.keys(entries).length ? [{ ...record, entries }] : [];
  });
  const exams = (state.exams ?? []).flatMap((exam) => {
    const marks = Object.fromEntries(
      Object.entries(exam.marks ?? {}).filter(([id]) => studentIds.has(id)),
    );
    return Object.keys(marks).length ? [{ ...exam, marks }] : [];
  });
  const invoices = (state.invoices ?? [])
    .filter((invoice) => studentIds.has(invoice.studentId))
    .map((invoice) => ({ ...invoice, address: "", reference: "", location: "" }));
  const invoiceIds = new Set(invoices.map((invoice) => invoice.id));
  const payments = (state.payments ?? [])
    .filter((payment) => invoiceIds.has(payment.invoiceId))
    .map((payment) => ({ ...payment, reference: "", note: "" }));

  return {
    ...createEmptyState(),
    school: state.school,
    academicYear: state.academicYear,
    students,
    classes,
    attendance,
    exams,
    invoices,
    payments,
    // Phase 35: the student's own xifdi history only.
    xifdiRecords: (state.xifdiRecords ?? []).filter((r) => studentIds.has(r.studentId)),
  };
}
