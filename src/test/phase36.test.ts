import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { TRANSLATIONS } from "@/lib/i18n";
import { parentChildMadrasaView } from "@/lib/madrasa";
import { createEmptyState } from "@/lib/seed";
import {
  findSurah,
  formatCurrentSurah,
  formatSubcisPortion,
  formatSubcisRange,
  surahOptions,
  surahValue,
  SURAHS,
  validateSubcisRange,
} from "@/lib/surahs";
import type { Student, Subcis } from "@/lib/types";

const student = (partial: Partial<Student>): Student => ({
  id: "st1",
  admissionNo: "S001",
  fullName: "Axmed Cali",
  gender: "Male",
  classId: "c1",
  scholarship: "None",
  sponsorId: null,
  guardianName: "Cali",
  phone: "+252 63 000 0001",
  address: "",
  createdAt: "2027-01-01T00:00:00Z",
  ...partial,
});

describe("Phase 36 surah list", () => {
  it("has all 114 surahs in mushaf order, الفاتحة first and الناس last", () => {
    expect(SURAHS).toHaveLength(114);
    expect(SURAHS.map((s) => s.number)).toEqual(Array.from({ length: 114 }, (_, i) => i + 1));
    expect(SURAHS[0]!).toEqual({ number: 1, arabic: "الفاتحة", somali: "Al-Faatixa", ayahs: 7 });
    expect(SURAHS[1]!.arabic).toBe("البقرة");
    expect(SURAHS[35]!.arabic).toBe("يس");
    expect(SURAHS[66]!.arabic).toBe("الملك");
    expect(SURAHS[113]!).toEqual({ number: 114, arabic: "الناس", somali: "An-Naas", ayahs: 6 });
    // No duplicate names in either language.
    expect(new Set(SURAHS.map((s) => s.arabic)).size).toBe(114);
    expect(new Set(SURAHS.map((s) => s.somali)).size).toBe(114);
  });

  it("every surah is findable by stored value, Arabic name, Somali name and number", () => {
    for (const surah of SURAHS) {
      expect(findSurah(surahValue(surah))?.number).toBe(surah.number);
      expect(findSurah(surah.arabic)?.number).toBe(surah.number);
      expect(findSurah(surah.somali)?.number).toBe(surah.number);
      expect(findSurah(String(surah.number))?.number).toBe(surah.number);
    }
  });

  it("selection saves as the numbered Arabic + Somali display string", () => {
    expect(surahValue(SURAHS[66]!)).toBe("67. الملك (Al-Mulk)");
    expect(surahValue(SURAHS[0]!)).toBe("1. الفاتحة (Al-Faatixa)");
    expect(surahValue(SURAHS[113]!)).toBe("114. الناس (An-Naas)");
  });
});

describe("Phase 36 legacy free-text values", () => {
  it("recognises old free text and displays it canonically", () => {
    expect(formatCurrentSurah("Al-Mulk")).toBe("67. الملك (Al-Mulk)");
    expect(formatCurrentSurah("Yusuf")).toBe("12. يوسف (Yuusuf)");
    expect(formatCurrentSurah("الملك")).toBe("67. الملك (Al-Mulk)");
    expect(formatCurrentSurah("67")).toBe("67. الملك (Al-Mulk)");
    expect(formatCurrentSurah("2. البقرة")).toBe("2. البقرة (Al-Baqara)");
  });

  it("unrecognised old values still show exactly as written", () => {
    expect(formatCurrentSurah("Juz Camma")).toBe("Juz Camma");
    expect(formatCurrentSurah("")).toBe("");
    expect(formatCurrentSurah(undefined)).toBe("");
    expect(findSurah("115")).toBeNull();
  });

  it("dropdown options: 114 surahs, plus an unrecognised legacy value kept as-is", () => {
    expect(surahOptions("")).toHaveLength(114);
    expect(surahOptions("Al-Mulk")).toHaveLength(114);
    const withLegacy = surahOptions("Juz Camma");
    expect(withLegacy).toHaveLength(115);
    expect(withLegacy[0]!).toEqual({ value: "Juz Camma", label: "Juz Camma" });
    expect(withLegacy[1]!.value).toBe("1. الفاتحة (Al-Faatixa)");
    expect(withLegacy[114]!.value).toBe("114. الناس (An-Naas)");
  });

  it("parent view shows the canonical surah for a legacy value", () => {
    const state = { ...createEmptyState(), students: [student({ currentSurah: "Al-Mulk" })] };
    expect(parentChildMadrasaView(state, "st1").xifdi.currentSurah).toBe("67. الملك (Al-Mulk)");
  });
});

