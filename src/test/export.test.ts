import { describe, expect, it } from "vitest";

import { fitLogoBox } from "@/lib/export";

describe("fitLogoBox — PDF logo keeps its aspect ratio (Phase 7 fix, Phase 13 box doubled, Phase 13.1 height 15mm)", () => {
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

  it("leaves a 56:15 logo unchanged", () => {
    const s = fitLogoBox(560, 150);
    expect(s.width).toBeCloseTo(56, 6);
    expect(s.height).toBeCloseTo(15, 6);
  });

  it("fits a square logo to the 15mm height cap", () => {
    const s = fitLogoBox(200, 200);
    expect(s.width).toBeCloseTo(15, 6);
    expect(s.height).toBeCloseTo(15, 6);
  });

  it("falls back to the full box for invalid dimensions", () => {
    expect(fitLogoBox(0, 0)).toEqual({ width: 56, height: 15 });
    expect(fitLogoBox(-5, 100)).toEqual({ width: 56, height: 15 });
  });

  it("never stretches: drawn ratio equals natural ratio", () => {
    const s = fitLogoBox(640, 180);
    expect(s.width / s.height).toBeCloseTo(640 / 180, 6);
  });
});
