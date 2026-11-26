import { describe, expect, it } from "vitest";

import {
  absentMessage,
  absentStudents,
  DEFAULT_BULK_TEMPLATES,
  examMessage,
  examResults,
  fillBulkTemplate,
  invoiceMessage,
  monthLabel,
  outstandingGuardians,
  senderName,
  studentBalance,
  whatsappLink,
} from "@/lib/bulk-messages";
import { admissionNoValue } from "@/lib/school";
import { createSampleState } from "@/lib/seed";

describe("bulk messages", () => {
  it("has a default template for each bulk flow", () => {
    for (const kind of ["absent", "invoice", "exam"] as const) {
      expect(DEFAULT_BULK_TEMPLATES[kind]).toContain("{student}");
    }
    expect(DEFAULT_BULK_TEMPLATES.absent).toContain("{class}");
    expect(DEFAULT_BULK_TEMPLATES.invoice).toContain("{amount}");
    expect(DEFAULT_BULK_TEMPLATES.exam).toContain("{marks}");
  });

  it("fills placeholders and leaves unknown ones alone", () => {
    expect(
      fillBulkTemplate("Hi {student}, you owe {amount}.", { student: "Axmed", amount: "$5" }),
    ).toBe("Hi Axmed, you owe $5.");
    expect(fillBulkTemplate("Hello {unknown}.", {})).toBe("Hello {unknown}.");
  });

  it("builds a wa.me link with the digits and encoded text", () => {
    expect(whatsappLink("+252 61 234 5678", "Hello Axmed")).toBe(
      "https://wa.me/252612345678?text=Hello%20Axmed",
    );
  });

  it("labels months", () => {
    expect(monthLabel("2026-11")).toBe("November 2026");
    expect(monthLabel("2027-01")).toBe("January 2027");
  });

  it("lists absent students for a date with their guardian and class", () => {
    const s = createSampleState();
    const date = "2026-12-01";
    const cls = s.classes.find((c) => s.students.filter((x) => x.classId === c.id).length >= 2)!;
    const [a, b] = s.students.filter((x) => x.classId === cls.id).slice(0, 2);
    s.attendance.push({
      id: "att-test",
      classId: cls.id,
      date,
      entries: { [a!.id]: "Absent", [b!.id]: "Present" },
      savedAt: new Date().toISOString(),
    });
    const rows = absentStudents(s, date);
    expect(rows.map((r) => r.student.id)).toEqual([a!.id]);
    expect(rows[0]!.className).toBe(cls.name);
    expect(rows[0]!.guardianName).toBe(a!.guardianName);
    // No attendance that day at all → empty list.
    expect(absentStudents(s, "2026-12-02")).toEqual([]);
  });

  it("fills the absent message from the template", () => {
    const s = createSampleState();
    const date = "2026-11-12";
    const cls = s.classes.find((c) => s.students.some((x) => x.classId === c.id))!;
    const student = s.students.find((x) => x.classId === cls.id)!;
    const row = {
      student,
      className: cls.name,
      guardianName: student.guardianName,
      phone: student.phone,
    };
    const body = absentMessage(s, row, date);
    expect(body).toContain(student.fullName);
    expect(body).toContain(cls.name);
    expect(body).toContain(date);
    expect(body).not.toContain("{student}");
  });

  it("computes outstanding balances and lists only debtors", () => {
    const s = createSampleState();
    const rows = outstandingGuardians(s);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.balance).toBeGreaterThan(0);
      expect(r.balance).toBe(studentBalance(s, r.student.id));
    }
    // Admission-number order (S-001, S-002, ...), not largest balance first.
    for (let i = 1; i < rows.length; i++) {
      expect(admissionNoValue(rows[i - 1]!.student.admissionNo)!).toBeLessThanOrEqual(
        admissionNoValue(rows[i]!.student.admissionNo)!,
      );
    }
  });

  it("fills the invoice message with amount and month", () => {
    const s = createSampleState();
    const row = outstandingGuardians(s)[0]!;
    const body = invoiceMessage(s, row, "2026-11");
    expect(body).toContain(row.student.fullName);
    expect(body).toContain("November 2026");
    expect(body).not.toContain("{amount}");
  });

  it("summarises one exam's marks per student", () => {
    const s = createSampleState();
    const exam = s.exams[0]!;
    const rows = examResults(s, exam.id);
    expect(rows.length).toBeGreaterThan(0);
    const first = rows[0]!;
    expect(first.marksSummary).toContain(`/${exam.maxMarks}`);
    const body = examMessage(s, first, exam.name, exam.date);
    expect(body).toContain(exam.name);
    expect(body).toContain(first.marksSummary);
    expect(body).not.toContain("{marks}");
    expect(examResults(s, "no-such-exam")).toEqual([]);
  });

  it("signs messages with the configured sender, else the school name", () => {
    const s = createSampleState();
    s.messageSenderName = "";
    expect(senderName(s)).toBe(s.school.name);
    s.messageSenderName = "Maamulka Dugsiga";
    expect(senderName(s)).toBe("Maamulka Dugsiga");
  });
});
