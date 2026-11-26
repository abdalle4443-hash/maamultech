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
  cashier: ["invoices", "payments", "bankAccounts", "bankTxns", "messages", "counters"],
  teacher: ["attendance", "exams", "messages", "counters", "assignments", "assignmentSubmissions", "staffAttendance"],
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
