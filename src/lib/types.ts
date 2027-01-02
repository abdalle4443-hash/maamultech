export type Gender = "Male" | "Female";
export type Scholarship = "None" | "Half" | "Full" | "Free";
export type SponsorType = "Charity" | "Community" | "Individual" | "Company";
export type PaymentMethod = "Cash" | "E-Dahab" | "Zaad" | "Bank" | "Others";
export type AttendanceStatus = "Present" | "Absent" | "Late" | "Excused";
export type InvoiceStatus = "Unpaid" | "Partial" | "Paid";

export const GENDERS: Gender[] = ["Male", "Female"];
export const SCHOLARSHIPS: Scholarship[] = ["None", "Half", "Full", "Free"];
export const SPONSOR_TYPES: SponsorType[] = ["Charity", "Community", "Individual", "Company"];
export const PAYMENT_METHODS: PaymentMethod[] = ["Cash", "E-Dahab", "Zaad", "Bank", "Others"];
export const ATTENDANCE_STATUSES: AttendanceStatus[] = ["Present", "Absent", "Late", "Excused"];

export interface ClassRoom {
  id: string;
  name: string;
}

export interface Subject {
  id: string;
  name: string;
}

export type OrgType = "school" | "madrasa";

export interface Student {
  id: string;
  admissionNo: string;
  fullName: string;
  gender: Gender;
  classId: string;
  scholarship: Scholarship;
  sponsorId: string | null;
  guardianName: string;
  phone: string;
  address: string;
  /** Madrasa (Phase 33): the surah the student is currently on
   *  ("Suuradda hadda"). Phase 36: chosen from the 114 surahs and stored
   *  as e.g. "67. الملك (Al-Mulk)"; older free-text values still display. */
  currentSurah?: string;
  /** Madrasa (Phase 35): juz of the Qur'aan memorised (xifdi), 0–30,
   *  as registered/imported. Later teacher updates live in
   *  AppState.xifdiRecords and override this starting value. */
  xifdiJuz?: number;
  /** Bus the student rides (§11), if any. */
  busId?: string | null;
  /** Lives in school boarding (shown in the sponsored-students view). */
  boarding?: boolean;
  /** Child of a staff member, sponsored by the school. */
  employeeSponsored?: boolean;
  /** Year-end promotions and other milestones (see §10). */
  history?: StudentHistoryEntry[];
  /** Phase 7: false = inactive student (shown in the Inactive tab). Undefined = active. */
  isActive?: boolean;
  /** Phase 38: date (YYYY-MM-DD) the system deactivated this student for
   *  3 consecutive fully-absent weeks. Cleared on manual reactivation. */
  autoDeactivatedAt?: string;
  /** Phase 38: date an admin last reactivated this student. Only absence
   *  after this date can auto-deactivate them again. */
  reactivatedAt?: string;
  /** Phase 7: id of the student's photo in the uploaded-files store, if any. */
  photoFileId?: string | null;
  createdAt: string;
}

export interface StudentHistoryEntry {
  date: string;
  kind: "promotion";
  text: string;
}

export interface Sponsor {
  id: string;
  name: string;
  type: SponsorType;
  phone: string;
  createdAt: string;
}

export interface ServiceCategory {
  id: string;
  name: string;
}

export interface Service {
  id: string;
  categoryId: string;
  name: string;
  unit: string;
  defaultPrice: number;
}

export interface InvoiceLine {
  id: string;
  serviceId: string | null;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  taxPct: number;
}

export interface Invoice {
  id: string;
  number: string;
  studentId: string;
  address: string;
  reference: string;
  location: string;
  date: string;
  requiredDate: string;
  lines: InvoiceLine[];
  discount: number;
  batchId: string | null;
  /** Sponsor responsible for this invoice (set when a sponsor pays it). */
  sponsorId?: string | null;
  createdAt: string;
}

