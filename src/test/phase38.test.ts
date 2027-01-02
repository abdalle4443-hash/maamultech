import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  absentStreakWeeks,
  applyAutoDeactivation,
  autoDeactivatedStudents,
  reactivateStudent,
  shouldAutoDeactivate,
} from "@/lib/auto-deactivate";
import {
  chooseSignInMembership,
  toSchoolUserRow,
  type SignInMembership,
} from "@/lib/backend.server";
import { planBusFeeBatch } from "@/lib/buses";
import { planCombinedFeeBatch } from "@/lib/combined-fee";
import { planEmployeeFeeBatch } from "@/lib/employee-fee";
import { ERR_USER_LOCKED, isAuthError } from "@/lib/errors";
import { translate } from "@/lib/i18n";
import { validateLockUser } from "@/lib/permissions";
import { createEmptyState } from "@/lib/seed";
import type { AppState, AttendanceRecord, AttendanceStatus, Student } from "@/lib/types";

/* ------------------------------ user lock ------------------------------ */

describe("Phase 38 lock guards", () => {
  const base = {
    callerId: "admin-1",
    callerRole: "school_admin",
    callerPlatformRole: "user",
    targetId: "teacher-1",
    targetRole: "teacher",
    targetPlatformRole: "user",
    locked: true,
    usableSchoolAdminCount: 1,
  };

  it("school admin can lock a teacher/cashier; unlock restores", () => {
    expect(validateLockUser(base)).toBeNull();
    expect(validateLockUser({ ...base, targetRole: "cashier" })).toBeNull();
    expect(validateLockUser({ ...base, locked: false })).toBeNull();
  });

  it("teacher/cashier/parent/student cannot lock or unlock anyone", () => {
    for (const callerRole of ["teacher", "cashier", "parent", "student", null]) {
      expect(validateLockUser({ ...base, callerRole })).toMatch(/permission to lock/);
      expect(validateLockUser({ ...base, callerRole, locked: false })).toMatch(
        /permission to unlock/,
      );
    }
  });

  it("nobody can lock themselves, not even the super admin", () => {
    expect(
      validateLockUser({
        ...base,
        targetId: "admin-1",
        targetRole: "school_admin",
        usableSchoolAdminCount: 2,
      }),
    ).toMatch(/yourself/);
    expect(
      validateLockUser({ ...base, callerPlatformRole: "super_admin", targetId: "admin-1" }),
    ).toMatch(/yourself/);
  });

  it("the platform super admin can never be locked, whoever asks", () => {
    expect(validateLockUser({ ...base, targetPlatformRole: "super_admin" })).toMatch(/permission/);
    expect(
      validateLockUser({
        ...base,
        callerRole: null,
        callerPlatformRole: "super_admin",
        targetPlatformRole: "super_admin",
      }),
    ).toMatch(/permission/);
  });

  it("the last usable school admin cannot be locked; a second admin can", () => {
    expect(
      validateLockUser({
        ...base,
        targetId: "admin-2",
        targetRole: "school_admin",
        usableSchoolAdminCount: 1,
      }),
    ).toMatch(/last administrator/);
    expect(
      validateLockUser({
        ...base,
        targetId: "admin-2",
        targetRole: "school_admin",
        usableSchoolAdminCount: 2,
      }),
    ).toBeNull();
    // Unlocking the last admin is exactly how access comes back.
    expect(
      validateLockUser({
        ...base,
        targetId: "admin-2",
        targetRole: "school_admin",
        usableSchoolAdminCount: 0,
        locked: false,
      }),
    ).toBeNull();
  });

  it("super admin may lock staff in a school", () => {
    expect(
      validateLockUser({ ...base, callerRole: null, callerPlatformRole: "super_admin" }),
    ).toBeNull();
  });
});

function membership(extra: Partial<SignInMembership> = {}): SignInMembership {
  return {
    school_id: "s1",
    role: "teacher",
    school_name: "Al-Qalam",
    school_status: "active",
    school_type: "school",
    membership_status: "active",
    school_locked: false,
    locked_at: null,
    ...extra,
  };
}

