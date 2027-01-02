import { describe, expect, it } from "vitest";

import { toSchoolUserRow, validateResetPasswordInput } from "@/lib/backend.server";

describe("validateResetPasswordInput", () => {
  it("rejects a missing user id", () => {
    expect(validateResetPasswordInput("", "newpassword1")).not.toBeNull();
    expect(validateResetPasswordInput("   ", "newpassword1")).not.toBeNull();
  });

  it("rejects a password shorter than 4 characters (Phase 28)", () => {
    expect(validateResetPasswordInput("user-1", "123")).not.toBeNull();
    expect(validateResetPasswordInput("user-1", "")).not.toBeNull();
  });

  it("accepts a user id with a password of 4 or more characters", () => {
    expect(validateResetPasswordInput("user-1", "1234")).toBeNull();
    expect(validateResetPasswordInput("user-1", "12345678")).toBeNull();
    expect(validateResetPasswordInput("user-1", "newpassword1")).toBeNull();
  });
});

describe("toSchoolUserRow", () => {
  it("maps snake_case DB columns to the camelCase row", () => {
    const row = toSchoolUserRow({
      id: "u-1",
      username: "cali",
      full_name: "Cali Cabdi Ciise",
      email: "cali@example.com",
      role: "school_admin",
      status: "active",
      school_id: "s-1",
      school_name: "Al-Nuur School",
      created_at: new Date("2026-11-01T10:00:00.000Z"),
    });
    expect(row).toEqual({
      id: "u-1",
      username: "cali",
      fullName: "Cali Cabdi Ciise",
      email: "cali@example.com",
      role: "school_admin",
      status: "active",
      schoolId: "s-1",
      schoolName: "Al-Nuur School",
      createdAt: "2026-11-01T10:00:00.000Z",
      locked: false,
      lockedAt: null,
    });
  });

  it("hides a synthetic username-only email (Phase 28)", () => {
    const row = toSchoolUserRow({
      id: "u-3",
      username: "cali.ciise",
      full_name: "Cali Ciise",
      email: "cali.ciise@users.maamultech.local",
      role: "teacher",
      status: "active",
      school_id: "s-1",
      school_name: "Al-Nuur School",
      created_at: "2026-11-03T09:30:00.000Z",
    });
    expect(row.username).toBe("cali.ciise");
    expect(row.email).toBe("");
  });

  it("defaults a missing username and school name to empty strings", () => {
    const row = toSchoolUserRow({
      id: "u-2",
      username: null,
      full_name: "Faadumo Xasan",
      email: "faadumo@example.com",
      role: "teacher",
      status: "pending",
      school_id: "s-2",
      school_name: null,
      created_at: "2026-11-02T09:30:00.000Z",
    });
    expect(row.username).toBe("");
    expect(row.schoolName).toBe("");
    expect(row.createdAt).toBe("2026-11-02T09:30:00.000Z");
  });
});
