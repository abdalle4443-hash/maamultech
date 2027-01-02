import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  DEFAULT_BULK_TEMPLATES,
  MADRASA_BULK_TEMPLATES,
  absentMessage,
  monthLabel,
  resolveBulkTemplate,
} from "@/lib/bulk-messages";
import { formatDate, setFormatLanguage } from "@/lib/format";
import { TRANSLATIONS, errorText, translate } from "@/lib/i18n";
import {
  MADRASA_SCHOLARSHIPS,
  languageForOrg,
  languagesForOrg,
  madrasaGradeLabel,
  madrasaScholarshipLabelKey,
  normalizeMadrasaScholarship,
  scholarshipDiscount,
  scholarshipWaiverPct,
  scholarshipsForOrg,
} from "@/lib/madrasa";
import { receiptHeaderDate, receiptMonth, receiptStatus } from "@/lib/receipt";
import { createEmptyState } from "@/lib/seed";
import {
  SURAHS,
  formatCurrentSurah,
  formatSubcisRange,
  surahLabel,
  surahValue,
} from "@/lib/surahs";

afterEach(() => setFormatLanguage("so"));

describe("Phase 37 madrasa is Arabic only", () => {
  it("entering a madrasa forces Arabic from Somali, English or Arabic", () => {
    expect(languageForOrg("so", "madrasa")).toBe("ar");
    expect(languageForOrg("en", "madrasa")).toBe("ar");
    expect(languageForOrg("ar", "madrasa")).toBe("ar");
    expect(languagesForOrg("madrasa")).toEqual(["ar"]);
  });

  it("a school is unchanged: Somali, English and Arabic all stay", () => {
    expect(languageForOrg("so", "school")).toBe("so");
    expect(languageForOrg("en", "school")).toBe("en");
    expect(languageForOrg("ar", "school")).toBe("ar");
    expect(languagesForOrg("school")).toEqual(["so", "en", "ar"]);
  });

  it("the header language picker is hidden in a madrasa, shown in a school", () => {
    const layout = readFileSync(join(process.cwd(), "src/routes/_school.tsx"), "utf8");
    expect(layout).toContain('{orgType !== "madrasa" && (');
    expect(layout).toContain("<LanguageSwitcher");
    // No Somali/English flash while the forced Arabic applies.
    expect(layout).toContain("جارٍ التحميل…");
  });

  it("the user's examples are Arabic: Full name, Paid, Partial, Unpaid", () => {
    expect(translate("ar", "Full name")).toBe("الاسم الكامل");
    expect(translate("ar", "Paid")).toBe("مدفوع");
    expect(translate("ar", "Partial")).toBe("جزئي");
    expect(translate("ar", "Unpaid")).toBe("غير مدفوع");
  });

  it("status, gender and role enums display in Arabic (stored values unchanged)", () => {
    const enums = [
      "Overdue",
      "Active",
      "Inactive",
      "Present",
      "Absent",
      "Excused",
      "Late",
      "Male",
      "Female",
      "Teacher",
      "Cashier",
      "Parent",
      "Student",
      "School admin",
    ];
    for (const value of enums) {
      expect(translate("ar", value), value).toMatch(/[؀-ۿ]/);
      expect(translate("ar", value), value).not.toBe(value);
    }
  });

  it("grade levels are Arabic only, even asked in Somali", () => {
    expect(madrasaGradeLabel(95, "so")).toBe("ممتاز");
    expect(madrasaGradeLabel(30, "so")).toBe("راسب");
    expect(madrasaGradeLabel(95, "so")).not.toContain("(");
  });

  it("surah display is Arabic only in Arabic; the stored value is unchanged", () => {
    const mulk = SURAHS[66]!;
    expect(surahValue(mulk)).toBe("67. الملك (Al-Mulk)");
    setFormatLanguage("ar");
    expect(surahLabel(mulk)).toBe("67. الملك");
    expect(formatCurrentSurah("67. الملك (Al-Mulk)")).toBe("67. الملك");
    expect(formatSubcisRange({ fromSurah: 2, fromAyah: 1, toSurah: 2, toAyah: 20 })).toBe(
      "البقرة 1 إلى البقرة 20",
    );
    setFormatLanguage("so");
    expect(surahLabel(mulk)).toBe("67. الملك (Al-Mulk)");
  });

  it("dates and the receipt are Arabic in Arabic mode", () => {
    setFormatLanguage("ar");
    expect(formatDate("2027-01-02")).toMatch(/[؀-ۿ]/);
    expect(receiptHeaderDate("2027-01-01")).toContain("الجمعة");
    expect(receiptMonth("2026-12-01")).toBe("ديسمبر 2026");
    expect(receiptStatus(0)).toBe("✓ مدفوع");
    expect(receiptStatus(5)).toBe("جزئي");
    setFormatLanguage("so");
    expect(receiptStatus(0)).toBe("✓ La bixiyey");
  });

  it("English server errors never leak into Arabic; Somali keeps the exact message", () => {
    const err = new Error("Database exploded badly");
    expect(errorText("ar", err, "Something went wrong.")).toBe(
      translate("ar", "Something went wrong."),
    );
    expect(errorText("ar", err, "Something went wrong.")).not.toContain("Database");
    expect(errorText("so", err, "Something went wrong.")).toBe("Database exploded badly");
  });

  it("default bulk messages are Arabic in a madrasa; edited templates are kept", () => {
    expect(resolveBulkTemplate("absent", DEFAULT_BULK_TEMPLATES.absent, "madrasa")).toBe(
      MADRASA_BULK_TEMPLATES.absent,
    );
    expect(resolveBulkTemplate("absent", DEFAULT_BULK_TEMPLATES.absent, "school")).toBe(
      DEFAULT_BULK_TEMPLATES.absent,
    );
    expect(resolveBulkTemplate("absent", "My own words {student}", "madrasa")).toBe(
      "My own words {student}",
    );
    expect(monthLabel("2026-11", "madrasa")).toBe("نوفمبر 2026");
    expect(monthLabel("2026-11", "school")).toBe("November 2026");

    const s = createEmptyState();
    s.school.name = "مدرسة التوفيق";
    const body = absentMessage(
      s,
      {
        student: { fullName: "Axmed" } as never,
        className: "فصل أبوبكر",
        guardianName: "",
        phone: "1",
      },
      "2027-01-02",
      "madrasa",
    );
    expect(body).toContain("السلام عليكم ولي الأمر");
    expect(body).not.toMatch(/Assalaamu|waxaan|dugsiga/);
  });
});

