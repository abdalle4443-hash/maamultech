import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { SchoolLogoBadge } from "@/components/school/SchoolLogoBadge";

vi.mock("@/lib/school-logo", () => ({
  getSchoolLogoDataUrl: vi.fn(),
}));

import { getSchoolLogoDataUrl } from "@/lib/school-logo";

const mockedLogo = vi.mocked(getSchoolLogoDataUrl);

describe("SchoolLogoBadge — header school logo (Phase 16)", () => {
  it("renders the logo image when one is set, never stretched", async () => {
    mockedLogo.mockResolvedValue("data:image/png;base64,logo");
    render(<SchoolLogoBadge logoFileId="file-1" schoolName="Al-Nuur Secondary School" />);
    const img = await screen.findByTestId("school-logo-img");
    expect(img.getAttribute("src")).toBe("data:image/png;base64,logo");
    // Never stretched, never cropped: object-contain, not object-cover.
    expect(img.className).toContain("object-contain");
    expect(img.className).not.toContain("object-cover");
    // Circular badge with a white ring, like AR-Rayaan's sidebar badge.
    const badge = screen.getByTestId("school-logo-badge");
    expect(badge.className).toContain("rounded-full");
    expect(badge.className).toContain("ring-2");
    expect(badge.className).toContain("bg-white");
    // No fallback once the logo loads.
    expect(screen.queryByTestId("school-logo-fallback")).toBeNull();
    // School name next to the badge.
    expect(screen.getByTestId("school-logo-name")).toHaveTextContent(
      "Al-Nuur Secondary School",
    );
  });

  it("shows the school's first letter when no logo is set", async () => {
    mockedLogo.mockResolvedValue(null);
    render(<SchoolLogoBadge logoFileId={null} schoolName="Al-Nuur Secondary School" />);
    const fallback = await screen.findByTestId("school-logo-fallback");
    expect(fallback).toHaveTextContent("A");
    expect(screen.queryByTestId("school-logo-img")).toBeNull();
    // The badge slot is still there — no empty gap, layout intact.
    expect(screen.getByTestId("school-logo-badge")).toBeInTheDocument();
    expect(screen.getByTestId("school-logo-name")).toHaveTextContent(
      "Al-Nuur Secondary School",
    );
  });

  it("falls back to MaamulTech when the school has no name and no logo", async () => {
    mockedLogo.mockResolvedValue(null);
    render(<SchoolLogoBadge logoFileId={undefined} schoolName="" />);
    expect(await screen.findByTestId("school-logo-fallback")).toHaveTextContent("M");
    expect(screen.getByTestId("school-logo-name")).toHaveTextContent("MaamulTech");
  });

  it("truncates a long school name instead of pushing the header off", async () => {
    mockedLogo.mockResolvedValue(null);
    render(
      <SchoolLogoBadge
        logoFileId={null}
        schoolName={"Very Long School Name ".repeat(5).trim()}
      />,
    );
    expect(screen.getByTestId("school-logo-name").className).toContain("truncate");
  });

  it("a wide banner keeps its aspect ratio (object-contain, padded)", async () => {
    mockedLogo.mockResolvedValue("data:image/png;base64,banner");
    render(<SchoolLogoBadge logoFileId="file-2" schoolName="Al-Nuur Secondary School" />);
    const img = await screen.findByTestId("school-logo-img");
    // The whole ~3.7:1 banner fits inside the circle — never cropped,
    // never distorted, with padding so it never touches the ring.
    expect(img.className).toContain("object-contain");
    expect(img.className).not.toContain("object-cover");
    expect(img.className).toContain("p-0.5");
  });
});
