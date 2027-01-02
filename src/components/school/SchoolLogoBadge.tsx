import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";
import { getSchoolLogoDataUrl } from "@/lib/school-logo";

/**
 * Phase 16 — the school logo + name in the layout header (top-left, on
 * every school page), like AR-Rayaan's sidebar badge. Same logo source as
 * the print headers (state.school.logoFileId via getSchoolLogoDataUrl —
 * cached in memory there, so this costs no second download).
 *
 * The logo is NEVER stretched: object-contain with padding inside the
 * circle, so the whole logo fits — a wide banner (Al-Nuur ~3.7:1) renders
 * small but whole. Never object-cover (it would crop the sides) and never
 * a distorted aspect ratio. No logo set → a neutral circle with the
 * school's first letter, so the layout never breaks or leaves a gap.
 */
export function SchoolLogoBadge({
  logoFileId,
  schoolName,
}: {
  logoFileId: string | null | undefined;
  schoolName: string;
}) {
  const t = useT();
  const [logo, setLogo] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void getSchoolLogoDataUrl(logoFileId).then((url) => {
      if (live) setLogo(url);
    });
    return () => {
      live = false;
    };
  }, [logoFileId]);

  const name = schoolName.trim() || "MaamulTech";
  const initial = name.charAt(0).toUpperCase();

  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        data-testid="school-logo-badge"
        className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-full bg-white ring-2 ring-white/60"
      >
        {logo ? (
          <img
            data-testid="school-logo-img"
            src={logo}
            alt={name}
            className="size-10 object-contain p-0.5"
          />
        ) : (
          <span
            data-testid="school-logo-fallback"
            aria-hidden="true"
            className="text-xl font-extrabold text-header"
          >
            {initial}
          </span>
        )}
      </span>
      <span className="min-w-0 leading-none">
        <span
          data-testid="school-logo-name"
          className="block max-w-40 truncate text-base font-extrabold sm:max-w-xs"
        >
          {name}
        </span>
        <span className="mt-1 block text-[9px] font-bold tracking-[0.32em] text-header-muted">
          {t("SCHOOL MANAGEMENT")}
        </span>
      </span>
    </span>
  );
}