describe("Phase 37 madrasa scholarship: exactly 3 options", () => {
  it("full waiver 100%, no waiver 0%, half waiver 50%", () => {
    expect(MADRASA_SCHOLARSHIPS).toEqual(["None", "Half", "Full"]);
    expect(scholarshipsForOrg("madrasa")).toEqual(["None", "Half", "Full"]);
    expect(scholarshipsForOrg("school")).toEqual(["None", "Half", "Full", "Free"]);
    expect(scholarshipWaiverPct("Full")).toBe(100);
    expect(scholarshipWaiverPct("None")).toBe(0);
    expect(scholarshipWaiverPct("Half")).toBe(50);
  });

  it("Arabic labels for the 3 options", () => {
    expect(translate("ar", madrasaScholarshipLabelKey("Full"))).toBe("إعفاء كامل (100%)");
    expect(translate("ar", madrasaScholarshipLabelKey("None"))).toBe("بدون إعفاء (يدفع كاملاً)");
    expect(translate("ar", madrasaScholarshipLabelKey("Half"))).toBe("إعفاء نصف الرسوم (50%)");
  });

  it("legacy Free is the exact same 100% waiver and displays as full waiver", () => {
    expect(scholarshipWaiverPct("Free")).toBe(100);
    expect(normalizeMadrasaScholarship("Free")).toBe("Full");
    expect(normalizeMadrasaScholarship("Half")).toBe("Half");
    expect(normalizeMadrasaScholarship("None")).toBe("None");
    expect(madrasaScholarshipLabelKey("Free")).toBe(madrasaScholarshipLabelKey("Full"));
  });

  it("invoice discount respects 0 / 50 / 100 exactly", () => {
    expect(scholarshipDiscount(15, "None")).toBe(0);
    expect(scholarshipDiscount(15, "Half")).toBe(7.5);
    expect(scholarshipDiscount(15, "Full")).toBe(15);
    expect(scholarshipDiscount(15, "Free")).toBe(15);
    expect(scholarshipDiscount(10.01, "Half")).toBe(5.01);
  });

  it("registration offers only the 3 options in a madrasa; batch forces them", () => {
    const registration = readFileSync(
      join(process.cwd(), "src/routes/_school/registration.tsx"),
      "utf8",
    );
    expect(registration).toContain('scholarshipsForOrg(isMadrasa ? "madrasa" : "school")');
    expect(registration).toContain("madrasaScholarshipLabelKey");
    const batch = readFileSync(
      join(process.cwd(), "src/routes/_school/batch-invoices.tsx"),
      "utf8",
    );
    expect(batch).toContain("const skipFull = isMadrasa ? true : skipFullChoice;");
    expect(batch).toContain("const halfDiscount = isMadrasa ? true : halfDiscountChoice;");
    expect(batch).toContain("scholarshipDiscount(amount, st.scholarship)");
  });
});

/**
 * Audit: every user-visible string on a madrasa page goes through t()
 * (or a label/hint/title/description prop that its component translates)
 * and that key has an Arabic translation. Hardcoded JSX text is flagged.
 * Allowlisted: file-format names and proper nouns that stay as they are.
 */
