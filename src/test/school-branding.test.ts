import { describe, expect, it } from "vitest";

import {
  preserveSchoolBranding,
  withOfficialSchoolName,
  withPreservedBranding,
} from "@/lib/school-branding";
import { createEmptyState } from "@/lib/seed";
import { mergeStates } from "@/lib/sync";
import type { AppState } from "@/lib/types";

const branded = (): AppState => ({
  ...createEmptyState(),
  school: {
    name: "Alnuur School",
    address: "Burco",
    phone: "063",
    email: "",
    logoFileId: "logo-1",
  },
});

describe("school name/logo persistence", () => {
  it("blank name and missing logo never wipe saved branding", () => {
    const next = { ...createEmptyState(), school: { name: "", address: "", phone: "", email: "" } };
    const out = withPreservedBranding(branded(), next);
    expect(out.school.name).toBe("Alnuur School");
    expect(out.school.logoFileId).toBe("logo-1");
  });

  it("explicit logo removal is honoured", () => {
    const out = preserveSchoolBranding(branded().school, {
      ...branded().school,
      logoFileId: null,
      logoRemoved: true,
    });
    expect(out.logoFileId).toBeNull();
    expect(out.logoRemoved).toBe(true);
  });

  it("a new logo and a rename still save", () => {
    const out = preserveSchoolBranding(branded().school, {
      ...branded().school,
      name: "Alnuur Primary",
      logoFileId: "logo-2",
    });
    expect(out.name).toBe("Alnuur Primary");
    expect(out.logoFileId).toBe("logo-2");
    expect(out.logoRemoved).toBe(false);
  });

  it("blank workspace name inherits the official schools-row name", () => {
    const out = withOfficialSchoolName(createEmptyState(), "Alnuur School");
    expect(out.school.name).toBe("Alnuur School");
    // Existing workspace name wins over the official one.
    expect(withOfficialSchoolName(branded(), "Other").school.name).toBe("Alnuur School");
  });

  it("two-device merge keeps branding when local copy is stale/empty", () => {
    const base = branded();
    const local: AppState = {
      ...createEmptyState(),
      school: { name: "", address: "", phone: "", email: "", logoFileId: null },
    };
    const { state } = mergeStates(base, local, branded());
    expect(state.school.name).toBe("Alnuur School");
    expect(state.school.logoFileId).toBe("logo-1");
  });

  it("merge honours an explicit logo removal from the local device", () => {
    const base = branded();
    const local: AppState = {
      ...branded(),
      school: { ...branded().school, logoFileId: null, logoRemoved: true },
    };
    const { state } = mergeStates(base, local, branded());
    expect(state.school.logoFileId).toBeNull();
    expect(state.school.name).toBe("Alnuur School");
  });
});
