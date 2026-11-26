import { describe, expect, it } from "vitest";

import { isTeacherEmployee } from "@/lib/school";

describe("isTeacherEmployee", () => {
  it("matches teacher roles in English and Somali", () => {
    expect(isTeacherEmployee({ role: "Teacher" })).toBe(true);
    expect(isTeacherEmployee({ role: "Head teacher" })).toBe(true);
    expect(isTeacherEmployee({ role: "Macallin" })).toBe(true);
    expect(isTeacherEmployee({ role: "macallin" })).toBe(true);
  });

  it("does not match other staff roles", () => {
    expect(isTeacherEmployee({ role: "Cashier" })).toBe(false);
    expect(isTeacherEmployee({ role: "Cleaner" })).toBe(false);
    expect(isTeacherEmployee({ role: "" })).toBe(false);
  });
});