const MADRASA_FILES = [
  "src/routes/_school.tsx",
  "src/routes/_school/dashboard.tsx",
  "src/routes/_school/registration.tsx",
  "src/routes/_school/teachers.tsx",
  "src/routes/_school/quraanka.tsx",
  "src/routes/_school/attendance.tsx",
  "src/routes/_school/subcis.tsx",
  "src/routes/_school/xifdi.tsx",
  "src/routes/_school/exams.tsx",
  "src/routes/_school/services.tsx",
  "src/routes/_school/batch-invoices.tsx",
  "src/routes/_school/invoices/index.tsx",
  "src/routes/_school/invoices/new.tsx",
  "src/routes/_school/invoices/$invoiceId.tsx",
  "src/routes/_school/invoices/dashboard.tsx",
  "src/routes/_school/payments.tsx",
  "src/routes/_school/mobile-money.tsx",
  "src/routes/_school/messages.tsx",
  "src/routes/_school/announcements.tsx",
  "src/routes/_school/application.tsx",
  "src/routes/_school/reports.tsx",
  "src/routes/_school/settings.tsx",
  "src/routes/_school/users.tsx",
  "src/components/school/ui.tsx",
  "src/components/school/BulkRegistration.tsx",
  "src/components/school/ExportButtons.tsx",
  "src/components/school/LiiskaCas.tsx",
  "src/components/school/PaymentForm.tsx",
  "src/components/school/PaymentReceipt.tsx",
  "src/components/school/PrintLogo.tsx",
  "src/components/school/ResultsImportDialog.tsx",
  "src/components/school/SchoolLogoBadge.tsx",
  "src/components/school/SponsorBalances.tsx",
  "src/components/school/ai-report.tsx",
  "src/components/school/charts.tsx",
];

const ARABIC = /[؀-ۿ]/;
/** Proper nouns / identifiers that may stay non-Arabic in the madrasa. */
const ALLOWLIST = new Set(["CSV", "Excel", "PDF", "Zaad", "eDahab", "EVC Plus", "MaamulTech"]);

describe("Phase 37 audit: no non-Arabic UI string left in the madrasa", () => {
  it("every t()/label key used on madrasa pages has an Arabic translation", () => {
    const problems: string[] = [];
    for (const file of MADRASA_FILES) {
      const src = readFileSync(join(process.cwd(), file), "utf8");
      const keys = new Set<string>();
      for (const m of src.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g))
        keys.add(JSON.parse(`"${m[1]}"`));
      for (const m of src.matchAll(
        /\bt\(\s*[^"')]*?\?\s*"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g,
      )) {
        keys.add(JSON.parse(`"${m[1]}"`));
        keys.add(JSON.parse(`"${m[2]}"`));
      }
      for (const attr of ["label", "hint", "title", "description"]) {
        for (const m of src.matchAll(new RegExp(`${attr}="([^"]+)"`, "g"))) keys.add(m[1]!);
        for (const m of src.matchAll(new RegExp(`${attr}:\\s*"([^"]+)"`, "g"))) keys.add(m[1]!);
      }
      for (const m of src.matchAll(/errorText\(\w+,\s*"([^"]+)"\)/g)) keys.add(m[1]!);
      for (const key of keys) {
        if (!/[A-Za-z]/.test(key) || ALLOWLIST.has(key)) continue;
        const entry = TRANSLATIONS[key];
        if (!entry) problems.push(`${file}: missing translation for "${key}"`);
        else if (!ARABIC.test(entry.ar))
          problems.push(`${file}: Arabic for "${key}" is not Arabic: "${entry.ar}"`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("no hardcoded JSX text, placeholder, aria-label, toast or confirm string", () => {
    const problems: string[] = [];
    for (const file of MADRASA_FILES) {
      const lines = readFileSync(join(process.cwd(), file), "utf8").split("\n");
      lines.forEach((line, i) => {
        const at = `${file}:${i + 1}`;
        // JSX text on one line: >Some words<
        for (const m of line.matchAll(/>([^<>{}]+)</g)) {
          const text = m[1]!.trim();
          if (/[A-Za-z]{2,}/.test(text) && !ARABIC.test(text) && !line.includes("=>"))
            problems.push(`${at}: JSX text "${text}"`);
        }
        // Multi-line JSX text: a capitalised phrase alone on a line.
        const trimmed = line.trim();
        if (/^[A-Z][A-Za-z]+(?: [A-Za-z0-9,.'’\-/()&:%]+)+$/.test(trimmed))
          problems.push(`${at}: JSX text "${trimmed}"`);
        // Raw attributes that render as words.
        for (const attr of ["placeholder", "aria-label", "alt"]) {
          const m = line.match(new RegExp(`${attr}="([^"]*[A-Za-z]{2,}[^"]*)"`));
          if (m && !ARABIC.test(m[1]!)) problems.push(`${at}: ${attr}="${m[1]}"`);
        }
        // Toasts / confirms with a raw string or template.
        if (/toast\.(success|error|info|warning)\(\s*["`]/.test(line))
          problems.push(`${at}: raw toast string`);
        if (/window\.confirm\(\s*["`]/.test(line)) problems.push(`${at}: raw confirm string`);
      });
    }
    // Known non-UI matches: TS generics and a code comment.
    const real = problems.filter(
      (p) =>
        !p.includes('"Promise"') &&
        !p.includes('"(e: React.ChangeEvent"') &&
        !p.includes('"(labels.length"') &&
        !p.includes('": the sheet must NOT live inside"'),
    );
    expect(real).toEqual([]);
  });
});
