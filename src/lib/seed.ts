/**
 * SAMPLE DATA — for demo only. Replace with real school data.
 * Built lazily (never at module scope) so it runs safely in any runtime.
 */
import { addDaysISO, todayISO } from "./format";
import { DEFAULT_BULK_TEMPLATES } from "./bulk-messages";
import { DEFAULT_SMS_TRIGGERS } from "./sms";
import type { AppState, Gender, Scholarship, Student } from "./types";

export function createEmptyState(): AppState {
  return {
    version: 1,
    sampleData: false,
    school: { name: "", address: "", phone: "", email: "" },
    academicYear: "",
    classes: [],
    subjects: [],
    students: [],
    sponsors: [],
    serviceCategories: [],
    services: [],
    invoices: [],
    payments: [],
    attendance: [],
    exams: [],
    examDeadlines: [],
    assignments: [],
    assignmentSubmissions: [],
    reportCardComments: {},
    employees: [],
    timetable: [],
    staffAttendance: [],
    books: [],
    loans: [],
    bankAccounts: [],
    bankTxns: [],
    suppliers: [],
    documents: [],
    purchaseOrders: [],
    stockItems: [],
    assets: [],
    leaveRequests: [],
    payrollRecords: [],
    chartAccounts: [],
    messages: [],
    templates: [],
    bulkTemplates: { ...DEFAULT_BULK_TEMPLATES },
    messageSenderName: "",
    smsProvider: "manual",
    textbeeDeviceId: "",
    textbeeApiKey: "",
    smsTriggers: { ...DEFAULT_SMS_TRIGGERS },
    sponsorPromises: [],
    sponsorPayments: [],
    sponsorDeposits: [],
    buses: [],
    journalEntries: [],
    depreciationRecords: [],
    closingPeriods: [],
    attendanceCases: [],
    examAttendance: [],
    attendanceSettings: {
      lateThresholdMinutes: 15,
      enabledStatuses: ["Present", "Absent", "Late", "Excused"],
      lowAttendanceWarningPct: 75,
      editWindowMinutes: 20,
    },
    contracts: [],
    goodsReceivedNotes: [],
    extraPayments: [],
    supplierPayments: [],
    counters: {},
  };
}