export interface Payment {
  id: string;
  number: string;
  invoiceId: string;
  amount: number;
  method: PaymentMethod;
  date: string;
  reference: string;
  note: string;
  /** Set when the payment was made by a sponsor (see §9). */
  sponsorId?: string | null;
  /** How much of this payment was drawn from the sponsor's deposit. */
  fromDeposit?: number;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  classId: string;
  date: string;
  entries: Record<string, AttendanceStatus>;
  /** Optional reason per student, only used when the status is Excused
   *  (an approved absence with a valid reason). */
  reasons?: Record<string, string>;
  /** Optional arrival time per student ("HH:MM"), used with the late-arrival
   *  threshold (§13). */
  arrivedAt?: Record<string, string>;
  savedAt: string;
  /** Phase 7: when the teacher pressed Save/Update (ISO datetime). The edit
   *  window (AttendanceSettings.editWindowMinutes) runs from this moment. */
  submittedAt?: string;
  /** Phase 7: admin re-opened this record after the edit window expired. */
  reopened?: boolean;
}

/** An absence / discipline case for one student (§13). */
export type AttendanceCaseKind = "Absence" | "Discipline" | "Other";
export const ATTENDANCE_CASE_KINDS: AttendanceCaseKind[] = ["Absence", "Discipline", "Other"];
export type AttendanceCaseStatus = "open" | "resolved";
export interface AttendanceCase {
  id: string;
  studentId: string;
  kind: AttendanceCaseKind;
  title: string;
  status: AttendanceCaseStatus;
  /** Follow-up notes, newest last. */
  notes: { date: string; text: string }[];
  createdAt: string;
  resolvedAt: string | null;
}

/** Attendance taken during an exam, separate from daily attendance (§13). */
export interface ExamAttendanceRecord {
  id: string;
  examId: string;
  date: string;
  entries: Record<string, AttendanceStatus>;
  reasons?: Record<string, string>;
  savedAt: string;
}

/** School Admin configuration for attendance (§13). */
export interface AttendanceSettings {
  /** Minutes after the 07:30 bell after which an arrival counts as Late. */
  lateThresholdMinutes: number;
  /** Which of the 4 statuses appear in the marking UI. */
  enabledStatuses: AttendanceStatus[];
  /** Attendance % below which a student automatically gets a warning (§Phase 3). */
  lowAttendanceWarningPct: number;
  /** Phase 7: minutes after submit during which a teacher may still edit the
   *  record. Default 20; the school admin can change it in Settings. */
  editWindowMinutes: number;
}

export interface Exam {
  id: string;
  name: string;
  classId: string;
  subjectId: string;
  maxMarks: number;
  date: string;
  marks: Record<string, number>;
}

/** Phase 7: submission deadline for one exam set — all exams of one class
 *  that share a name (e.g. "Midterm" for Class 1). After the deadline
 *  teachers cannot enter or edit marks until the admin re-opens it. */
export interface ExamDeadline {
  id: string;
  classId: string;
  /** Exam name the deadline applies to (matches Exam.name). */
  examName: string;
  /** Deadline date ("YYYY-MM-DD"). Marks lock at the end of this day. */
  deadline: string;
  /** Admin re-opened this exam set after the deadline. */
  reopened: boolean;
  createdAt: string;
}

export interface TimetableEntry {
  id: string;
  classId: string;
  academicYear: string;
  term: string;
  day: string;
  period: number;
  subjectId: string;
  teacherId: string;
  room: string;
}

export type StaffAttendanceStatus = "Present" | "Absent" | "Late" | "Leave";
export interface StaffAttendanceRecord {
  id: string;
  employeeId: string;
  date: string;
  status: StaffAttendanceStatus;
  note: string;
  savedAt: string;
}

export interface Employee {
  id: string;
  fullName: string;
  role: string;
  phone: string;
  salary: number;
  startDate: string;
  /** Contact email (used for teachers). */
  email?: string;
  /** Subject ids this teacher teaches (teachers only). */
  subjects?: string[];
  /** Class ids this teacher is assigned to (teachers only). */
  classIds?: string[];
  /** Phase 8: id of the teacher's photo in the uploaded-files store, if any. */
  photoFileId?: string | null;
}

/** Phase 8: a homework / class assignment created by a teacher. */
export interface Assignment {
  id: string;
  classId: string;
  subjectId: string;
  /** Short title, e.g. "Exercise 5" or "Read chapter 3". */
  title: string;
  /** Topic / description of what the students must do. */
  topic: string;
  /** Due date ("YYYY-MM-DD"). Defaults to tomorrow when created. */
  dueDate: string;
  /** Employee id of the teacher who created it. */
  createdBy: string;
  createdAt: string;
}

/** Phase 8: whether one student submitted one assignment (the teacher marks
 *  a tick for submitted, a cross for not submitted). */
