/**
 * Phase 10 — ONE shared rule for the school logo on every printout.
 *
 * Print paths that draw the logo (all of them use this module):
 *  - Screen print (window.print) on every school page: the PrintHeader in
 *    src/routes/_school.tsx renders <PrintLogo> (src/components/school).
 *  - PDF exports: downloadPDF in src/lib/export.ts draws the logo with
 *    pdfHeaderLayout() below.
 *
 * The rule:
 *  1. The logo keeps its real aspect ratio — never stretched.
 *  2. It lives in a fixed-size box and is vertically centered against the
 *     school-name/title block, so wide, tall and square logos all sit
 *     centered — never riding high or clipped at the top edge.
 *  3. Content starts below the taller of the logo and the title block, at
 *     the same Y on every printout, so the header looks identical on
 *     payment receipts, invoices, report cards, students and PDF exports.
 *  4. Nothing else changes: logo upload/storage, school name/address and
 *     all finance/invoice/attendance logic are untouched.
 */

/** PDF logo box (mm) — Phase 13.1: 56mm wide × 15mm tall. The height is
 *  the binding constraint for wide banners: the user's Al-Nuur banner is
 *  ~3.7:1 wide, so it renders ~56mm × 15mm and its inner text stays
 *  readable. Doubling the width alone did nothing (Phase 13's 56×28 box
 *  still squeezed the banner's text to ~5-6px). The box is still a cap,
 *  not a stretch: fitLogoBox keeps the aspect ratio, so square/tall
 *  logos stay centered too. */
export const PRINT_LOGO_BOX_MM = { width: 56, height: 15 } as const;

/** PDF header: distance from the page top to the header block (mm). */
export const PRINT_LOGO_HEADER_TOP_MM = 6;

/** PDF header: gap between the header block and the title/content (mm). */
export const PRINT_LOGO_HEADER_GAP_MM = 6;

/**
 * Screen print header: the logo slot. Fixed height (h-24 = 96px, doubled
 * in Phase 13) matching a two-line school-name block at the larger size,
 * capped width (max-w-96 = 384px) so a very wide logo cannot push the name
 * off, flex-centered so the image always sits in the middle of the slot.
 * Phase 13.1: the height is the binding constraint — a ~3.7:1 banner
 * renders ~355px × 96px here, with its inner text readable.
 */
export const PRINT_HEADER_LOGO_BOX_CLASS =
  "flex h-24 max-w-96 shrink-0 items-center justify-center";

/** The logo image itself: never taller/wider than its slot, aspect kept. */
export const PRINT_HEADER_LOGO_IMG_CLASS = "max-h-24 max-w-96 object-contain";

/**
 * Scale a logo to fit inside a max box (default 56mm × 15mm) WITHOUT
 * stretching: the drawn width/height keep the image's natural aspect ratio.
 * Invalid dimensions fall back to the full box (the caller treats a
 * zero-size image as unusable before drawing).
 */
export function fitLogoBox(
  naturalWidth: number,
  naturalHeight: number,
  maxWidth = PRINT_LOGO_BOX_MM.width,
  maxHeight = PRINT_LOGO_BOX_MM.height,
): { width: number; height: number } {
  if (!naturalWidth || !naturalHeight || naturalWidth <= 0 || naturalHeight <= 0) {
    return { width: maxWidth, height: maxHeight };
  }
  const scale = Math.min(maxWidth / naturalWidth, maxHeight / naturalHeight);
  return { width: naturalWidth * scale, height: naturalHeight * scale };
}

export interface PdfHeaderLayout {
  /** Top edge of the header block, in mm from the page top. */
  top: number;
  /** Height of the header block, in mm (taller of logo and title block). */
  height: number;
  /** Y (mm) to draw the logo at, so it is centered in the header block. */
  logoY: number;
  /** Y (mm) of the school-name text baseline (drawn with baseline "middle"). */
  nameY: number;
  /** Y (mm) where the title/content starts — below the header block. */
  contentY: number;
}

/**
 * Geometry for the PDF header, from a logo already fitted with fitLogoBox
 * (or null when there is no usable logo). The logo is vertically centered
 * in a header block at least PRINT_LOGO_BOX_MM.height tall, the school name
 * sits on the same middle line, and content starts below the block — so a
 * short wide logo no longer rides high at the top edge, and the title
 * starts at the same Y on every PDF no matter the logo's shape.
 */
export function pdfHeaderLayout(logo: { width: number; height: number } | null): PdfHeaderLayout {
  const top = PRINT_LOGO_HEADER_TOP_MM;
  const height = Math.max(logo?.height ?? 0, PRINT_LOGO_BOX_MM.height);
  const logoY = logo ? top + (height - logo.height) / 2 : top;
  return {
    top,
    height,
    logoY,
    nameY: top + height / 2,
    contentY: top + height + PRINT_LOGO_HEADER_GAP_MM,
  };
}
