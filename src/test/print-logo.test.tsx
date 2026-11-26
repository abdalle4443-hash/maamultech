import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";

import {
  fitLogoBox,
  pdfHeaderLayout,
  PRINT_HEADER_LOGO_BOX_CLASS,
  PRINT_HEADER_LOGO_IMG_CLASS,
  PRINT_LOGO_BOX_MM,
} from "@/lib/print-logo";
import { PrintLogo } from "@/components/school/PrintLogo";

describe("fitLogoBox — logo keeps its aspect ratio (Phase 10 shared rule)", () => {
  it("keeps a wide logo's ratio, capped at 56mm wide", () => {
    const s = fitLogoBox(560, 120);
    expect(s.width).toBeCloseTo(56, 6);
    expect(s.height).toBeCloseTo(12, 6);
  });

  it("keeps a tall logo's ratio, capped at 15mm tall", () => {
    const s = fitLogoBox(100, 200);
    expect(s.width).toBeCloseTo(7.5, 6);
    expect(s.height).toBeCloseTo(15, 6);
  });

  it("fits a square logo to the 15mm height cap", () => {
    const s = fitLogoBox(200, 200);
    expect(s.width).toBeCloseTo(15, 6);
    expect(s.height).toBeCloseTo(15, 6);
  });

  it("never stretches: drawn ratio equals natural ratio", () => {
    const s = fitLogoBox(640, 180);
    expect(s.width / s.height).toBeCloseTo(640 / 180, 6);
  });

  it("falls back to the full box for invalid dimensions", () => {
    expect(fitLogoBox(0, 0)).toEqual({ width: 56, height: 15 });
    expect(fitLogoBox(-5, 100)).toEqual({ width: 56, height: 15 });
  });

  it("a ~3.7:1 banner (Al-Nuur) renders 56mm wide and 15mm tall", () => {
    // Phase 13.1: height is the binding constraint — the banner's inner
    // text stays readable at 15mm tall instead of ~5-6px in the old slot.
    const s = fitLogoBox(1120, 300);
    expect(s.width).toBeCloseTo(56, 6);
    expect(s.height).toBeCloseTo(15, 6);
  });
});

describe("pdfHeaderLayout — logo vertically centered, content below the header", () => {
  const cases = [
    { label: "wide logo", logo: fitLogoBox(560, 120) },
    { label: "tall logo", logo: fitLogoBox(100, 200) },
    { label: "square logo", logo: fitLogoBox(200, 200) },
    { label: "full-box logo", logo: fitLogoBox(560, 150) },
  ];

  it.each(cases)("centers the $label against the school name", ({ logo }) => {
    const l = pdfHeaderLayout(logo);
    // The logo's vertical middle sits exactly on the name's baseline.
    expect(l.logoY + logo.height / 2).toBeCloseTo(l.nameY, 6);
    // The logo never starts above the header block's top edge.
    expect(l.logoY).toBeGreaterThanOrEqual(l.top);
    // The logo never runs past the header block's bottom edge.
    expect(l.logoY + logo.height).toBeLessThanOrEqual(l.top + l.height + 1e-9);
  });

  it("starts content below the header at the same Y for every logo shape", () => {
    const ys = cases.map(({ logo }) => pdfHeaderLayout(logo).contentY);
    for (const y of ys) {
      expect(y).toBe(27);
    }
  });

  it("starts content below the taller of logo and title block", () => {
    for (const { logo } of cases) {
      const l = pdfHeaderLayout(logo);
      expect(l.contentY).toBeGreaterThan(l.top + logo.height);
      expect(l.contentY).toBe(l.top + l.height + 6);
    }
  });

  it("a short wide logo no longer rides high: it is pushed down into the block", () => {
    const l = pdfHeaderLayout(fitLogoBox(560, 120)); // 56mm × 12mm
    // Old code drew it at y=6 (top edge); the shared rule centers it.
    expect(l.logoY).toBeCloseTo(7.5, 6);
    expect(l.nameY).toBeCloseTo(13.5, 6);
  });

  it("is well-defined with no logo", () => {
    const l = pdfHeaderLayout(null);
    expect(l.height).toBe(PRINT_LOGO_BOX_MM.height);
    expect(l.nameY).toBeCloseTo(13.5, 6);
    expect(l.contentY).toBe(27);
  });
});

describe("PrintLogo — print-header logo slot (Phase 10 shared rule, Phase 13 doubled, Phase 13.1 widened)", () => {
  it("renders the logo in a fixed-height, centered slot", () => {
    const { container } = render(<PrintLogo src="data:image/png;base64,abc" />);
    const box = container.firstElementChild as HTMLElement;
    expect(box.className).toContain("h-24");
    expect(box.className).toContain("items-center");
    expect(box.className).toContain("justify-center");
    const img = container.querySelector("img") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("data:image/png;base64,abc");
    expect(img.className).toContain("max-h-24");
    expect(img.className).toContain("max-w-96");
    expect(img.className).toContain("object-contain");
  });

  it("renders nothing when no logo is set", () => {
    const { container } = render(<PrintLogo src={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("the shared classes cap width so a very wide logo cannot push the name off", () => {
    expect(PRINT_HEADER_LOGO_BOX_CLASS).toContain("max-w-96");
    expect(PRINT_HEADER_LOGO_IMG_CLASS).toContain("max-w-96");
  });
});
