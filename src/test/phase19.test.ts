import { describe, expect, it } from "vitest";

import {
  announcementVisibleTo,
  certificateNumber,
  certificateVerifyUrl,
  diffWorkspace,
  isCertificateNumber,
  normalizeCertificateNumber,
  sortAnnouncements,
  validateAnnouncementInput,
  type AnnouncementLike,
} from "@/lib/phase19";
import { createEmptyState } from "@/lib/seed";

const base: AnnouncementLike = {
  audience: "all",
  classId: null,
  priority: "normal",
  pinned: false,
  expiresAt: null,
  createdAt: "2026-12-31T10:00:00.000Z",
};

describe("targeted announcements", () => {
  it("all reaches every role; teachers only reaches teachers", () => {
    expect(announcementVisibleTo(base, { role: "parent", classIds: [] })).toBe(true);
    const teachers = { ...base, audience: "teachers" as const };
    expect(announcementVisibleTo(teachers, { role: "teacher", classIds: [] })).toBe(true);
    expect(announcementVisibleTo(teachers, { role: "parent", classIds: [] })).toBe(false);
    expect(announcementVisibleTo(teachers, { role: "cashier", classIds: [] })).toBe(false);
  });

  it("class announcement reaches only people linked to that class", () => {
    const forClass = { ...base, audience: "class" as const, classId: "c1" };
    expect(announcementVisibleTo(forClass, { role: "parent", classIds: ["c1"] })).toBe(true);
    expect(announcementVisibleTo(forClass, { role: "parent", classIds: ["c2"] })).toBe(false);
    expect(announcementVisibleTo(forClass, { role: "teacher", classIds: [] })).toBe(false);
  });

  it("expired announcements hide from everyone except the admin", () => {
    const expired = { ...base, expiresAt: "2026-01-01T00:00:00.000Z" };
    const now = new Date("2026-12-31T00:00:00.000Z");
    expect(announcementVisibleTo(expired, { role: "teacher", classIds: [] }, now)).toBe(false);
    expect(announcementVisibleTo(expired, { role: "school_admin", classIds: [] }, now)).toBe(true);
  });

  it("sorts pinned, then high priority, then newest", () => {
    const rows = sortAnnouncements([
      { ...base, createdAt: "2026-12-31T12:00:00.000Z" },
      { ...base, priority: "high" as const, createdAt: "2026-12-30T12:00:00.000Z" },
      { ...base, pinned: true, createdAt: "2026-12-29T12:00:00.000Z" },
    ]);
    expect(rows.map((r) => r.createdAt)).toEqual([
      "2026-12-29T12:00:00.000Z",
      "2026-12-30T12:00:00.000Z",
      "2026-12-31T12:00:00.000Z",
    ]);
  });

  it("validates input and requires a class for class audience", () => {
    expect(() => validateAnnouncementInput({ title: "T", body: "B", audience: "class" })).toThrow(
      /class/i,
    );
    expect(() => validateAnnouncementInput({ title: "", body: "B", audience: "all" })).toThrow();
    const ok = validateAnnouncementInput({
      title: " Imtixaan ",
      body: " Berri ",
      audience: "class",
      classId: "c1",
      priority: "high",
    });
    expect(ok).toMatchObject({ title: "Imtixaan", body: "Berri", classId: "c1", priority: "high" });
    // classId is dropped for non-class audiences
    expect(
      validateAnnouncementInput({ title: "T", body: "B", audience: "all", classId: "c1" }).classId,
    ).toBeNull();
  });
});

describe("certificate QR verification", () => {
  it("formats and validates certificate numbers", () => {
    expect(certificateNumber(2026, 42)).toBe("MT-CERT-2026-0042");
    expect(isCertificateNumber("mt-cert-2026-0042")).toBe(true);
    expect(normalizeCertificateNumber(" mt-cert-2026-0042 ")).toBe("MT-CERT-2026-0042");
    expect(isCertificateNumber("MT-CERT-2026")).toBe(false);
    expect(isCertificateNumber("hello")).toBe(false);
  });

  it("builds the public verify URL carried by the QR code", () => {
    expect(certificateVerifyUrl("https://maamultech.com/", "MT-CERT-2026-0042", "abc123")).toBe(
      "https://maamultech.com/verify-certificate?c=MT-CERT-2026-0042&k=abc123",
    );
  });
});

describe("activity log diff", () => {
  it("counts created, updated and deleted records per list", () => {
    const prev = createEmptyState();
    prev.students = [{ id: "s1" } as never, { id: "s2" } as never];
    const next = createEmptyState();
    next.students = [{ id: "s1", fullName: "Changed" } as never, { id: "s3" } as never];
    const diff = diffWorkspace(prev, next);
    expect(diff.created["students"]).toBe(1);
    expect(diff.updated["students"]).toBe(1);
    expect(diff.deleted["students"]).toBe(1);
  });

  it("empty diff for identical states", () => {
    const state = createEmptyState();
    expect(diffWorkspace(state, state)).toEqual({ created: {}, updated: {}, deleted: {} });
  });
});
