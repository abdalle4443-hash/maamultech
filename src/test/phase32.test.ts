import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Phase 32 clear-all-data removed completely", () => {
  it("Settings card, store wipe function and UI strings are gone", () => {
    const settings = readFileSync("src/routes/_school/settings.tsx", "utf8");
    expect(settings).not.toContain("ClearData");
    expect(settings).not.toContain("clearAllData");
    expect(settings).not.toContain("Clear all data");
    // Backup/export stays.
    expect(settings).toContain("BackupSettings");

    const store = readFileSync("src/lib/store.ts", "utf8");
    expect(store).not.toContain("clearAllData");

    const i18n = readFileSync("src/lib/i18n.tsx", "utf8");
    expect(i18n).not.toContain("Clear all data");
    expect(i18n).not.toContain("All data cleared");
    expect(i18n).not.toContain("Remove ALL records");
  });
});