export interface AssignmentSubmission {
  id: string;
  assignmentId: string;
  studentId: string;
  submitted: boolean;
  markedAt: string;
  /** Employee id of the teacher who marked it. */
  markedBy: string;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  copies: number;
}

export interface Loan {
  id: string;
  bookId: string;
  studentId: string;
  lentOn: string;
  dueOn: string;
  returnedOn: string | null;
}

export interface BankAccount {
  id: string;
  name: string;
  bankName: string;
  accountNo: string;
  openingBalance: number;
}

export type BankTxnType = "Deposit" | "Withdrawal" | "Transfer";

export interface BankTxn {
  id: string;
  type: BankTxnType;
  accountId: string;
  toAccountId: string | null;
  amount: number;
  date: string;
  note: string;
  /** Withdrawals only: true when the money was spent (an expense), false/absent
   *  when it was simply moved out of the bank (e.g. to cash). */
  isExpense?: boolean;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string;
  items: string;
}

export type DocumentType =
  "Birth certificate" | "Report" | "Photo" | "ID copy" | "Letter" | "Other";
export const DOCUMENT_TYPES: DocumentType[] = [
  "Birth certificate",
  "Report",
  "Photo",
  "ID copy",
  "Letter",
  "Other",
];

/** A record of a document held by the school. No file bytes are stored — this
 *  app has no online file storage yet, so the record describes the paper/electronic
 *  file and where it is kept. */
export interface SchoolDocument {
  id: string;
  name: string;
  type: DocumentType;
  studentId: string | null;
  date: string;
  notes: string;
  createdAt: string;
}

export type PurchaseOrderStatus = "Ordered" | "Received" | "Cancelled";
export const PURCHASE_ORDER_STATUSES: PurchaseOrderStatus[] = ["Ordered", "Received", "Cancelled"];

/** An employment contract for one staff member (Phase 3 — Sanabil HR Contracts). */
export type ContractType = "Permanent" | "Fixed term" | "Part-time";
export const CONTRACT_TYPES: ContractType[] = ["Permanent", "Fixed term", "Part-time"];

export interface EmploymentContract {
  id: string;
  employeeId: string;
  type: ContractType;
  startDate: string;
  /** Null for open-ended (Permanent) contracts. */
  endDate: string | null;
  salary: number;
  notes: string;
  createdAt: string;
}

/** A goods received note: proof that a purchase order's goods arrived
 *  (Phase 3 — Sanabil Purchasing GRN). Receiving an order marks it Received. */
export interface GoodsReceivedNote {
  id: string;
  number: string;
  purchaseOrderId: string;
  date: string;
  receivedBy: string;
  notes: string;
  createdAt: string;
}

/** Other payment types Sanabil has (Phase 3): an advance paid to an employee,
 *  a dividend paid out, or an advance received from a customer (student). */
export type ExtraPaymentKind = "Employee Advance" | "Dividends" | "Customer Advance";
export const EXTRA_PAYMENT_KINDS: ExtraPaymentKind[] = [
  "Employee Advance",
  "Dividends",
  "Customer Advance",
];

export interface ExtraPayment {
  id: string;
  number: string;
  kind: ExtraPaymentKind;
  /** Set for Employee Advance. */
  employeeId: string | null;
  /** Set for Customer Advance. */
  studentId: string | null;
  /** Person the payment is for (employee/student name, or a free-text name for Dividends). */
  name: string;
  amount: number;
  method: PaymentMethod;
  date: string;
  note: string;
  createdAt: string;
  /** Phase 33 salary advance: months of salary advanced (e.g. 2). */
  months?: number;
  /** Phase 33 salary advance: YYYY-MM months already deducted in payroll. */
  deductedMonths?: string[];
  /** Phase 33 student advance: amount already applied to invoices. */
  appliedAmount?: number;
}

/** A payment made to a supplier against received goods (Phase 3). */
export interface SupplierPayment {
  id: string;
  supplierId: string;
  amount: number;
  method: PaymentMethod;
  date: string;
  note: string;
  createdAt: string;
}

export interface PurchaseOrder {
  id: string;
  number: string;
  supplierId: string;
  items: string;
  amount: number;
  status: PurchaseOrderStatus;
  date: string;
  receivedDate: string | null;
  createdAt: string;
}

