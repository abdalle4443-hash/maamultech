import {
  PRINT_HEADER_LOGO_BOX_CLASS,
  PRINT_HEADER_LOGO_IMG_CLASS,
} from "@/lib/print-logo";

/**
 * Phase 10 — the school logo in the print header (shared rule, see
 * src/lib/print-logo.ts). Fixed-height slot, image centered with
 * object-contain: wide, tall and square logos all sit vertically centered
 * against the school name instead of riding high or clipping at the top.
 */
export function PrintLogo({ src }: { src: string | null }) {
  if (!src) return null;
  return (
    <div className={PRINT_HEADER_LOGO_BOX_CLASS}>
      <img src={src} alt="" className={PRINT_HEADER_LOGO_IMG_CLASS} />
    </div>
  );
}
