import { validateState } from "./state-validation";
import type { AppState } from "./types";

/**
 * Phase 14 — in-app Backup & Restore.
 *
 * The server takes automatic backups (see `school_workspace_backups`): an
 * hourly worker (`backupWorkerTick` in backend.server.ts) writes a
 * "periodic" backup of every school whose last backup is over an hour
 * old, and `postgresSaveSchoolData` writes one more before a large
 * deletion; the latest 30 per school are kept. This module holds the
 * pure, unit-testable logic around those backups: the downloaded-file format,
 * its validation, and display helpers. The server functions in
 * backend.server.ts and the Backup card in settings.tsx use it.
 */

/** How many backups are kept per school (older ones are deleted). */
export const BACKUPS_KEPT = 30;

/** Marker written into every downloaded backup file. */
export const BACKUP_FILE_FORMAT = "maamultech-backup";
export const BACKUP_FILE_VERSION = 1;

/** Reasons a backup row can carry. */
export type BackupReason =
  | "periodic"
  | "before-large-deletion"
  | "manual"
  | "before-restore";

/** One row of the `school_workspace_backups` table, as the UI sees it. */
export interface BackupRow {
  id: string;
  version: number;
  reason: string;
  createdAt: string;
  /** Size of the stored workspace JSON, in bytes. */
  sizeBytes: number;
}

/** The JSON file a user downloads (and can later restore from). */
export interface BackupFile {
  format: typeof BACKUP_FILE_FORMAT;
  version: typeof BACKUP_FILE_VERSION;
  schoolId: string;
  backupId: string;
  reason: string;
  createdAt: string;
  workspaceVersion: number;
  appState: AppState;
}

/** i18n key for a backup reason (rendered with t() in the UI). */
export function backupReasonLabel(reason: string): string {
  switch (reason) {
    case "periodic":
      return "Hourly backup";
    case "before-large-deletion":
      return "Before a large deletion";
    case "manual":
      return "Manual backup";
    case "before-restore":
      return "Before a restore";
    default:
      return reason;
  }
}

/** Build the downloadable file for one stored backup row. */
export function buildBackupFile(input: {
  id: string;
  schoolId: string;
  version: number;
  reason: string;
  createdAt: string;
  appState: AppState;
}): BackupFile {
  return {
    format: BACKUP_FILE_FORMAT,
    version: BACKUP_FILE_VERSION,
    schoolId: input.schoolId,
    backupId: input.id,
    reason: input.reason,
    createdAt: input.createdAt,
    workspaceVersion: input.version,
    appState: input.appState,
  };
}

/** File name for a downloaded backup, e.g. maamultech-backup-2026-11-23-1030.json */
export function backupFileName(input: { createdAt: string }): string {
  const d = new Date(input.createdAt);
  const stamp = Number.isNaN(d.getTime())
    ? "unknown-date"
    : [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getDate()).padStart(2, "0"),
        String(d.getHours()).padStart(2, "0"),
        String(d.getMinutes()).padStart(2, "0"),
      ].join("-");
  return `maamultech-backup-${stamp}.json`;
}

/** Human size for a backup, e.g. "512 B", "12.5 KB", "1.2 MB". */
export function formatBackupSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Validate a stored backup's workspace before it is restored. Throws a
 * readable error when the stored data is not a valid workspace; returns the
 * validated state otherwise. Nothing is written by this function.
 */
export function validateBackupAppState(input: unknown): AppState {
  return validateState(input);
}

/**
 * Validate a downloaded backup file before restoring it. Checks the file
 * envelope (format + version), that the file belongs to this school, and
 * that the workspace inside is valid. Throws a readable error on the first
 * problem — the caller must not touch live data when this throws.
 */
export function parseBackupFile(input: unknown, schoolId: string): AppState {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("The backup file is not valid.");
  const file = input as Record<string, unknown>;
  if (file["format"] !== BACKUP_FILE_FORMAT || file["version"] !== BACKUP_FILE_VERSION)
    throw new Error("The backup file is not valid.");
  const fileSchoolId = file["schoolId"];
  if (typeof fileSchoolId === "string" && fileSchoolId && fileSchoolId !== schoolId)
    throw new Error("This backup belongs to a different school.");
  if (!("appState" in file)) throw new Error("The backup file is not valid.");
  return validateState(file["appState"]);
}