export interface StockItem {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  reorderLevel: number;
  createdAt: string;
}

export type AssetCategory = "Furniture" | "Computer" | "Equipment" | "Vehicle" | "Other";
export const ASSET_CATEGORIES: AssetCategory[] = [
  "Furniture",
  "Computer",
  "Equipment",
  "Vehicle",
  "Other",
];
export type AssetCondition = "Good" | "Fair" | "Needs repair";
export const ASSET_CONDITIONS: AssetCondition[] = ["Good", "Fair", "Needs repair"];

export interface Asset {
  id: string;
  name: string;
  category: AssetCategory;
  location: string;
  condition: AssetCondition;
  /** Purchase value (USD). Depreciation is computed from this. */
  value: number;
  /** Purchase date (ISO). Empty = unknown. */
  purchaseDate?: string;
  /** Annual straight-line depreciation rate, percent (e.g. 20 = 20%/year). */
  depreciationRatePct?: number;
  createdAt: string;
}

export type LeaveType = "Annual" | "Sick" | "Emergency";
export const LEAVE_TYPES: LeaveType[] = ["Annual", "Sick", "Emergency"];
export type LeaveStatus = "Pending" | "Approved" | "Rejected";
export const LEAVE_STATUSES: LeaveStatus[] = ["Pending", "Approved", "Rejected"];

export interface LeaveRequest {
  id: string;
  employeeId: string;
  type: LeaveType;
  fromDate: string;
  toDate: string;
  status: LeaveStatus;
  note: string;
  createdAt: string;
}

/** A recorded monthly salary payment to one employee (records only — no money
 *  moves in this app). */
export interface PayrollRecord {
  id: string;
  employeeId: string;
  month: string;
  amount: number;
  paidOn: string;
  note: string;
}

export type AccountType = "Asset" | "Income" | "Expense" | "Liability" | "Equity";
export const ACCOUNT_TYPES: AccountType[] = ["Asset", "Income", "Expense", "Liability", "Equity"];

/** A simple chart-of-accounts entry: a named account the school tracks.
 *  This is a plain list, not double-entry bookkeeping. */
export interface ChartAccount {
  id: string;
  code: string;
  name: string;
  type: AccountType;
}

/** One line of a double-entry journal entry: exactly one of debit/credit is > 0. */
export interface JournalLine {
  accountId: string;
  debit: number;
  credit: number;
}

/** A balanced double-entry journal entry (total debits = total credits, §12).
 *  "auto" entries are derived from invoices/payments/payroll/banking, not stored;
 *  "manual", "depreciation" and "closing" entries are stored in state. */
export interface JournalEntry {
  id: string;
  date: string;
  /** "YYYY-MM" of the entry date. */
  month: string;
  description: string;
  lines: JournalLine[];
  source: "manual" | "auto" | "depreciation" | "closing";
  /** Id of the payment/invoice/asset the entry came from, when there is one. */
  refId?: string;
  createdAt: string;
}

/** One month of depreciation posted for one asset (§12). */
export interface DepreciationRecord {
  id: string;
  assetId: string;
  month: string;
  amount: number;
  /** Book value of the asset after this month's depreciation. */
  bookValueAfter: number;
  journalEntryId: string;
  createdAt: string;
}

/** A closed financial year (§12). Its journal is locked until reopened. */
export interface ClosingPeriod {
  id: string;
  /** "2026" */
  year: string;
  closedAt: string;
  /** Net profit (or loss) carried to Retained earnings. */
  retainedEarnings: number;
  note: string;
}

export interface Message {
  id: string;
  studentId: string | null;
  toName: string;
  toPhone: string;
  body: string;
  channel: "WhatsApp" | "Note";
  createdAt: string;
  /** Which flow created the message (single = the one-by-one composer). */
  kind?: "single" | "absent" | "invoice" | "exam";
  /** Bulk messages only: "pending" until the user confirms they pressed send in
   *  WhatsApp; "sent" after confirmation. Single messages leave this unset. */
  status?: "sent" | "pending";
  sentAt?: string;
  /** The school date the message is about (attendance date, invoice month, exam date). */
  aboutDate?: string;
}

/** A sponsor's commitment: amount per student per period, for a date range. */
export type SponsorPromisePeriod = "Monthly" | "Term" | "Yearly";
export const SPONSOR_PROMISE_PERIODS: SponsorPromisePeriod[] = ["Monthly", "Term", "Yearly"];

