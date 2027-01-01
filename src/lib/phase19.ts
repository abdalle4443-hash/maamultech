/**
 * Phase 19 pure logic: targeted announcements and activity-log diffs. Kept free of database/React imports so it is
 * unit-testable (src/test/phase19.test.ts); backend.server.ts enforces the
 * same rules server-side.
 */
import { deepEqual, LIST_KEYS } from "./sync";
import type { AppState } from "./types";

/* ------------------------------ announcements ----------------------------- */

export type AnnouncementAudience = "all" | "teachers" | "class";
export type AnnouncementPriority = "normal" | "high";

export interface AnnouncementLike {
  audience: AnnouncementAudience;
  classId: string | null;
  priority: AnnouncementPriority;
  pinned: boolean;
  expiresAt: string | null;
  createdAt: string;
}

/** Who is looking: their role plus the classes they belong to (teacher's
 *  assigned classes, or the class(es) of a parent's/student's children). */
export interface AnnouncementViewer {
  role: string;
  classIds: string[];
}

/**
 * Targeting rule (server-enforced): the school admin sees everything;
 * "all" reaches every role; "teachers" reaches teachers (and the admin);
 * "class" reaches only people linked to that class. Expired announcements
 * are hidden from everyone except the admin's management view.
 */
export function announcementVisibleTo(
  announcement: AnnouncementLike,
  viewer: AnnouncementViewer,
  now: Date = new Date(),
): boolean {
  if (viewer.role === "school_admin") return true;
  if (announcement.expiresAt && new Date(announcement.expiresAt).getTime() <= now.getTime())
    return false;
  switch (announcement.audience) {
    case "all":
      return true;
    case "teachers":
      return viewer.role === "teacher";
    case "class":
      return !!announcement.classId && viewer.classIds.includes(announcement.classId);
    default:
      return false;
  }
}

/** Pinned first, then high priority, then newest. */
export function sortAnnouncements<T extends AnnouncementLike>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.priority !== b.priority) return a.priority === "high" ? -1 : 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function validateAnnouncementInput(input: {
  title: string;
  body: string;
  audience: string;
  classId?: string | null;
  priority?: string;
  expiresAt?: string | null;
}): {
  title: string;
  body: string;
  audience: AnnouncementAudience;
  classId: string | null;
  priority: AnnouncementPriority;
  expiresAt: string | null;
} {
  const title = input.title.trim();
  const body = input.body.trim();
  if (!title || title.length > 200) throw new Error("Enter a title (up to 200 characters).");
  if (!body || body.length > 5000)
    throw new Error("Enter the announcement text (up to 5000 characters).");
  if (!["all", "teachers", "class"].includes(input.audience))
    throw new Error("Choose who receives this announcement.");
  const audience = input.audience as AnnouncementAudience;
  const classId = audience === "class" ? (input.classId ?? "").trim() : null;
  if (audience === "class" && !classId) throw new Error("Choose the class for this announcement.");
  const priority: AnnouncementPriority = input.priority === "high" ? "high" : "normal";
  let expiresAt: string | null = null;
  if (input.expiresAt) {
    const parsed = new Date(input.expiresAt);
    if (Number.isNaN(parsed.getTime())) throw new Error("The expiry date is not valid.");
    expiresAt = parsed.toISOString();
  }
  return { title, body, audience, classId, priority, expiresAt };
}

/* ------------------------------- activity log ------------------------------ */

export interface EntityDiff {
  created: Record<string, number>;
  updated: Record<string, number>;
  deleted: Record<string, number>;
}

/**
 * Summarises a workspace save as created/updated/deleted counts per list
 * (students, payments, …) for the activity log — "who changed what" without
 * storing whole records in the log.
 */
export function diffWorkspace(prev: AppState | null, next: AppState): EntityDiff {
  const diff: EntityDiff = { created: {}, updated: {}, deleted: {} };
  const p = (prev ?? {}) as unknown as Record<string, unknown>;
  const n = next as unknown as Record<string, unknown>;
  for (const key of LIST_KEYS) {
    const before = new Map<string, unknown>();
    for (const item of Array.isArray(p[key]) ? (p[key] as { id?: unknown }[]) : [])
      if (item && typeof item.id === "string") before.set(item.id, item);
    const after = new Map<string, unknown>();
    for (const item of Array.isArray(n[key]) ? (n[key] as { id?: unknown }[]) : [])
      if (item && typeof item.id === "string") after.set(item.id, item);
    let created = 0;
    let updated = 0;
    let deleted = 0;
    for (const [id, item] of after) {
      if (!before.has(id)) created++;
      else if (!deepEqual(before.get(id), item)) updated++;
    }
    for (const id of before.keys()) if (!after.has(id)) deleted++;
    if (created) diff.created[key] = created;
    if (updated) diff.updated[key] = updated;
    if (deleted) diff.deleted[key] = deleted;
  }
  return diff;
}
