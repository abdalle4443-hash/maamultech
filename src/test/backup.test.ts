import { describe, expect, it } from "vitest";

import {
  BACKUPS_KEPT,
  backupFileName,
  backupReasonLabel,
  buildBackupFile,
  formatBackupSize,
  parseBackupFile,
  validateBackupAppState,
} from "@/lib/backup";
import { createEmptyState, createSampleState } from "@/lib/seed";

const SCHOOL_A = "11111111-1111-1111-1111-111111111111";
const SCHOOL_B = "22222222-2222-2222-2222-222222222222";

function sampleFile(schoolId: string = SCHOOL_A) {
  return buildBackupFile({
    id: "42",
    schoolId,
    version: 7,
    reason: "manual",
    createdAt: "2026-11-23T10:30:00.000Z",
    appState: createSampleState(),
  });
}

describe("backup constants", () => {
  it("keeps 30 backups per school", () => {
    expect(BACKUPS_KEPT).toBe(30);
  });
});

describe("backupReasonLabel", () => {
  it("labels every known reason", () => {
    expect(backupReasonLabel("periodic")).toBe("Hourly backup");
    expect(backupReasonLabel("before-large-deletion")).toBe("Before a large deletion");
    expect(backupReasonLabel("manual")).toBe("Manual backup");
    expect(backupReasonLabel("before-restore")).toBe("Before a restore");
  });

  it("passes an unknown reason through unchanged", () => {
    expect(backupReasonLabel("mystery")).toBe("mystery");
  });
});

describe("formatBackupSize", () => {
  it("formats bytes, kilobytes and megabytes", () => {
    expect(formatBackupSize(0)).toBe("0 B");
    expect(formatBackupSize(512)).toBe("512 B");
    expect(formatBackupSize(1536)).toBe("1.5 KB");
    expect(formatBackupSize(2.5 * 1024 * 1024)).toBe("2.5 MB");
  });

  it("never shows a negative size", () => {
    expect(formatBackupSize(-5)).toBe("0 B");
  });
});

describe("backupFileName", () => {
  it("names the file with the backup date and time", () => {
    expect(backupFileName({ createdAt: "2026-11-23T10:30:00.000Z" })).toMatch(
      /^maamultech-backup-2026-11-23-\d{2}-\d{2}\.json$/,
    );
  });

  it("falls back gracefully for an unreadable date", () => {
    expect(backupFileName({ createdAt: "not-a-date" })).toBe(
      "maamultech-backup-unknown-date.json",
    );
  });
});

describe("buildBackupFile / parseBackupFile round-trip", () => {
  it("a file built from a workspace parses back to the same workspace", () => {
    const state = createSampleState();
    const file = buildBackupFile({
      id: "9",
      schoolId: SCHOOL_A,
      version: 3,
      reason: "periodic",
      createdAt: "2026-11-23T09:00:00.000Z",
      appState: state,
    });
    expect(parseBackupFile(file, SCHOOL_A)).toEqual(state);
  });

  it("accepts a file with no schoolId (older format)", () => {
    const state = createSampleState();
    const file = buildBackupFile({
      id: "42",
      schoolId: SCHOOL_A,
      version: 7,
      reason: "manual",
      createdAt: "2026-11-23T10:30:00.000Z",
      appState: state,
    });
    delete (file as unknown as Record<string, unknown>)["schoolId"];
    expect(parseBackupFile(file, SCHOOL_A)).toEqual(state);
  });
});

describe("parseBackupFile validation — a bad file changes nothing", () => {
  it("rejects a non-object file", () => {
    expect(() => parseBackupFile(null, SCHOOL_A)).toThrow(/not valid/);
    expect(() => parseBackupFile("hello", SCHOOL_A)).toThrow(/not valid/);
    expect(() => parseBackupFile([], SCHOOL_A)).toThrow(/not valid/);
  });

  it("rejects a wrong format or version", () => {
    const wrongFormat = { ...sampleFile(), format: "something-else" };
    expect(() => parseBackupFile(wrongFormat, SCHOOL_A)).toThrow(/not valid/);
    const wrongVersion = { ...sampleFile(), version: 2 };
    expect(() => parseBackupFile(wrongVersion, SCHOOL_A)).toThrow(/not valid/);
  });

  it("rejects a file with no workspace inside", () => {
    const file = sampleFile();
    delete (file as unknown as Record<string, unknown>)["appState"];
    expect(() => parseBackupFile(file, SCHOOL_A)).toThrow(/not valid/);
  });

  it("rejects a workspace whose students list is not a list", () => {
    const file = sampleFile();
    (file.appState as unknown as Record<string, unknown>)["students"] = "oops";
    expect(() => parseBackupFile(file, SCHOOL_A)).toThrow(/must be a list/);
  });

  it("rejects a workspace with a record that has no id", () => {
    const file = sampleFile();
    (file.appState as unknown as Record<string, unknown>)["students"] = [{ fullName: "No id" }];
    expect(() => parseBackupFile(file, SCHOOL_A)).toThrow(/needs an id/);
  });

  it("rejects a workspace with the wrong version", () => {
    const file = sampleFile();
    (file.appState as unknown as Record<string, unknown>)["version"] = 2;
    expect(() => parseBackupFile(file, SCHOOL_A)).toThrow(/version/);
  });
});

describe("parseBackupFile per-school isolation", () => {
  it("rejects a file that belongs to a different school", () => {
    expect(() => parseBackupFile(sampleFile(SCHOOL_B), SCHOOL_A)).toThrow(
      /different school/,
    );
  });

  it("accepts a file that belongs to this school", () => {
    expect(() => parseBackupFile(sampleFile(SCHOOL_A), SCHOOL_A)).not.toThrow();
  });
});

describe("validateBackupAppState", () => {
  it("accepts a valid workspace", () => {
    expect(validateBackupAppState(createEmptyState())).toEqual(createEmptyState());
  });

  it("rejects a corrupt stored workspace", () => {
    expect(() => validateBackupAppState({ nope: true })).toThrow(/Invalid/);
    expect(() => validateBackupAppState(null)).toThrow(/Invalid/);
  });
});
