/**
 * Server-enforced permissions. Hiding a menu item in React is not security, so
 * the server checks which parts of the school workspace a role may change.
 */
import { deepEqual, LIST_KEYS, VALUE_KEYS } from "./sync";
import type { AppState } from "./types";

export type SchoolRole = "school_admin" | "teacher" | "cashier" | "parent" | "student";

const ALL_KEYS = [...LIST_KEYS, ...VALUE_KEYS, "counters"];

/** Parts of the workspace each role may change. */
export const WRITABLE_KEYS: Record<SchoolRole, readonly string[]> = {
  school_admin: ALL_KEYS,
  cashier: [
    "invoices",
    "payments",
    "bankAccounts",
    "bankTxns",
    "messages",
    "counters",
    "extraPayments",
  ],
  teacher: [
    "attendance",
    "exams",
    "messages",
    "counters",
    "assignments",
    "assignmentSubmissions",
    "staffAttendance",
    "quranLessonMarks",
    "subcis",
    "subcisMarks",
    "xifdiRecords",
  ],
  parent: [],
  student: [],
};

/** Roles that may open the school workspace at all. */
export function canReadWorkspace(role: string): boolean {
  return (
    role === "school_admin" ||
    role === "teacher" ||
    role === "cashier" ||
    role === "parent" ||
    role === "student"
  );
}

export function isSchoolRole(role: string): role is SchoolRole {
  return role in WRITABLE_KEYS;
}

/** Top-level parts of the workspace that differ between two states. */
export function changedKeys(prev: AppState | null, next: AppState): string[] {
  const p = (prev ?? {}) as unknown as Record<string, unknown>;
  const n = next as unknown as Record<string, unknown>;
  return ALL_KEYS.filter((k) => !deepEqual(p[k], n[k]));
}

/** Throws when `role` is not allowed to make the change from `prev` to `next`. */
export function assertWritable(role: string, prev: AppState | null, next: AppState): string[] {
  const changed = changedKeys(prev, next);
  const allowed = isSchoolRole(role) ? WRITABLE_KEYS[role] : [];
  const denied = changed.filter((k) => !allowed.includes(k));
  if (denied.length > 0) {
    throw new Error(`You do not have permission to change: ${denied.join(", ")}.`);
  }
  return changed;
}

/* ---------------- Phase 29: server-side role guards ---------------- */

export interface CallerRole {
  role?: string | null;
  platform_role?: string | null;
  platformRole?: string | null;
}

/** True for a school admin, and for the platform super admin (who acts as
 *  school_admin while viewing a school — see sessionUser). */
export function isSchoolAdmin(caller: CallerRole): boolean {
  return (
    caller.role === "school_admin" ||
    caller.platform_role === "super_admin" ||
    caller.platformRole === "super_admin"
  );
}

/** Throws unless the caller is a school admin / super admin. Server is the
 *  authority: hiding a button in React is not security. */
export function assertSchoolAdmin(caller: CallerRole, action: string): void {
  if (!isSchoolAdmin(caller)) {
    throw new Error(`You do not have permission ${action}.`);
  }
}

/** Throws unless the caller's school role is one of `roles` (super admin
 *  viewing a school has role school_admin, so list it where intended). */
export function assertRoleIn(caller: CallerRole, roles: readonly string[], action: string): void {
  if (!caller.role || !roles.includes(caller.role)) {
    throw new Error(`You do not have permission ${action}.`);
  }
}

export interface RemoveUserGuardInput {
  callerId: string;
  callerRole: string | null;
  callerPlatformRole: string | null;
  targetId: string;
  targetRole: string | null;
  targetPlatformRole: string | null;
  /** Active school_admin memberships in the school, including the target. */
  schoolAdminCount: number;
}

/**
 * Phase 29: DB-free guards for removing a user from a school. Returns an
 * error message, or null when the removal is allowed. The server re-checks
 * membership and counts inside the transaction; this is the shared rule.
 */
export function validateRemoveUser(input: RemoveUserGuardInput): string | null {
  const callerIsSuper = input.callerPlatformRole === "super_admin";
  if (!callerIsSuper && input.callerRole !== "school_admin") {
    return "You do not have permission to remove users.";
  }
  if (input.callerId === input.targetId) {
    return "You cannot remove yourself from the school.";
  }
  if (input.targetPlatformRole === "super_admin" && !callerIsSuper) {
    return "You do not have permission to remove this user.";
  }
  if (input.targetRole === "school_admin" && input.schoolAdminCount <= 1) {
    return "This is the school's last administrator and cannot be removed.";
  }
  return null;
}

export interface LockUserGuardInput {
  callerId: string;
  callerRole: string | null;
  callerPlatformRole: string | null;
  targetId: string;
  targetRole: string | null;
  targetPlatformRole: string | null;
  /** True when locking, false when unlocking. */
  locked: boolean;
  /** Active, unlocked school_admin memberships, including the target. */
  usableSchoolAdminCount: number;
}

/**
 * Phase 38: DB-free guards for locking/unlocking a user in one school
 * (membership-level: other schools are untouched). Returns an error
 * message, or null when allowed. Only a school_admin (or the platform
 * super admin) may lock or unlock — never a teacher/cashier. Locking
 * additionally refuses: yourself, the platform super admin (whoever asks),
 * and the school's last usable administrator (locking them would leave
 * nobody able to sign in and unlock anyone). Unlocking only restores
 * access, so those three refusals do not apply to it.
 */
export function validateLockUser(input: LockUserGuardInput): string | null {
  const callerIsSuper = input.callerPlatformRole === "super_admin";
  if (!callerIsSuper && input.callerRole !== "school_admin") {
    return input.locked
      ? "You do not have permission to lock users."
      : "You do not have permission to unlock users.";
  }
  if (!input.locked) return null;
  if (input.callerId === input.targetId) {
    return "You cannot lock yourself.";
  }
  if (input.targetPlatformRole === "super_admin") {
    return "You do not have permission to lock this user.";
  }
  if (input.targetRole === "school_admin" && input.usableSchoolAdminCount <= 1) {
    return "This is the school's last administrator and cannot be locked.";
  }
  return null;
}

/** Phase 30: mobile-money notifications, payees and reports are finance —
 *  school_admin + cashier only. Teachers never see them. */
export function canUseFinance(role: string | null | undefined): boolean {
  return role === "school_admin" || role === "cashier";
}
