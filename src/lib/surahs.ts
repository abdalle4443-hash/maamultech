/**
 * Phase 36: the 114 surahs of the Qur'aan, in standard mushaf order,
 * for the madrasa "Suuradda hadda" (current surah) selection.
 *
 * `Student.currentSurah` stays a plain string (Phase 33 free text), so
 * old records keep working: a selection is stored as the display string
 * "67. الملك (Al-Mulk)", and legacy free-text values ("Al-Mulk",
 * "Yusuf", "الملك", "67") are recognised and shown in that same
 * canonical form. A value that matches no surah is kept exactly as
 * written — never dropped or guessed.
 */
import { getFormatLanguage } from "./format";

export interface Surah {
  number: number;
  /** Arabic name, e.g. "الفاتحة". */
  arabic: string;
  /** Somali transliteration, e.g. "Al-Faatixa". */
  somali: string;
  /** Number of ayahs in the surah (standard Madani mushaf count). */
  ayahs: number;
}

const NAMES: [string, string][] = [
  ["الفاتحة", "Al-Faatixa"],
  ["البقرة", "Al-Baqara"],
  ["آل عمران", "Aali Cimraan"],
  ["النساء", "An-Nisaa"],
  ["المائدة", "Al-Maa'ida"],
  ["الأنعام", "Al-Ancaam"],
  ["الأعراف", "Al-Acraaf"],
  ["الأنفال", "Al-Anfaal"],
  ["التوبة", "At-Tawba"],
  ["يونس", "Yuunus"],
  ["هود", "Huud"],
  ["يوسف", "Yuusuf"],
  ["الرعد", "Ar-Racd"],
  ["إبراهيم", "Ibraahiim"],
  ["الحجر", "Al-Xijr"],
  ["النحل", "An-Naxl"],
  ["الإسراء", "Al-Israa"],
  ["الكهف", "Al-Kahf"],
  ["مريم", "Maryam"],
  ["طه", "Daa-Haa"],
  ["الأنبياء", "Al-Anbiyaa"],
  ["الحج", "Al-Xaj"],
  ["المؤمنون", "Al-Mu'minuun"],
  ["النور", "An-Nuur"],
  ["الفرقان", "Al-Furqaan"],
  ["الشعراء", "Ash-Shucaraa"],
  ["النمل", "An-Naml"],
  ["القصص", "Al-Qasas"],
  ["العنكبوت", "Al-Cankabuut"],
  ["الروم", "Ar-Ruum"],
  ["لقمان", "Luqmaan"],
  ["السجدة", "As-Sajda"],
  ["الأحزاب", "Al-Axzaab"],
  ["سبأ", "Saba"],
  ["فاطر", "Faadir"],
  ["يس", "Yaa-Siin"],
  ["الصافات", "As-Saaffaat"],
  ["ص", "Saad"],
  ["الزمر", "Az-Zumar"],
  ["غافر", "Ghaafir"],
  ["فصلت", "Fussilat"],
  ["الشورى", "Ash-Shuuraa"],
  ["الزخرف", "Az-Zukhruf"],
  ["الدخان", "Ad-Dukhaan"],
  ["الجاثية", "Al-Jaathiya"],
  ["الأحقاف", "Al-Axqaaf"],
  ["محمد", "Muxammad"],
  ["الفتح", "Al-Fatx"],
  ["الحجرات", "Al-Xujuraat"],
  ["ق", "Qaaf"],
  ["الذاريات", "Adh-Dhaariyaat"],
  ["الطور", "Ad-Duur"],
  ["النجم", "An-Najm"],
  ["القمر", "Al-Qamar"],
  ["الرحمن", "Ar-Raxmaan"],
  ["الواقعة", "Al-Waaqica"],
  ["الحديد", "Al-Xadiid"],
  ["المجادلة", "Al-Mujaadila"],
  ["الحشر", "Al-Xashr"],
  ["الممتحنة", "Al-Mumtaxana"],
  ["الصف", "As-Saff"],
  ["الجمعة", "Al-Jumca"],
  ["المنافقون", "Al-Munaafiquun"],
  ["التغابن", "At-Taghaabun"],
  ["الطلاق", "Ad-Dalaaq"],
  ["التحريم", "At-Taxriim"],
  ["الملك", "Al-Mulk"],
  ["القلم", "Al-Qalam"],
  ["الحاقة", "Al-Xaaqqa"],
  ["المعارج", "Al-Macaarij"],
  ["نوح", "Nuux"],
  ["الجن", "Al-Jinn"],
  ["المزمل", "Al-Muzzammil"],
  ["المدثر", "Al-Muddaththir"],
  ["القيامة", "Al-Qiyaama"],
  ["الإنسان", "Al-Insaan"],
  ["المرسلات", "Al-Mursalaat"],
  ["النبأ", "An-Naba"],
  ["النازعات", "An-Naazicaat"],
  ["عبس", "Cabasa"],
  ["التكوير", "At-Takwiir"],
  ["الانفطار", "Al-Infidaar"],
  ["المطففين", "Al-Mudaffifiin"],
  ["الانشقاق", "Al-Inshiqaaq"],
  ["البروج", "Al-Buruuj"],
  ["الطارق", "Ad-Daariq"],
  ["الأعلى", "Al-Aclaa"],
  ["الغاشية", "Al-Ghaashiya"],
  ["الفجر", "Al-Fajr"],
  ["البلد", "Al-Balad"],
  ["الشمس", "Ash-Shams"],
  ["الليل", "Al-Layl"],
  ["الضحى", "Ad-Duxaa"],
  ["الشرح", "Ash-Sharx"],
  ["التين", "At-Tiin"],
  ["العلق", "Al-Calaq"],
  ["القدر", "Al-Qadr"],
  ["البينة", "Al-Bayyina"],
  ["الزلزلة", "Az-Zalzala"],
  ["العاديات", "Al-Caadiyaat"],
  ["القارعة", "Al-Qaarica"],
  ["التكاثر", "At-Takaathur"],
  ["العصر", "Al-Casr"],
  ["الهمزة", "Al-Humaza"],
  ["الفيل", "Al-Fiil"],
  ["قريش", "Quraysh"],
  ["الماعون", "Al-Maacuun"],
  ["الكوثر", "Al-Kawthar"],
  ["الكافرون", "Al-Kaafiruun"],
  ["النصر", "An-Nasr"],
  ["المسد", "Al-Masad"],
  ["الإخلاص", "Al-Ikhlaas"],
  ["الفلق", "Al-Falaq"],
  ["الناس", "An-Naas"],
];

