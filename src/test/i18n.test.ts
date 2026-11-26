import { describe, expect, it } from "vitest";

import { DEFAULT_LANGUAGE, moduleTitle, TRANSLATIONS, translate } from "@/lib/i18n";
import { MODULES } from "@/lib/modules";

describe("i18n", () => {
  it("defaults to Somali", () => {
    expect(DEFAULT_LANGUAGE).toBe("so");
  });

  it("translates a known key in all three languages", () => {
    expect(translate("so", "Dashboard")).toBe("Bogga Hore");
    expect(translate("ar", "Dashboard")).toBe("لوحة التحكم");
    expect(translate("en", "Dashboard")).toBe("Dashboard");
  });

  it("falls back to English for untranslated strings", () => {
    expect(translate("so", "Some string nobody translated yet")).toBe(
      "Some string nobody translated yet",
    );
    expect(translate("ar", "Some string nobody translated yet")).toBe(
      "Some string nobody translated yet",
    );
  });

  it("replaces {placeholders}", () => {
    expect(translate("so", "Welcome, {name}", { name: "Axmed" })).toBe("Ku soo dhawoow, Axmed");
    expect(translate("ar", "Welcome, {name}", { name: "Axmed" })).toBe("مرحباً، Axmed");
    expect(translate("en", "Welcome, {name}", { name: "Axmed" })).toBe("Welcome, Axmed");
  });

  it("every dictionary entry has a Somali and an Arabic translation", () => {
    for (const [key, entry] of Object.entries(TRANSLATIONS)) {
      expect(entry.so.trim().length, `Somali missing for "${key}"`).toBeGreaterThan(0);
      expect(entry.ar.trim().length, `Arabic missing for "${key}"`).toBeGreaterThan(0);
    }
  });

  it("every module has a title in all three languages", () => {
    expect(MODULES.length).toBeGreaterThan(0);
    for (const m of MODULES) {
      expect(m.title.trim().length, `English title missing for ${m.key}`).toBeGreaterThan(0);
      expect(m.somali.trim().length, `Somali title missing for ${m.key}`).toBeGreaterThan(0);
      expect(m.arabic.trim().length, `Arabic title missing for ${m.key}`).toBeGreaterThan(0);
      expect(moduleTitle(m, "so")).toBe(m.somali);
      expect(moduleTitle(m, "ar")).toBe(m.arabic);
      expect(moduleTitle(m, "en")).toBe(m.title);
    }
  });

  it("every t() string used in the app has a Somali and Arabic translation", async () => {
    // Guards against silent English fallback: a t("...") key with no dictionary
    // entry renders English, which is easy to miss in review.
    const { readdir, readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    // Vitest runs with the project root as the working directory.
    const srcDir = join(process.cwd(), "src");
    async function* walk(dir: string): AsyncGenerator<string> {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) yield* walk(full);
        else if (entry.name.endsWith(".tsx") && entry.name !== "i18n.tsx") yield full;
      }
    }
    const missing: string[] = [];
    for await (const file of walk(srcDir)) {
      const text = await readFile(file, "utf-8");
      for (const m of text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) {
        const key = m[1]!.replace('\\"', '"');
        if (!(key in TRANSLATIONS)) {
          missing.push(`${key} (in ${file.split("src/")[1]})`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
