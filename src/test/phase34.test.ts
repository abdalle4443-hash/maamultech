import { describe, expect, it } from "vitest";

import {
  batchFeeTypesForOrg,
  MADRASA_MODULE_KEYS,
  MADRASA_ROUTES,
  moduleVisibleForOrg,
  routeAllowedForOrg,
  SCHOOL_ONLY_MODULE_KEYS,
} from "@/lib/madrasa";

describe("Phase 34 madrasa services and batch invoices", () => {
  it("shows Services and Batch Invoices modules to a madrasa, before Invoices", () => {
    expect(moduleVisibleForOrg("services", "madrasa")).toBe(true);
    expect(moduleVisibleForOrg("batch", "madrasa")).toBe(true);
    const keys = MADRASA_MODULE_KEYS as readonly string[];
    expect(keys.indexOf("services")).toBeLessThan(keys.indexOf("invoices"));
    expect(keys.indexOf("batch")).toBeLessThan(keys.indexOf("invoices"));
    expect(keys.indexOf("batch")).toBeLessThan(keys.indexOf("payments"));
  });

  it("no longer lists services/batch as school-only, buses stay school-only", () => {
    expect(SCHOOL_ONLY_MODULE_KEYS as readonly string[]).not.toContain("services");
    expect(SCHOOL_ONLY_MODULE_KEYS as readonly string[]).not.toContain("batch");
    expect(moduleVisibleForOrg("buses", "madrasa")).toBe(false);
    expect(moduleVisibleForOrg("services", "school")).toBe(true);
    expect(moduleVisibleForOrg("batch", "school")).toBe(true);
  });

  it("allows the services and batch-invoices routes for a madrasa", () => {
    expect(MADRASA_ROUTES as readonly string[]).toContain("/services");
    expect(MADRASA_ROUTES as readonly string[]).toContain("/batch-invoices");
    expect(routeAllowedForOrg("/services", "madrasa")).toBe(true);
    expect(routeAllowedForOrg("/batch-invoices", "madrasa")).toBe(true);
    expect(routeAllowedForOrg("/buses", "madrasa")).toBe(false);
    expect(routeAllowedForOrg("/services", "school")).toBe(true);
    expect(routeAllowedForOrg("/batch-invoices", "school")).toBe(true);
  });

  it("madrasa batch fee types drop the bus modes, school keeps all", () => {
    expect(batchFeeTypesForOrg("madrasa")).toEqual(["service", "employee"]);
    expect(batchFeeTypesForOrg("school")).toEqual(["service", "bus", "employee", "combined"]);
  });
});

import {
  gradeLabelForOrg,
  languageForOrg,
  languagesForOrg,
  madrasaGradeLabel,
  madrasaGradeLevel,
} from "@/lib/madrasa";
import { buildReportCards } from "@/lib/report-card";
import { createEmptyState } from "@/lib/seed";

describe("Phase 34 madrasa Arabic grade levels", () => {
  it("thresholds at every boundary", () => {
    expect(madrasaGradeLabel(100)).toBe("ممتاز");
    expect(madrasaGradeLabel(90)).toBe("ممتاز");
    expect(madrasaGradeLabel(89.99)).toBe("جيد جدا");
    expect(madrasaGradeLabel(80)).toBe("جيد جدا");
    expect(madrasaGradeLabel(79.99)).toBe("جيد");
    expect(madrasaGradeLabel(70)).toBe("جيد");
    expect(madrasaGradeLabel(69.99)).toBe("مقبول");
    expect(madrasaGradeLabel(50)).toBe("مقبول");
    expect(madrasaGradeLabel(49.99)).toBe("راسب");
    expect(madrasaGradeLabel(0)).toBe("راسب");
  });

  it("percent-based: 45/50 and 18/20 are both ممتاز", () => {
    expect(madrasaGradeLevel((45 / 50) * 100).arabic).toBe("ممتاز");
    expect(madrasaGradeLevel((18 / 20) * 100).arabic).toBe("ممتاز");
    expect(madrasaGradeLevel((7 / 20) * 100).arabic).toBe("راسب");
  });

  it("Phase 37: Arabic level only, no Somali parenthetical in any language", () => {
    expect(madrasaGradeLabel(95, "so")).toBe("ممتاز");
    expect(madrasaGradeLabel(85, "so")).toBe("جيد جدا");
    expect(madrasaGradeLabel(75, "so")).toBe("جيد");
    expect(madrasaGradeLabel(55, "so")).toBe("مقبول");
    expect(madrasaGradeLabel(30, "so")).toBe("راسب");
    expect(madrasaGradeLabel(95, "ar")).toBe("ممتاز");
  });

  it("school keeps letter grades", () => {
    expect(gradeLabelForOrg(95, "school")).toBe("A");
    expect(gradeLabelForOrg(65, "school")).toBe("D");
    expect(gradeLabelForOrg(55, "school")).toBe("E");
    expect(gradeLabelForOrg(30, "school")).toBe("F");
    expect(gradeLabelForOrg(95, "madrasa")).toBe("ممتاز");
  });

  it("report card grades are Arabic levels in a madrasa, letters in a school", () => {
    const s = createEmptyState();
    s.classes = [{ id: "c1", name: "Fasal 1" }];
    s.subjects = [{ id: "quran", name: "القرآن" }];
    s.students = [
      {
        id: "s1",
        admissionNo: "S-001",
        fullName: "Amina",
        gender: "Female",
        classId: "c1",
        scholarship: "None",
        sponsorId: null,
        guardianName: "G1",
        phone: "1",
        address: "",
        createdAt: "",
      },
    ];
    // الفصلي – القرآن, 92 out of 100.
    s.exams = [
      {
        id: "e1",
        name: "الفصلي",
        classId: "c1",
        subjectId: "quran",
        maxMarks: 100,
        date: "2027-01-02",
        marks: { s1: 92 },
      },
    ];
    const madrasa = buildReportCards(s, "c1", "الفصلي", "madrasa", "ar")[0]!;
    expect(madrasa.subjects[0]?.grade).toBe("ممتاز");
    expect(madrasa.overallGrade).toBe("ممتاز");
    const school = buildReportCards(s, "c1", "الفصلي")[0]!;
    expect(school.subjects[0]?.grade).toBe("A");
    expect(school.overallGrade).toBe("A");
  });
});

describe("Phase 37 madrasa is Arabic only (supersedes Phase 34)", () => {
  it("picker languages per org", () => {
    expect(languagesForOrg("madrasa")).toEqual(["ar"]);
    expect(languagesForOrg("school")).toEqual(["so", "en", "ar"]);
  });

  it("entering a madrasa forces Arabic whatever was active; school unchanged", () => {
    expect(languageForOrg("en", "madrasa")).toBe("ar");
    expect(languageForOrg("en", "madrasa", null)).toBe("ar");
    expect(languageForOrg("en", "madrasa", "ar")).toBe("ar");
    expect(languageForOrg("en", "madrasa", "so")).toBe("ar");
    expect(languageForOrg("ar", "madrasa")).toBe("ar");
    expect(languageForOrg("so", "madrasa")).toBe("ar");
    expect(languageForOrg("en", "school")).toBe("en");
    expect(languageForOrg("so", "school")).toBe("so");
    expect(languageForOrg("ar", "school")).toBe("ar");
  });
});