/** Ayah count per surah, in mushaf order (total 6236). */
const AYAH_COUNTS = [
  7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135, 112,
  78, 118, 64, 77, 227, 93, 88, 69, 60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37,
  35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11, 11, 18, 12, 12, 30, 52, 52,
  44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8,
  8, 19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6,
];

export const SURAHS: Surah[] = NAMES.map(([arabic, somali], i) => ({
  number: i + 1,
  arabic,
  somali,
  ayahs: AYAH_COUNTS[i]!,
}));

/** The stored form of a selection, e.g. "67. الملك (Al-Mulk)". */
export function surahValue(surah: Surah): string {
  return `${surah.number}. ${surah.arabic} (${surah.somali})`;
}

/**
 * Phase 37: what the user reads. In Arabic (the madrasa, always) the
 * Somali transliteration in parentheses is dropped — "67. الملك" —
 * while the stored value above is unchanged.
 */
export function surahLabel(surah: Surah): string {
  return getFormatLanguage() === "ar" ? `${surah.number}. ${surah.arabic}` : surahValue(surah);
}

/**
 * Loose key for recognising legacy free text: case, punctuation,
 * doubled Somali vowels (Yuusuf = Yusuf), Arabic harakat and the
 * leading article (Al-/An-/Ash-… or ال) are all ignored.
 */
function looseKey(raw: string): string {
  let s = raw
    .trim()
    .toLowerCase()
    .replace(/[ً-ٰٟ]/g, "") // Arabic diacritics
    .replace(/^(?:\d{1,3})\s*[.)\-–—:]?\s*/, "") // leading "67." numbering
    .replace(/[^a-z؀-ۿ]/g, "");
  s = s.replace(/([aeiou])\1+/g, "$1");
  s = s.replace(/^(?:al|an|ar|as|ash|at|ad|adh|az)(?=[a-z]{2,})/, "");
  s = s.replace(/^ال/, "");
  return s;
}