describe("Phase 38 lock blocks sign-in, unlock restores, other school unaffected", () => {
  it("locked in the only school: sign-in refused as user_locked", () => {
    expect(chooseSignInMembership([membership({ locked_at: "2027-01-02T00:00:00Z" })])).toEqual({
      kind: "user_locked",
    });
  });

  it("unlock (locked_at cleared) signs in to the same school again", () => {
    const choice = chooseSignInMembership([membership({ locked_at: null })]);
    expect(choice.kind).toBe("usable");
    if (choice.kind === "usable") expect(choice.member.school_id).toBe("s1");
  });

  it("locked in the primary school, the other school still signs in", () => {
    const choice = chooseSignInMembership([
      membership({ school_id: "locked-school", locked_at: "2027-01-02T00:00:00Z" }),
      membership({ school_id: "other-school", role: "cashier" }),
    ]);
    expect(choice.kind).toBe("usable");
    if (choice.kind === "usable") {
      expect(choice.member.school_id).toBe("other-school");
      expect(choice.member.role).toBe("cashier");
    }
  });

  it("school lock and pending approval keep their own refusals", () => {
    expect(chooseSignInMembership([membership({ school_locked: true })])).toEqual({
      kind: "school_locked",
    });
    expect(chooseSignInMembership([membership({ membership_status: "pending" })])).toEqual({
      kind: "pending",
    });
    expect(chooseSignInMembership([])).toEqual({ kind: "pending" });
  });

  it("locked error is an auth error (browser forgets the local session)", () => {
    expect(isAuthError(new Error(ERR_USER_LOCKED))).toBe(true);
  });

  it("every API request re-checks the lock; sessions are not deleted", () => {
    const server = readFileSync(join(process.cwd(), "src/lib/backend.server.ts"), "utf8");
    // sessionUser (behind currentUser and every school-scoped function)
    // never resolves a locked membership to a school.
    expect(server).toContain("and m.locked_at is null");
    expect(server).toContain("throw new Error(ERR_USER_LOCKED)");
    // The lock endpoint itself: guards + locked_at only, no session wipe
    // (that would sign the person out of their other schools too).
    const lockFn = server.slice(
      server.indexOf("postgresSetSchoolUserLock"),
      server.indexOf("postgresAdminUpdateSubscription"),
    );
    expect(lockFn).toContain("validateLockUser");
    expect(lockFn).toContain("set locked_at");
    expect(lockFn).not.toContain("delete from app_sessions");
    expect(lockFn).not.toContain("delete from school_memberships");
    // Lazy column + canonical migration agree.
    expect(server).toContain(
      "alter table public.school_memberships add column if not exists locked_at timestamptz",
    );
    const migration = readFileSync(join(process.cwd(), "database/phase38.sql"), "utf8");
    expect(migration).toContain(
      "alter table public.school_memberships add column if not exists locked_at timestamptz",
    );
  });

  it("users list row carries the locked badge state", () => {
    const row = toSchoolUserRow({
      id: "u-1",
      username: "cali",
      full_name: "Cali",
      email: "cali@example.com",
      role: "teacher",
      status: "active",
      school_id: "s-1",
      school_name: "Al-Qalam",
      created_at: "2026-11-01T00:00:00.000Z",
      locked_at: new Date("2027-01-02T08:00:00.000Z"),
    });
    expect(row.locked).toBe(true);
    expect(row.lockedAt).toBe("2027-01-02T08:00:00.000Z");
  });

  it("Arabic (madrasa) lock words are exactly قفل / إلغاء القفل / مقفل", () => {
    expect(translate("ar", "Lock")).toBe("قفل");
    expect(translate("ar", "Unlock")).toBe("إلغاء القفل");
    expect(translate("ar", "Locked")).toBe("مقفل");
    expect(translate("so", "Lock")).not.toBe("Lock");
    expect(translate("so", "Unlock")).not.toBe("Unlock");
    expect(translate("so", "Locked")).not.toBe("Locked");
  });
});

/* --------------------- auto-deactivate absent students --------------------- */

// Saturdays: 2026-12-05, 12, 19, 26, 2027-01-02, 09.
const WEEKS = ["2026-12-05", "2026-12-12", "2026-12-19", "2026-12-26", "2027-01-02"];

