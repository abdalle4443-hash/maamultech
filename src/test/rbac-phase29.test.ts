import { describe, expect, it } from "vitest";

import {
  assertRoleIn,
  assertSchoolAdmin,
  isSchoolAdmin,
  validateRemoveUser,
} from "@/lib/permissions";

describe("Phase 29 server role guards", () => {
  it("list users / reset password: teacher, cashier, parent, student are forbidden", () => {
    for (const role of ["teacher", "cashier", "parent", "student", "user", null]) {
      expect(() => assertSchoolAdmin({ role }, "to view school users")).toThrow(/permission/);
      expect(() =>
        assertSchoolAdmin({ role }, "to reset another user's password"),
      ).toThrow(/permission/);
      expect(isSchoolAdmin({ role })).toBe(false);
    }
  });

  it("list users / reset password: school admin and super admin are allowed", () => {
    expect(() => assertSchoolAdmin({ role: "school_admin" }, "to view school users")).not.toThrow();
    // Super admin viewing a school: sessionUser gives role school_admin.
    expect(() =>
      assertSchoolAdmin(
        { role: "school_admin", platform_role: "super_admin" },
        "to view school users",
      ),
    ).not.toThrow();
    // Super admin not viewing any school still lists/resets platform-wide.
    expect(() =>
      assertSchoolAdmin({ role: null, platform_role: "super_admin" }, "to view school users"),
    ).not.toThrow();
  });

  it("SMS queue scopes: absence/exam teacher+admin, invoice admin+cashier", () => {
    expect(() =>
      assertRoleIn({ role: "teacher" }, ["school_admin", "teacher"], "to send absence messages"),
    ).not.toThrow();
    expect(() =>
      assertRoleIn({ role: "cashier" }, ["school_admin", "teacher"], "to send absence messages"),
    ).toThrow(/permission/);
    expect(() =>
      assertRoleIn({ role: "parent" }, ["school_admin", "teacher"], "to send exam messages"),
    ).toThrow(/permission/);
    expect(() =>
      assertRoleIn({ role: "cashier" }, ["school_admin", "cashier"], "to send invoice reminders"),
    ).not.toThrow();
    expect(() =>
      assertRoleIn({ role: "teacher" }, ["school_admin", "cashier"], "to send invoice reminders"),
    ).toThrow(/permission/);
  });

  it("file upload is staff-only (admin/teacher), never parent/student/cashier", () => {
    for (const role of ["parent", "student", "cashier"]) {
      expect(() => assertRoleIn({ role }, ["school_admin", "teacher"], "to upload files")).toThrow(
        /permission/,
      );
    }
    expect(() =>
      assertRoleIn({ role: "teacher" }, ["school_admin", "teacher"], "to upload files"),
    ).not.toThrow();
  });
});

describe("Phase 29 remove-user guards", () => {
  const base = {
    callerId: "admin-1",
    callerRole: "school_admin",
    callerPlatformRole: "user",
    targetId: "teacher-1",
    targetRole: "teacher",
    targetPlatformRole: "user",
    schoolAdminCount: 1,
  };

  it("school admin can remove a teacher", () => {
    expect(validateRemoveUser(base)).toBeNull();
  });

  it("teacher/cashier/parent/student cannot remove anyone", () => {
    for (const callerRole of ["teacher", "cashier", "parent", "student"]) {
      expect(validateRemoveUser({ ...base, callerRole })).toMatch(/permission/);
    }
  });

  it("nobody can remove themselves", () => {
    expect(validateRemoveUser({ ...base, targetId: "admin-1", targetRole: "school_admin", schoolAdminCount: 2 })).toMatch(
      /yourself/,
    );
    expect(
      validateRemoveUser({
        ...base,
        callerPlatformRole: "super_admin",
        targetId: "admin-1",
      }),
    ).toMatch(/yourself/);
  });

  it("the last school admin cannot be removed, a second admin can", () => {
    expect(
      validateRemoveUser({ ...base, targetId: "admin-2", targetRole: "school_admin", schoolAdminCount: 1 }),
    ).toMatch(/last administrator/);
    expect(
      validateRemoveUser({ ...base, targetId: "admin-2", targetRole: "school_admin", schoolAdminCount: 2 }),
    ).toBeNull();
  });

  it("a school admin cannot remove a super admin; a super admin can remove staff", () => {
    expect(
      validateRemoveUser({ ...base, targetPlatformRole: "super_admin", targetRole: "school_admin", schoolAdminCount: 2 }),
    ).toMatch(/permission/);
    expect(
      validateRemoveUser({ ...base, callerRole: null, callerPlatformRole: "super_admin" }),
    ).toBeNull();
  });
});