export interface SponsorPromise {
  id: string;
  sponsorId: string;
  studentIds: string[];
  /** Amount per student per period. */
  amount: number;
  period: SponsorPromisePeriod;
  startDate: string;
  endDate: string;
  createdAt: string;
}

/** Money a sponsor pays toward a promise (new money, not from a deposit). */
export interface SponsorPayment {
  id: string;
  sponsorId: string;
  /** Which promise it belongs to (null = general payment for the sponsor). */
  promiseId: string | null;
  date: string;
  amount: number;
  method: PaymentMethod;
  note: string;
  createdAt: string;
}

/** Advance money a sponsor deposits; invoices paid by the sponsor draw it down. */
export interface SponsorDeposit {
  id: string;
  sponsorId: string;
  date: string;
  amount: number;
  method: PaymentMethod;
  note: string;
  createdAt: string;
}

/** A school bus (§11): driver, capacity, route and stops, monthly fee per student. */
export interface Bus {
  id: string;
  name: string;
  number: string;
  driverName: string;
  driverPhone: string;
  capacity: number;
  route: string;
  /** Stops, one per line (or comma-separated). */
  stops: string;
  /** Monthly bus fee per student (USD), used by the Bus Fee batch invoice. */
  monthlyFee: number;
  createdAt: string;
}

export interface Template {
  id: string;
  name: string;
  body: string;
}

export interface SchoolInfo {
  name: string;
  address: string;
  phone: string;
  email: string;
  /** Phase 7: id of the school logo in the uploaded-files store, if any. */
  logoFileId?: string | null;
  /** True only when an admin explicitly removed the logo in Settings.
   *  Distinguishes deliberate removal from a stale/empty client copy,
   *  which must never wipe the saved logo. */
  logoRemoved?: boolean;
}

/** Phase 7: metadata of a file really uploaded to the server (File Management).
 *  The bytes live on the server disk under UPLOADS_DIR; only this metadata is
 *  stored — in the `uploaded_files` table, NOT in the synced AppState. */
export interface UploadedFile {
  id: string;
  schoolId: string;
  /** Original file name shown to the user. */
  name: string;
  mime: string;
  size: number;
  /** Folder/category, e.g. "Documents", "Photos", "Logo", "Scans". */
  category: string;
  /** Student the file belongs to (photo / document), if any. */
  studentId: string | null;
  uploadedBy: string;
  createdAt: string;
}

/** Phase 33 madrasa: did the student know today's Qur'aan lesson? */
export interface QuranLessonMark {
  id: string;
  studentId: string;
  classId: string;
  date: string;
  knew: boolean;
  note: string;
  createdAt: string;
}

/** Phase 33 madrasa: one class subcis (portion) set by the teacher. */
export interface Subcis {
  id: string;
  classId: string;
  date: string;
  /** Display text. Phase 36 records store the formatted from–to range
   *  here too, so older screens/exports keep showing it; pre-Phase-36
   *  records hold the teacher's free text and have no range fields. */
  portion: string;
  /** Phase 36: where the subcis starts and ends (surah 1–114 + ayah). */
  fromSurah?: number;
  fromAyah?: number;
  toSurah?: number;
  toAyah?: number;
  createdBy: string;
  createdAt: string;
}

/** Phase 33 madrasa: student knew / did not know the subcis. */
export interface SubcisMark {
  id: string;
  subcisId: string;
  studentId: string;
  knew: boolean;
}

/** Phase 35 madrasa: one dated xifdi update — the student's memorised
 *  juz count (0–30) as recorded by a teacher/admin on that date. The
 *  latest record is the student's current xifdi; the list is the history. */
export interface XifdiRecord {
  id: string;
  studentId: string;
  classId: string;
  juz: number;
  date: string;
  createdAt: string;
}