function student(extra: Partial<Student> = {}): Student {
  return {
    id: "st1",
    admissionNo: "A1",
    fullName: "Axmed Cali",
    gender: "Male",
    classId: "c1",
    scholarship: "None",
    sponsorId: null,
    guardianName: "Cali",
    phone: "",
    address: "",
    createdAt: "2026-09-01",
    ...extra,
  };
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Attendance records marking st1 with `status` on the given week offsets. */
function markWeeks(
  weekStarts: string[],
  offsets: number[],
  status: AttendanceStatus = "Absent",
  studentId = "st1",
): AttendanceRecord[] {
  return weekStarts.flatMap((start) =>
    offsets.map((o) => ({
      id: `att-${start}-${o}-${studentId}`,
      classId: "c1",
      date: addDays(start, o),
      entries: { [studentId]: status },
      savedAt: `${addDays(start, o)}T08:00:00.000Z`,
    })),
  );
}

const SCHOOL_DAYS = [0, 1, 2, 3, 4]; // Sat–Wed
const MADRASA_DAYS = [0, 1, 2, 3, 4, 5]; // Sat–Thu

describe("Phase 38 auto-deactivate: 3 consecutive fully-absent weeks", () => {
  it("school Sat–Wed absent 3 full weeks deactivates on the last day", () => {
    const att = markWeeks(WEEKS.slice(0, 3), SCHOOL_DAYS);
    // Week 3 ends Wednesday 2026-12-23.
    expect(shouldAutoDeactivate(student(), att, "school", "2026-12-23")).toBe(true);
    expect(absentStreakWeeks(student(), att, "school", "2026-12-23")).toBe(3);
    // The day before, week 3 is not complete yet.
    expect(shouldAutoDeactivate(student(), att, "school", "2026-12-22")).toBe(false);
  });

  it("madrasa needs Saturday–Thursday: Sat–Wed only never deactivates", () => {
    const satWed = markWeeks(WEEKS.slice(0, 3), SCHOOL_DAYS);
    expect(shouldAutoDeactivate(student(), satWed, "madrasa", "2026-12-31")).toBe(false);
    const satThu = markWeeks(WEEKS.slice(0, 3), MADRASA_DAYS);
    // Week 3 ends Thursday 2026-12-24.
    expect(shouldAutoDeactivate(student(), satThu, "madrasa", "2026-12-24")).toBe(true);
    expect(shouldAutoDeactivate(student(), satThu, "madrasa", "2026-12-23")).toBe(false);
  });

  it("two weeks, a gap week, or no marks at all never deactivate", () => {
    expect(
      shouldAutoDeactivate(
        student(),
        markWeeks(WEEKS.slice(0, 2), SCHOOL_DAYS),
        "school",
        "2026-12-31",
      ),
    ).toBe(false);
    // Weeks 1, 2 and 4 absent, week 3 not recorded: not consecutive.
    const gap = markWeeks([WEEKS[0]!, WEEKS[1]!, WEEKS[3]!], SCHOOL_DAYS);
    expect(absentStreakWeeks(student(), gap, "school", "2027-01-15")).toBe(1);
    expect(shouldAutoDeactivate(student(), gap, "school", "2027-01-15")).toBe(false);
    expect(shouldAutoDeactivate(student(), [], "school", "2027-01-15")).toBe(false);
  });

  it("one unrecorded day in a week means that week does not count", () => {
    const att = [
      ...markWeeks(WEEKS.slice(0, 2), SCHOOL_DAYS),
      // Week 3: Monday simply not recorded.
      ...markWeeks([WEEKS[2]!], [0, 1, 3, 4]),
    ];
    expect(absentStreakWeeks(student(), att, "school", "2026-12-31")).toBe(2);
    expect(shouldAutoDeactivate(student(), att, "school", "2026-12-31")).toBe(false);
  });

  it("Present, Late or Excused in between breaks the streak", () => {
    for (const status of ["Present", "Late", "Excused"] as AttendanceStatus[]) {
      const att = [
        ...markWeeks(WEEKS.slice(0, 3), SCHOOL_DAYS),
        ...markWeeks([WEEKS[1]!], [2], status),
      ];
      expect(shouldAutoDeactivate(student(), att, "school", "2026-12-31"), status).toBe(false);
    }
  });

  it("a student who came back is never deactivated for the old absence", () => {
    const att = [
      ...markWeeks(WEEKS.slice(0, 3), SCHOOL_DAYS),
      ...markWeeks([WEEKS[3]!], [0], "Present"),
    ];
    expect(shouldAutoDeactivate(student(), att, "school", "2027-01-15")).toBe(false);
  });

  it("future-dated marks do not deactivate early", () => {
    const att = markWeeks(WEEKS.slice(0, 3), SCHOOL_DAYS);
    expect(shouldAutoDeactivate(student(), att, "school", "2026-12-20")).toBe(false);
  });

  it("school Thursday/Friday marks are not attendance days", () => {
    const att = [
      ...markWeeks(WEEKS.slice(0, 3), SCHOOL_DAYS),
      ...markWeeks(WEEKS.slice(0, 3), [5], "Present"), // Thursdays
      ...markWeeks(WEEKS.slice(0, 3), [6], "Present"), // Fridays
    ];
    expect(shouldAutoDeactivate(student(), att, "school", "2026-12-31")).toBe(true);
  });

  it("apply deactivates, keeps history, and is a no-op when nobody qualifies", () => {
    const s: AppState = createEmptyState();
    s.students = [student(), student({ id: "st2", admissionNo: "A2", fullName: "Faadumo" })];
    s.attendance = markWeeks(WEEKS.slice(0, 3), SCHOOL_DAYS);
    const before = JSON.stringify(s.attendance);
    const result = applyAutoDeactivation(s, "school", "2026-12-23");
    expect(result.deactivated.map((st) => st.id)).toEqual(["st1"]);
    const st1 = result.state.students.find((st) => st.id === "st1")!;
    expect(st1.isActive).toBe(false);
    expect(st1.autoDeactivatedAt).toBe("2026-12-23");
    expect(result.state.students.find((st) => st.id === "st2")!.isActive).not.toBe(false);
    expect(JSON.stringify(result.state.attendance)).toBe(before);
    expect(autoDeactivatedStudents(result.state).map((st) => st.id)).toEqual(["st1"]);
    // Already deactivated: not deactivated again, date unchanged.
    const again = applyAutoDeactivation(result.state, "school", "2027-01-15");
    expect(again.deactivated).toEqual([]);
    expect(again.state).toBe(result.state);
    // Nobody qualifies: same object back.
    const none = applyAutoDeactivation(createEmptyState(), "school", "2027-01-15");
    expect(none.deactivated).toEqual([]);
  });

  it("manual reactivation clears it; only fresh absence re-deactivates", () => {
    const att = markWeeks(WEEKS.slice(0, 3), SCHOOL_DAYS);
    const back = reactivateStudent(
      student({ isActive: false, autoDeactivatedAt: "2026-12-23" }),
      "2026-12-27",
    );
    expect(back.isActive).toBe(true);
    expect(back.autoDeactivatedAt).toBeUndefined();
    expect(back.reactivatedAt).toBe("2026-12-27");
    // The same old 3 weeks cannot immediately re-deactivate them.
    expect(shouldAutoDeactivate(back, att, "school", "2027-01-15")).toBe(false);
    // Three fresh fully-absent weeks after reactivation can.
    const fresh = [...att, ...markWeeks(["2027-01-02", "2027-01-09", "2027-01-16"], SCHOOL_DAYS)];
    expect(shouldAutoDeactivate(back, fresh, "school", "2027-01-20")).toBe(true);
  });

  it("deactivated students are excluded from new batch invoices", () => {
    const s: AppState = createEmptyState();
    s.students = [
      student({ busId: "bus1", employeeSponsored: true }),
      student({
        id: "st2",
        admissionNo: "A2",
        fullName: "Faadumo",
        busId: "bus1",
        employeeSponsored: true,
        isActive: false,
        autoDeactivatedAt: "2026-12-23",
      }),
    ];
    s.invoices = [];
    const bus = {
      id: "bus1",
      name: "Bus 1",
      number: "A-1",
      driverName: "",
      driverPhone: "",
      capacity: 30,
      route: "",
      stops: "",
      monthlyFee: 3,
      createdAt: "2026-09-01",
    };
    const service = {
      id: "sv1",
      categoryId: "cat1",
      name: "Lacag Bille",
      unit: "month",
      defaultPrice: 12,
    };
    const busService = { ...service, id: "sv2", name: "Lacag Buss", defaultPrice: 3 };
    expect(planBusFeeBatch(s, bus, "2027-01-05").targets.map((st) => st.id)).toEqual(["st1"]);
    expect(
      planCombinedFeeBatch(s, bus, service, busService, "2027-01-05").targets.map((st) => st.id),
    ).toEqual(["st1"]);
    expect(planEmployeeFeeBatch(s, service, "2027-01-05").targets.map((st) => st.id)).toEqual([
      "st1",
    ]);
    // Class batch (page-level eligible list) filters the same way.
    const page = readFileSync(join(process.cwd(), "src/routes/_school/batch-invoices.tsx"), "utf8");
    expect(page).toContain("st.isActive !== false");
  });

  it("attendance lists, dashboard notice and list reactivation are wired", () => {
    const attendance = readFileSync(
      join(process.cwd(), "src/routes/_school/attendance.tsx"),
      "utf8",
    );
    // School daily, exam and madrasa weekly lists all exclude inactive.
    expect(attendance.match(/isActive !== false/g)?.length).toBeGreaterThanOrEqual(3);
    expect(attendance).toContain('applyAutoDeactivation(next, "school"');
    expect(attendance).toContain('applyAutoDeactivation(next, "madrasa"');
    const dashboard = readFileSync(join(process.cwd(), "src/routes/_school/dashboard.tsx"), "utf8");
    expect(dashboard).toContain("autoDeactivatedStudents");
    const registration = readFileSync(
      join(process.cwd(), "src/routes/_school/registration.tsx"),
      "utf8",
    );
    expect(registration).toContain('"Deactivated"');
    expect(registration).toContain("onReactivate");
    expect(translate("ar", "Deactivated")).toBe("غير نشط");
    expect(translate("so", "Deactivated")).not.toBe("Deactivated");
    // Server is the authority on every save (teacher register included).
    const server = readFileSync(join(process.cwd(), "src/lib/backend.server.ts"), "utf8");
    expect(server).toContain("applyAutoDeactivation(next, user.school_type, todayMogadishu())");
  });
});
