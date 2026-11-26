import { describe, beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

// The section links to /reports with TanStack's Link, which needs router
// context — render a plain anchor instead so the test stays about the
// section itself, not the router.
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
      <a href={to}>{children}</a>
    ),
  };
});

import { AiReportSection } from "@/components/school/ai-report";
import { createEmptyState } from "@/lib/seed";
import { update } from "@/lib/store";
import type { AppState, Invoice, Payment } from "@/lib/types";

function invoice(id: string, studentId: string, date: string, total: number): Invoice {
  return {
    id,
    number: `INV-${id}`,
    studentId,
    address: "",
    reference: "",
    location: "",
    date,
    requiredDate: date,
    lines: [
      {
        id: `l-${id}`,
        serviceId: null,
        description: "Tuition",
        unit: "month",
        quantity: 1,
        unitPrice: total,
        taxPct: 0,
      },
    ],
    discount: 0,
    batchId: null,
    createdAt: "",
  };
}

function payment(id: string, invoiceId: string, date: string, amount: number): Payment {
  return {
    id,
    number: `PAY-${id}`,
    invoiceId,
    amount,
    method: "Cash",
    date,
    reference: "",
    note: "",
    createdAt: "",
  };
}

/** Small school with finance, attendance and exam data in two months. */
function stateWithData(): AppState {
  const s = createEmptyState();
  s.classes = [
    { id: "c1", name: "Class 1" },
    { id: "c2", name: "Class 2" },
  ];
  s.subjects = [{ id: "math", name: "Mathematics" }];
  s.students = [
    { id: "s1", admissionNo: "S-001", fullName: "Amina", gender: "Female", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G1", phone: "1", address: "", createdAt: "" },
    { id: "s2", admissionNo: "S-002", fullName: "Bilal", gender: "Male", classId: "c1", scholarship: "None", sponsorId: null, guardianName: "G2", phone: "2", address: "", createdAt: "" },
    { id: "s3", admissionNo: "S-003", fullName: "Cali", gender: "Male", classId: "c2", scholarship: "None", sponsorId: null, guardianName: "G3", phone: "3", address: "", createdAt: "" },
  ];
  s.invoices = [
    invoice("inv1", "s1", "2026-10-05", 200),
    invoice("inv2", "s3", "2026-11-02", 300),
  ];
  s.payments = [
    payment("p1", "inv1", "2026-10-10", 100),
    payment("p2", "inv2", "2026-11-15", 50),
  ];
  s.attendance = [
    { id: "a1", classId: "c1", date: "2026-10-01", entries: { s1: "Present", s2: "Absent" }, savedAt: "2026-10-01" },
    { id: "a2", classId: "c2", date: "2026-10-01", entries: { s3: "Present" }, savedAt: "2026-10-01" },
  ];
  s.exams = [
    { id: "e1", name: "Midterm", classId: "c1", subjectId: "math", maxMarks: 100, date: "2026-11-10", marks: { s1: 90, s2: 40 } },
    { id: "e2", name: "Midterm", classId: "c2", subjectId: "math", maxMarks: 100, date: "2026-11-10", marks: { s3: 80 } },
  ];
  return s;
}

// Chart titles render both as a card heading and as an SVG <title>, so
// assert on the heading role for card titles.
function heading(name: string | RegExp) {
  return screen.getByRole("heading", { name });
}

describe("AiReportSection on the dashboard (Phase 11)", () => {
  beforeEach(() => {
    update(() => stateWithData());
  });

  it("shows finance KPIs, the finance chart and the full-report link for finance roles", () => {
    const { container } = render(<AiReportSection showFinance showFullReportLink />);
    expect(heading("AI Report")).toBeInTheDocument();
    expect(screen.getByText("Collected this month")).toBeInTheDocument();
    expect(screen.getByText("Outstanding balance")).toBeInTheDocument();
    expect(heading("Collected vs outstanding by month")).toBeInTheDocument();
    expect(
      container.querySelector('svg[aria-label="Collected vs outstanding by month"]'),
    ).not.toBeNull();
    const link = screen.getByText("View full report");
    expect(link.closest("a")?.getAttribute("href")).toBe("/reports");
    // The money insight is visible to finance roles.
    expect(screen.getByText(/Collection in 2026-11 was 50% lower than 2026-10\./)).toBeInTheDocument();
    // Non-finance visuals are there too.
    expect(heading("Enrollment by gender")).toBeInTheDocument();
    expect(heading("Attendance trend")).toBeInTheDocument();
    expect(heading("Attendance by class")).toBeInTheDocument();
    expect(heading(/Exam class averages/)).toBeInTheDocument();
    expect(heading("Automatic insights")).toBeInTheDocument();
  });

  it("hides every finance number, the finance chart and the link for teachers", () => {
    const { container } = render(<AiReportSection showFinance={false} />);
    expect(heading("AI Report")).toBeInTheDocument();
    expect(screen.queryByText("Collected this month")).toBeNull();
    expect(screen.queryByText("Outstanding balance")).toBeNull();
    expect(screen.queryByText("Collected vs outstanding by month")).toBeNull();
    expect(
      container.querySelector('svg[aria-label="Collected vs outstanding by month"]'),
    ).toBeNull();
    expect(screen.queryByText("View full report")).toBeNull();
    // No money wording anywhere in the teacher view.
    expect(container.textContent).not.toMatch(/Collection in/);
    expect(container.textContent).not.toMatch(/\$\d/);
    // Attendance, enrolment and exam visuals still show.
    // ("Attendance rate" is both a KPI label and the trend-chart legend.)
    expect(screen.getAllByText("Attendance rate").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Students").length).toBeGreaterThan(0);
    expect(heading("Enrollment by gender")).toBeInTheDocument();
    expect(heading("Attendance trend")).toBeInTheDocument();
    expect(heading("Attendance by class")).toBeInTheDocument();
    expect(heading(/Exam class averages/)).toBeInTheDocument();
    expect(heading("Automatic insights")).toBeInTheDocument();
    expect(screen.getByText(/lowest attendance/)).toBeInTheDocument();
    expect(screen.getByText(/of enrolment/)).toBeInTheDocument();
  });

  it("shows empty states instead of charts when the school has no data", () => {
    update(() => createEmptyState());
    render(<AiReportSection showFinance />);
    expect(screen.getByText("No finance data yet.")).toBeInTheDocument();
    expect(screen.getByText("No students yet.")).toBeInTheDocument();
    expect(screen.getByText("No attendance records yet.")).toBeInTheDocument();
    expect(screen.getByText("No classes yet. Add them in Settings.")).toBeInTheDocument();
    expect(screen.getByText("No exams yet.")).toBeInTheDocument();
    expect(screen.getByText("Not enough data for insights yet.")).toBeInTheDocument();
  });
});