const LOOKUP = new Map<string, Surah>();
for (const surah of SURAHS) {
  for (const name of [surah.arabic, surah.somali, surahValue(surah)]) {
    const key = looseKey(name);
    // Only unambiguous keys are kept, so a loose match never guesses.
    if (key && !LOOKUP.has(key)) LOOKUP.set(key, surah);
    else if (key && LOOKUP.get(key) !== surah) LOOKUP.delete(key);
  }
}

/** The surah a stored/legacy value refers to, or null if unrecognised. */
export function findSurah(value: string | null | undefined): Surah | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  if (/^\d{1,3}$/.test(raw)) {
    const n = Number(raw);
    return n >= 1 && n <= 114 ? SURAHS[n - 1]! : null;
  }
  return LOOKUP.get(looseKey(raw)) ?? null;
}

/**
 * Canonical display for a stored current-surah value: the numbered
 * Arabic + Somali form when recognised, otherwise the original text
 * unchanged (old free-text values still show).
 */
export function formatCurrentSurah(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  if (!raw) return "";
  const surah = findSurah(raw);
  return surah ? surahLabel(surah) : raw;
}

/**
 * Options for the selection dropdown: all 114 surahs, plus — when the
 * current value is unrecognised legacy free text — that value itself,
 * so opening the edit form never silently loses it.
 */
export function surahOptions(
  currentValue: string | null | undefined,
): { value: string; label: string }[] {
  const options = SURAHS.map((s) => ({ value: surahValue(s), label: surahLabel(s) }));
  const raw = (currentValue ?? "").trim();
  if (raw && !findSurah(raw)) options.unshift({ value: raw, label: raw });
  return options;
}

/* ---------------- subcis from–to range (Phase 36) ---------------- */

/** Where a subcis starts and where it ends (surah numbers 1–114). */
export interface SubcisRange {
  fromSurah: number;
  fromAyah: number;
  toSurah: number;
  toAyah: number;
}

export type SubcisRangeError = "from-surah" | "from-ayah" | "to-surah" | "to-ayah" | "order";

function surahByNumber(n: number): Surah | null {
  return Number.isInteger(n) && n >= 1 && n <= 114 ? SURAHS[n - 1]! : null;
}

/**
 * Null when the range is valid: both surahs chosen, each ayah within
 * its surah's ayah count, and the end at or after the start.
 */
export function validateSubcisRange(range: SubcisRange): SubcisRangeError | null {
  const from = surahByNumber(range.fromSurah);
  if (!from) return "from-surah";
  if (!Number.isInteger(range.fromAyah) || range.fromAyah < 1 || range.fromAyah > from.ayahs)
    return "from-ayah";
  const to = surahByNumber(range.toSurah);
  if (!to) return "to-surah";
  if (!Number.isInteger(range.toAyah) || range.toAyah < 1 || range.toAyah > to.ayahs)
    return "to-ayah";
  if (range.toSurah < range.fromSurah) return "order";
  if (range.toSurah === range.fromSurah && range.toAyah < range.fromAyah) return "order";
  return null;
}

/**
 * "البقرة (Al-Baqara) 1 → البقرة (Al-Baqara) 20" — start → end.
 * Phase 37: in Arabic, Arabic names only: "البقرة 1 إلى البقرة 20".
 */
export function formatSubcisRange(range: SubcisRange): string {
  const from = surahByNumber(range.fromSurah);
  const to = surahByNumber(range.toSurah);
  if (!from || !to) return "";
  if (getFormatLanguage() === "ar")
    return `${from.arabic} ${range.fromAyah} إلى ${to.arabic} ${range.toAyah}`;
  return `${from.arabic} (${from.somali}) ${range.fromAyah} → ${to.arabic} (${to.somali}) ${range.toAyah}`;
}

/**
 * Display for a stored subcis record: the structured from–to range
 * when present (Phase 36), otherwise the old free-text portion
 * exactly as written.
 */
export function formatSubcisPortion(record: {
  portion: string;
  fromSurah?: number;
  fromAyah?: number;
  toSurah?: number;
  toAyah?: number;
}): string {
  const { fromSurah, fromAyah, toSurah, toAyah } = record;
  if (
    fromSurah !== undefined &&
    fromAyah !== undefined &&
    toSurah !== undefined &&
    toAyah !== undefined &&
    validateSubcisRange({ fromSurah, fromAyah, toSurah, toAyah }) === null
  ) {
    return formatSubcisRange({ fromSurah, fromAyah, toSurah, toAyah });
  }
  return record.portion;
}