export interface AppState {
  version: 1;
  school: SchoolInfo;
  academicYear: string;
  classes: ClassRoom[];
  subjects: Subject[];
  students: Student[];
  sponsors: Sponsor[];
  serviceCategories: ServiceCategory[];
  services: Service[];
  invoices: Invoice[];
  payments: Payment[];
  attendance: AttendanceRecord[];
  exams: Exam[];
  /** Phase 7: submission deadlines per exam set (class + exam name). */
  examDeadlines: ExamDeadline[];
  /** Phase 8: assignments created by teachers. */
  assignments: Assignment[];
  /** Phase 8: per-student submission marks for assignments. */
  assignmentSubmissions: AssignmentSubmission[];
  /** Phase 7: teacher comment per report card, keyed
   *  `${classId}:${examName}:${studentId}`. */
  reportCardComments: Record<string, string>;
  employees: Employee[];
  timetable: TimetableEntry[];
  staffAttendance: StaffAttendanceRecord[];
  books: Book[];
  loans: Loan[];
  bankAccounts: BankAccount[];
  bankTxns: BankTxn[];
  suppliers: Supplier[];
  documents: SchoolDocument[];
  purchaseOrders: PurchaseOrder[];
  stockItems: StockItem[];
  assets: Asset[];
  leaveRequests: LeaveRequest[];
  payrollRecords: PayrollRecord[];
  chartAccounts: ChartAccount[];
  messages: Message[];
  templates: Template[];
  /** Bulk WhatsApp templates for the absent / invoice / exam flows (editable in Messages). */
  bulkTemplates: { absent: string; invoice: string; exam: string };
  /** Name that signs bulk messages ({sender}); empty = use the school name. */
  messageSenderName: string;
  /** Phase 13: how automatic messages leave the school — "manual" keeps
   *  the existing wa.me queue (nothing sends by itself); "textbee" sends
   *  SMS through the textbee gateway phone; "whatsapp" sends the four
   *  approved templates (absence/invoice/exam/homework) via the
   *  WhatsApp Cloud API, each gated by its trigger below. Default
   *  "manual" — an admin must opt in per school. */
  smsProvider: "manual" | "textbee" | "whatsapp";
  /** Phase 13: textbee device id to send from (empty = the account's
   *  default device). */
  textbeeDeviceId: string;
  /** Phase 13.1: this school's own textbee API key (empty = fall back to
   *  the server .env TEXTBEE_API_KEY). One key per school = one 300/month
   *  free pool per school; a shared key would share one pool. Only the
   *  school's own admin ever receives it (see READABLE_KEYS). */
  textbeeApiKey: string;
  /** Phase 13.1: which automatic messages may queue. Free 300/month
   *  cannot carry all three — absence is on by default, the others off
   *  until the admin turns them on (or upgrades to Pro). */
  smsTriggers: {
    absence: boolean;
    exam_result: boolean;
    invoice_reminder: boolean;
    homework: boolean;
    quran_lesson: boolean;
  };
  sponsorPromises: SponsorPromise[];
  sponsorPayments: SponsorPayment[];
  sponsorDeposits: SponsorDeposit[];
  /** School buses (§11). */
  buses: Bus[];
  /** Absence / discipline cases (§13). */
  attendanceCases: AttendanceCase[];
  /** Exam attendance records (§13). */
  examAttendance: ExamAttendanceRecord[];
  /** Attendance configuration: late threshold + enabled statuses (§13). */
  attendanceSettings: AttendanceSettings;
  /** Stored double-entry journal entries (manual + depreciation + closing, §12).
   *  "auto" entries are derived on the fly and are NOT stored here. */
  journalEntries: JournalEntry[];
  /** Monthly depreciation postings (§12). */
  depreciationRecords: DepreciationRecord[];
  /** Closed financial years (§12). */
  closingPeriods: ClosingPeriod[];
  /** Employment contracts (Phase 3). */
  contracts: EmploymentContract[];
  /** Goods received notes (Phase 3). */
  goodsReceivedNotes: GoodsReceivedNote[];
  /** Employee advances, dividends and customer advances (Phase 3). */
  extraPayments: ExtraPayment[];
  /** Phase 33 madrasa records (empty for schools). */
  quranLessonMarks: QuranLessonMark[];
  subcis: Subcis[];
  subcisMarks: SubcisMark[];
  /** Phase 35 madrasa xifdi updates (empty for schools). */
  xifdiRecords: XifdiRecord[];
  /** Payments made to suppliers (Phase 3). */
  supplierPayments: SupplierPayment[];
  /** Highest number ever issued per prefix (INV, PAY, PO, S). Numbers are never
   *  reused, even after the latest record is deleted. */
  counters: Record<string, number>;
}