export function createSampleState(): AppState {
  const today = todayISO();
  const created = new Date().toISOString();
  const base = createEmptyState();

  // Twelve demo classes allow the 300-student dataset to exercise the full UI.
  const classes = Array.from({ length: 12 }, (_, i) => ({
    id: `c${i + 1}`,
    name: `Grade ${i + 1}`,
  }));

  const sponsors = [
    {
      id: "sp1",
      name: "Sample Charity Foundation",
      type: "Charity" as const,
      phone: "+252 61 000 0901",
      createdAt: created,
    },
    {
      id: "sp2",
      name: "Sample Community Fund",
      type: "Community" as const,
      phone: "+252 61 000 0902",
      createdAt: created,
    },
  ];

  const rows: [string, Gender, string, Scholarship, string | null, string][] = [
    ["Ahmed Hassan Ali", "Male", "c7", "None", null, "Hassan Ali"],
    ["Fadumo Abdi Warsame", "Female", "c7", "Half", "sp1", "Abdi Warsame"],
    ["Mohamed Yusuf Omar", "Male", "c7", "None", null, "Yusuf Omar"],
    ["Hodan Ismail Farah", "Female", "c8", "Full", "sp2", "Ismail Farah"],
    ["Abdirahman Said Nur", "Male", "c8", "None", null, "Said Nur"],
    ["Amina Mohamed Jama", "Female", "c8", "None", null, "Mohamed Jama"],
    ["Khadar Ahmed Dahir", "Male", "c9", "Free", "sp1", "Ahmed Dahir"],
    ["Sahra Osman Aden", "Female", "c9", "None", null, "Osman Aden"],
    ["Liban Abdullahi Hersi", "Male", "c9", "Half", null, "Abdullahi Hersi"],
    ["Ifrah Mahad Gure", "Female", "c9", "None", null, "Mahad Gure"],
  ];

  const students: Student[] = rows.map(
    ([fullName, gender, classId, scholarship, sponsorId, guardianName], i) => ({
      id: `s${i + 1}`,
      admissionNo: `S-${String(i + 1).padStart(3, "0")}`,
      fullName,
      gender,
      classId,
      scholarship,
      sponsorId,
      guardianName,
      phone: `+252 61 000 0${String(i + 101)}`,
      address: "Sample address — Hodan District, Mogadishu",
      createdAt: created,
    }),
  );

  for (let i = 0; i < 5; i++) {
    students[i]!.busId = "bus1";
  }

  // Generate 290 additional fictional learners. All names and contact details
  // are synthetic demo records and must be replaced before production use.
  const firstNames = [
    "Abdirahman",
    "Amina",
    "Hodan",
    "Mohamed",
    "Fadumo",
    "Yusuf",
    "Sahra",
    "Ahmed",
    "Ifrah",
    "Khadar",
    "Nimco",
    "Liban",
    "Maryan",
    "Ismail",
    "Asma",
    "Cabdirisaaq",
    "Hamdi",
    "Mahad",
    "Nasteexo",
    "Omar",
  ];
  const familyNames = [
    "Hassan",
    "Ali",
    "Warsame",
    "Farah",
    "Yusuf",
    "Abdi",
    "Ismail",
    "Omar",
    "Said",
    "Nur",
    "Jama",
    "Dahir",
    "Aden",
    "Hersi",
    "Mohamed",
  ];
  for (let i = students.length; i < 300; i++) {
    const first = firstNames[i % firstNames.length];
    const family = familyNames[Math.floor(i / firstNames.length) % familyNames.length];
    const second = familyNames[(i * 7 + 3) % familyNames.length];
    students.push({
      id: `s${i + 1}`,
      admissionNo: `S-${String(i + 1).padStart(3, "0")}`,
      fullName: `${first} ${family} ${second}`,
      gender: i % 2 === 0 ? "Male" : "Female",
      classId: `c${(i % 12) + 1}`,
      scholarship: i % 17 === 0 ? "Half" : i % 41 === 0 ? "Full" : "None",
      sponsorId: i % 17 === 0 ? "sp1" : null,
      guardianName: `${family} ${second}`,
      phone: `+252 63 55${String(i).padStart(4, "0")}`,
      address: `Demo address ${i + 1}, Hargeisa`,
      createdAt: created,
    });
  }

  const serviceCategories = [
    { id: "cat1", name: "School Fees" },
    { id: "cat2", name: "Supplies" },
  ];
  const services = [
    { id: "sv1", categoryId: "cat1", name: "Tuition fee", unit: "month", defaultPrice: 30 },
    { id: "sv2", categoryId: "cat1", name: "Registration fee", unit: "once", defaultPrice: 20 },
    { id: "sv3", categoryId: "cat2", name: "School uniform", unit: "piece", defaultPrice: 15 },
  ];

  const d10 = addDaysISO(today, -10);
  const d5 = addDaysISO(today, -5);
  const line = (
    id: string,
    serviceId: string,
    description: string,
    unit: string,
    quantity: number,
    unitPrice: number,
  ) => ({
    id,
    serviceId,
    description,
    unit,
    quantity,
    unitPrice,
    taxPct: 0,
  });
  const inv = (
    n: number,
    studentId: string,
    date: string,
    requiredDate: string,
    lines: ReturnType<typeof line>[],
  ) => ({
    id: `inv${n}`,
    number: `INV-${String(n).padStart(4, "0")}`,
    studentId,
    address: "Sample address — Hodan District, Mogadishu",
    reference: "",
    location: "Main campus",
    date,
    requiredDate,
    lines,
    discount: 0,
    batchId: null,
    createdAt: created,
  });

  const invoices = [
    inv(1, "s1", d10, addDaysISO(d10, 14), [line("l1", "sv1", "Tuition fee", "month", 1, 30)]),
    inv(2, "s3", d10, addDaysISO(d10, 14), [
      line("l2", "sv1", "Tuition fee", "month", 1, 30),
      line("l3", "sv2", "Registration fee", "once", 1, 20),
    ]),
    inv(3, "s5", d5, addDaysISO(d5, 14), [line("l4", "sv1", "Tuition fee", "month", 1, 30)]),
    inv(4, "s6", d10, addDaysISO(d10, 7), [line("l5", "sv3", "School uniform", "piece", 2, 15)]),
  ];

  for (let i = invoices.length; i < students.length; i++) {
    const student = students[i];
    if (!student) continue;
    invoices.push(
      inv(i + 1, student.id, d10, addDaysISO(d10, 14), [
        line(`l${i + 10}`, "sv1", "Monthly tuition fee", "month", 1, 30),
      ]),
    );
  }

  const payments = [
    {
      id: "p1",
      number: "PAY-0001",
      invoiceId: "inv1",
      amount: 30,
      method: "Cash" as const,
      date: d5,
      reference: "",
      note: "Sample payment record",
      createdAt: created,
    },
    {
      id: "p2",
      number: "PAY-0002",
      invoiceId: "inv2",
      amount: 20,
      method: "E-Dahab" as const,
      date: d5,
      reference: "SAMPLE-REF",
      note: "Sample payment record",
      createdAt: created,
    },
  ];

  const attendance = [
    {
      id: "att1",
      classId: "c7",
      date: today,
      entries: Object.fromEntries(
        students
          .filter((student) => student.classId === "c7")
          .map((student, i) => [
            student.id,
            i % 13 === 0 ? "Absent" : i % 11 === 0 ? "Late" : "Present",
          ]),
      ) as Record<string, "Present" | "Absent" | "Late">,
      savedAt: created,
    },
  ];

  const exams = classes.slice(0, 6).map((classRoom, i) => ({
    id: `exam${i + 1}`,
    name: `Term ${i + 1} Assessment`,
    classId: classRoom.id,
    subjectId: `sub${(i % 6) + 1}`,
    maxMarks: 100,
    date: d5,
    marks: Object.fromEntries(
      students
        .filter((student) => student.classId === classRoom.id)
        .map((student, j) => [student.id, 55 + ((j * 7 + i * 3) % 46)]),
    ),
  }));

  const employees = [
    {
      id: "e1",
      fullName: "Aisha Nur Hassan",
      role: "Teacher",
      phone: "+252 61 000 0911",
      salary: 250,
      startDate: addDaysISO(today, -180),
    },
    {
      id: "e2",
      fullName: "Yusuf Ahmed Barre",
      role: "Head teacher",
      phone: "+252 61 000 0912",
      salary: 350,
      startDate: addDaysISO(today, -365),
    },
  ];

  const suppliers = [
    {
      id: "sup1",
      name: "Sample Books & Stationery",
      phone: "+252 61 000 0921",
      items: "Books, exercise books, pens",
    },
    {
      id: "sup2",
      name: "Sample Uniforms Supplier",
      phone: "+252 61 000 0922",
      items: "School uniforms",
    },
  ];

  const documents = [
    {
      id: "doc1",
      name: "Birth certificate — Ahmed Hassan Ali",
      type: "Birth certificate" as const,
      studentId: "s1",
      date: d10,
      notes: "Copy kept in the office file.",
      createdAt: created,
    },
    {
      id: "doc2",
      name: "Previous school report — Fadumo Abdi Warsame",
      type: "Report" as const,
      studentId: "s2",
      date: d5,
      notes: "From the previous primary school.",
      createdAt: created,
    },
  ];

  const purchaseOrders = [
    {
      id: "po1",
      number: "PO-0001",
      supplierId: "sup1",
      items: "Exercise books (50), pens (100)",
      amount: 85,
      status: "Received" as const,
      date: d10,
      receivedDate: d5,
      createdAt: created,
    },
    {
      id: "po2",
      number: "PO-0002",
      supplierId: "sup2",
      items: "School uniforms (20 pieces)",
      amount: 300,
      status: "Ordered" as const,
      date: d5,
      receivedDate: null,
      createdAt: created,
    },
  ];

  const stockItems = [
    {
      id: "st1",
      name: "School uniform",
      unit: "piece",
      quantity: 12,
      reorderLevel: 10,
      createdAt: created,
    },
    {
      id: "st2",
      name: "Exercise book",
      unit: "piece",
      quantity: 120,
      reorderLevel: 50,
      createdAt: created,
    },
    { id: "st3", name: "Pen", unit: "piece", quantity: 40, reorderLevel: 50, createdAt: created },
  ];

  const assets = [
    {
      id: "as1",
      name: "Student desks (set of 10)",
      category: "Furniture" as const,
      location: "Grade 7 classroom",
      condition: "Good" as const,
      value: 150,
      createdAt: created,
    },
    {
      id: "as2",
      name: "Office laptop",
      category: "Computer" as const,
      location: "School office",
      condition: "Good" as const,
      value: 450,
      purchaseDate: "2026-01-15",
      depreciationRatePct: 20,
      createdAt: created,
    },
    {
      id: "as3",
      name: "Whiteboard",
      category: "Equipment" as const,
      location: "Grade 8 classroom",
      condition: "Fair" as const,
      value: 60,
      createdAt: created,
    },
  ];

  const leaveRequests = [
    {
      id: "lv1",
      employeeId: "e1",
      type: "Annual" as const,
      fromDate: addDaysISO(today, 7),
      toDate: addDaysISO(today, 10),
      status: "Pending" as const,
      note: "Family visit.",
      createdAt: created,
    },
  ];

  const month = today.slice(0, 7);
  const payrollRecords = [
    {
      id: "pr1",
      employeeId: "e2",
      month,
      amount: 350,
      paidOn: d5,
      note: "Monthly salary paid in cash.",
    },
  ];

  const chartAccounts = [
    { id: "ca1", code: "1000", name: "Cash on hand", type: "Asset" as const },
    { id: "ca2", code: "1010", name: "Bank account", type: "Asset" as const },
    { id: "ca3", code: "2000", name: "Unpaid fees (students owe)", type: "Asset" as const },
    { id: "ca4", code: "4000", name: "Tuition fee income", type: "Income" as const },
    { id: "ca5", code: "4100", name: "Registration fee income", type: "Income" as const },
    { id: "ca6", code: "5000", name: "Staff salaries", type: "Expense" as const },
    { id: "ca7", code: "5100", name: "Supplies and stationery", type: "Expense" as const },
    { id: "ca8", code: "5200", name: "Bank charges", type: "Expense" as const },
    { id: "ca9", code: "1500", name: "Accumulated depreciation", type: "Asset" as const },
    { id: "ca10", code: "3000", name: "Retained earnings", type: "Equity" as const },
    { id: "ca11", code: "5300", name: "Other expenses", type: "Expense" as const },
    { id: "ca12", code: "5400", name: "Depreciation expense", type: "Expense" as const },
  ];

  const books = [
    {
      id: "book1",
      title: "Mathematics for Secondary Schools",
      author: "Demo Publisher",
      copies: 25,
    },
    { id: "book2", title: "English Grammar", author: "Demo Publisher", copies: 30 },
    { id: "book3", title: "General Science", author: "Demo Publisher", copies: 18 },
  ];
  const loans = students.slice(0, 12).map((student, i) => ({
    id: `loan${i + 1}`,
    bookId: `book${(i % 3) + 1}`,
    studentId: student.id,
    lentOn: d10,
    dueOn: addDaysISO(today, 7),
    returnedOn: i % 3 === 0 ? d5 : null,
  }));
  const bankAccounts = [
    {
      id: "bank1",
      name: "Main School Account",
      bankName: "Demo Bank",
      accountNo: "DEMO-0001",
      openingBalance: 2500,
    },
    {
      id: "bank2",
      name: "Petty Cash",
      bankName: "Cash Office",
      accountNo: "CASH-0001",
      openingBalance: 300,
    },
  ];
  const bankTxns = [
    {
      id: "txn1",
      type: "Deposit" as const,
      accountId: "bank1",
      toAccountId: null,
      amount: 500,
      date: d5,
      note: "Demo opening deposit",
    },
    {
      id: "txn2",
      type: "Withdrawal" as const,
      accountId: "bank1",
      toAccountId: null,
      amount: 75,
      date: today,
      note: "Demo stationery purchase",
    },
  ];
  const messages = students.slice(0, 8).map((student, i) => ({
    id: `msg${i + 1}`,
    studentId: student.id,
    toName: student.guardianName,
    toPhone: student.phone,
    body: `Demo notice for ${student.fullName}: this is a sample school communication.`,
    channel: "Note" as const,
    createdAt: created,
  }));

  const sponsoredSample = students.filter((st) => st.sponsorId === "sp1").slice(0, 2);
  const sponsorPromises = [
    {
      id: "spr1",
      sponsorId: "sp1",
      studentIds: sponsoredSample.map((st) => st.id),
      amount: 20,
      period: "Monthly" as const,
      startDate: addDaysISO(today, -30),
      endDate: addDaysISO(today, 330),
      createdAt: created,
    },
  ];
  const sponsorPayments = [
    {
      id: "spp1",
      sponsorId: "sp1",
      promiseId: "spr1",
      date: today,
      amount: 25,
      method: "Cash" as const,
      note: "",
      createdAt: created,
    },
  ];
  const sponsorDeposits = [
    {
      id: "spd1",
      sponsorId: "sp1",
      date: today,
      amount: 100,
      method: "Bank" as const,
      note: "",
      createdAt: created,
    },
  ];

  return {
    ...base,
    sampleData: true,
    school: {
      name: "Sample School (replace in Settings)",
      address: "Sample address — Mogadishu",
      phone: "+252 61 000 0000",
      email: "office@example.com",
    },
    academicYear: "2026–2027",
    classes,
    subjects: ["Mathematics", "English", "Arabic", "Somali", "Science", "Islamic Studies"].map(
      (name, i) => ({
        id: `sub${i + 1}`,
        name,
      }),
    ),
    students,
    sponsors,
    serviceCategories,
    services,
    invoices,
    payments,
    attendance,
    exams,
    employees,
    books,
    loans,
    bankAccounts,
    bankTxns,
    messages,
    sponsorPromises,
    sponsorPayments,
    sponsorDeposits,
    buses: [
      {
        id: "bus1",
        name: "Bus 1",
        number: "A-123",
        driverName: "Ahmed Nur",
        driverPhone: "+252 61 000 0201",
        capacity: 30,
        route: "Hodan — Airport Road",
        stops: "Hodan\nKM4\nAirport Road",
        monthlyFee: 10,
        createdAt: created,
      },
    ],
    suppliers,
    documents,
    purchaseOrders,
    stockItems,
    assets,
    leaveRequests,
    payrollRecords,
    chartAccounts,
    contracts: [
      {
        id: "ct1",
        employeeId: "e1",
        type: "Permanent" as const,
        startDate: addDaysISO(today, -180),
        endDate: null,
        salary: 250,
        notes: "Full-time teacher contract.",
        createdAt: created,
      },
    ],
    goodsReceivedNotes: [
      {
        id: "grn1",
        number: "GRN-0001",
        purchaseOrderId: "po1",
        date: d5,
        receivedBy: "Aisha Nur Hassan",
        notes: "All items received in good condition.",
        createdAt: created,
      },
    ],
    extraPayments: [
      {
        id: "xp1",
        number: "XP-0001",
        kind: "Employee Advance" as const,
        employeeId: "e1",
        studentId: null,
        name: "Aisha Nur Hassan",
        amount: 50,
        method: "Cash" as const,
        date: d5,
        note: "Advance on November salary.",
        createdAt: created,
      },
    ],
    supplierPayments: [],
    templates: [
      {
        id: "t1",
        name: "Fee reminder (sample)",
        body: "Assalamu alaikum {guardian}. This is a reminder that {student} has an outstanding balance of {balance}. Thank you.",
      },
      {
        id: "t2",
        name: "Absence notice (sample)",
        body: "Assalamu alaikum {guardian}. {student} was absent from school today. Please contact the school office.",
      },
    ],
  };
}