describe("Phase 36 registration form", () => {
  it("madrasa current surah is a selection of all 114, not free text", () => {
    const registration = readFileSync("src/routes/_school/registration.tsx", "utf8");
    expect(registration).toContain("surahOptions(f.currentSurah)");
    expect(registration).toContain('t("Select surah")');
    expect(registration).not.toContain('placeholder={t("e.g. Al-Mulk")}');
    // Legacy values are normalised on open so the right surah is preselected.
    expect(registration).toContain("formatCurrentSurah(student?.currentSurah)");
  });

  it("labels exist in Somali and Arabic", () => {
    expect(TRANSLATIONS["Select surah"]!).toEqual({ so: "Dooro suuradda", ar: "اختر السورة" });
    expect(TRANSLATIONS["Current surah"]!.so).toBe("Suuradda hadda");
    expect(TRANSLATIONS["Current surah"]!.ar).toBe("السورة الحالية");
  });
});

describe("Phase 36 ayah counts", () => {
  it("correct counts, total 6236", () => {
    expect(SURAHS.reduce((sum, x) => sum + x.ayahs, 0)).toBe(6236);
    expect(SURAHS[1]!.ayahs).toBe(286); // البقرة
    expect(SURAHS[8]!.ayahs).toBe(129); // التوبة
    expect(SURAHS[17]!.ayahs).toBe(110); // الكهف
    expect(SURAHS[35]!.ayahs).toBe(83); // يس
    expect(SURAHS[66]!.ayahs).toBe(30); // الملك
    expect(SURAHS[107]!.ayahs).toBe(3); // الكوثر
    expect(SURAHS[111]!.ayahs).toBe(4); // الإخلاص
    expect(Math.min(...SURAHS.map((x) => x.ayahs))).toBe(3);
  });
});

describe("Phase 36 subcis from–to validation", () => {
  const ok = { fromSurah: 2, fromAyah: 1, toSurah: 2, toAyah: 20 };

  it("valid ranges, including same ayah and across surahs", () => {
    expect(validateSubcisRange(ok)).toBeNull();
    expect(validateSubcisRange({ fromSurah: 2, fromAyah: 20, toSurah: 2, toAyah: 20 })).toBeNull();
    expect(validateSubcisRange({ fromSurah: 2, fromAyah: 286, toSurah: 3, toAyah: 1 })).toBeNull();
    expect(validateSubcisRange({ fromSurah: 1, fromAyah: 1, toSurah: 114, toAyah: 6 })).toBeNull();
    expect(
      validateSubcisRange({ fromSurah: 114, fromAyah: 6, toSurah: 114, toAyah: 6 }),
    ).toBeNull();
  });

  it("ayah boundaries: 0, over the surah count, non-integer", () => {
    expect(validateSubcisRange({ ...ok, fromAyah: 0 })).toBe("from-ayah");
    expect(validateSubcisRange({ ...ok, fromAyah: 287 })).toBe("from-ayah"); // البقرة has 286
    expect(validateSubcisRange({ ...ok, toAyah: 287 })).toBe("to-ayah");
    expect(validateSubcisRange({ fromSurah: 1, fromAyah: 8, toSurah: 1, toAyah: 8 })).toBe(
      "from-ayah",
    ); // الفاتحة has 7
    expect(validateSubcisRange({ fromSurah: 114, fromAyah: 1, toSurah: 114, toAyah: 7 })).toBe(
      "to-ayah",
    ); // الناس has 6
    expect(validateSubcisRange({ ...ok, fromAyah: 1.5 })).toBe("from-ayah");
    expect(validateSubcisRange({ ...ok, toAyah: Number.NaN })).toBe("to-ayah");
  });

  it("surah boundaries and end before start", () => {
    expect(validateSubcisRange({ ...ok, fromSurah: 0 })).toBe("from-surah");
    expect(validateSubcisRange({ ...ok, toSurah: 115 })).toBe("to-surah");
    expect(validateSubcisRange({ fromSurah: 2, fromAyah: 20, toSurah: 2, toAyah: 1 })).toBe(
      "order",
    );
    expect(validateSubcisRange({ fromSurah: 3, fromAyah: 1, toSurah: 2, toAyah: 286 })).toBe(
      "order",
    );
  });

  it("display: start → end in Arabic + Somali", () => {
    expect(formatSubcisRange(ok)).toBe("البقرة (Al-Baqara) 1 → البقرة (Al-Baqara) 20");
    expect(formatSubcisRange({ fromSurah: 67, fromAyah: 1, toSurah: 68, toAyah: 10 })).toBe(
      "الملك (Al-Mulk) 1 → القلم (Al-Qalam) 10",
    );
  });

  it("stored record: structured range displays, legacy free text unchanged", () => {
    expect(formatSubcisPortion({ portion: "old text", ...ok })).toBe(
      "البقرة (Al-Baqara) 1 → البقرة (Al-Baqara) 20",
    );
    expect(formatSubcisPortion({ portion: "Al-Mulk 1-10" })).toBe("Al-Mulk 1-10");
    // Corrupt/partial range fields fall back to the stored text.
    expect(formatSubcisPortion({ portion: "Al-Mulk 1-10", fromSurah: 67 })).toBe("Al-Mulk 1-10");
    expect(
      formatSubcisPortion({ portion: "x", fromSurah: 2, fromAyah: 999, toSurah: 2, toAyah: 999 }),
    ).toBe("x");
  });

  it("parent portal shows the from–to range; legacy record shows its text", () => {
    const base = createEmptyState();
    const mk = (subcis: Partial<Subcis> & { portion: string }) => ({
      ...base,
      students: [student({})],
      subcis: [
        {
          id: "sb1",
          classId: "c1",
          date: "2027-01-02",
          createdBy: "teacher",
          createdAt: "2027-01-02T00:00:00Z",
          ...subcis,
        },
      ],
      subcisMarks: [{ id: "m1", subcisId: "sb1", studentId: "st1", knew: true }],
    });
    expect(
      parentChildMadrasaView(mk({ portion: formatSubcisRange(ok), ...ok }), "st1").latestSubcis
        ?.portion,
    ).toBe("البقرة (Al-Baqara) 1 → البقرة (Al-Baqara) 20");
    expect(
      parentChildMadrasaView(mk({ portion: "Al-Mulk 1-10" }), "st1").latestSubcis?.portion,
    ).toBe("Al-Mulk 1-10");
  });

  it("subcis form: from/to surah selections + ayah inputs, no free-text portion", () => {
    const page = readFileSync("src/routes/_school/subcis.tsx", "utf8");
    expect(page).toContain('t("From surah")');
    expect(page).toContain('t("From ayah")');
    expect(page).toContain('t("To surah")');
    expect(page).toContain('t("To ayah")');
    expect(page).toContain("validateSubcisRange(range)");
    expect(page).toContain("formatSubcisPortion(current)");
    expect(page).not.toContain('placeholder={t("e.g. Al-Mulk 1–10")}');
  });

  it("from/to labels exist in Somali and Arabic", () => {
    expect(TRANSLATIONS["From surah"]!).toEqual({
      so: "Suuradda laga bilaabayo",
      ar: "سورة البداية",
    });
    expect(TRANSLATIONS["To surah"]!).toEqual({
      so: "Suuradda lagu joojinayo",
      ar: "سورة النهاية",
    });
    expect(TRANSLATIONS["From ayah"]!.so).toBe("Aayadda laga bilaabayo");
    expect(TRANSLATIONS["To ayah"]!.ar).toBe("آية النهاية");
    expect(TRANSLATIONS["The subcis end must be at or after its start."]!.so).toContain(
      "lagu joojinayo",
    );
  });
});
