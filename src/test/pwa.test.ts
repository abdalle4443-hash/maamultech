import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const publicDir = path.join(projectRoot, "public");
const readPublic = (rel: string) => readFileSync(path.join(publicDir, rel), "utf8");
const readSource = (rel: string) => readFileSync(path.join(projectRoot, rel), "utf8");

/** PNG dimensions from the IHDR chunk (bytes 16-23), after the 8-byte magic. */
function pngSize(buffer: Buffer): { width: number; height: number } {
  expect(buffer.subarray(0, 4).toString("hex")).toBe("89504e47");
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

describe("PWA — web app manifest (Phase 17)", () => {
  it("parses and has every field Chrome/Safari need for installability", () => {
    const manifest = JSON.parse(readPublic("manifest.webmanifest")) as Record<string, unknown>;
    expect(manifest["name"]).toBe("MaamulTech");
    expect(manifest["short_name"]).toBe("MaamulTech");
    expect(manifest["start_url"]).toBe("/");
    expect(manifest["scope"]).toBe("/");
    expect(manifest["display"]).toBe("standalone");
    // Brand colors come from the app's own theme: --header navy, already the
    // theme-color meta in __root.tsx. No invented palette.
    expect(manifest["theme_color"]).toBe("#141d3d");
    expect(manifest["background_color"]).toBe("#141d3d");
    expect(typeof manifest["description"]).toBe("string");
    expect((manifest["description"] as string).length).toBeGreaterThan(0);
  });

  it("lists 192 + 512 icons and a maskable 512, and every listed file exists", () => {
    const manifest = JSON.parse(readPublic("manifest.webmanifest")) as {
      icons: { src: string; sizes: string; purpose?: string }[];
    };
    const bySize = new Map(manifest.icons.map((icon) => [icon.sizes, icon]));
    expect(bySize.has("192x192")).toBe(true);
    expect(bySize.has("512x512")).toBe(true);
    const maskable = manifest.icons.find((icon) => icon.purpose === "maskable");
    expect(maskable?.sizes).toBe("512x512");
    for (const icon of manifest.icons) {
      const file = path.join(publicDir, icon.src.replace(/^\//, ""));
      expect(existsSync(file), `missing icon file ${icon.src}`).toBe(true);
    }
  });
});

describe("PWA — app icons (Phase 17)", () => {
  it("icon-192.png is exactly 192x192 and a valid PNG", () => {
    const size = pngSize(readFileSync(path.join(publicDir, "icons/icon-192.png")));
    expect(size).toEqual({ width: 192, height: 192 });
  });

  it("icon-512.png is exactly 512x512 and a valid PNG", () => {
    const size = pngSize(readFileSync(path.join(publicDir, "icons/icon-512.png")));
    expect(size).toEqual({ width: 512, height: 512 });
  });

  it("icon-maskable-512.png is exactly 512x512 and a valid PNG", () => {
    const size = pngSize(readFileSync(path.join(publicDir, "icons/icon-maskable-512.png")));
    expect(size).toEqual({ width: 512, height: 512 });
  });

  it("apple-touch-icon.png exists at exactly 180x180 for iOS home screen", () => {
    const size = pngSize(readFileSync(path.join(publicDir, "apple-touch-icon.png")));
    expect(size).toEqual({ width: 180, height: 180 });
  });
});

describe("PWA — service worker (Phase 17)", () => {
  const sw = readPublic("sw.js");

  it("has a fetch handler", () => {
    expect(sw).toContain('addEventListener("fetch"');
  });

  it("never intercepts or caches the API: /api/ appears only in the early-return guard", () => {
    expect(sw).toContain('startsWith("/api/")');
    for (const line of sw.split("\n")) {
      if (/api/i.test(line)) {
        // No line mentioning the API may mention caching — the guard returns
        // before any cache access, and nothing else touches the API.
        expect(line.toLowerCase()).not.toContain("cache");
      }
    }
  });

  it("never caches navigations or auth pages (network-only)", () => {
    expect(sw).toContain('request.mode === "navigate"');
  });

  it("precaches only static public assets (manifest + icons + favicon)", () => {
    expect(sw).toContain("/manifest.webmanifest");
    expect(sw).toContain("/icons/icon-192.png");
    expect(sw).toContain("/icons/icon-512.png");
    expect(sw).toContain("/icons/icon-maskable-512.png");
    expect(sw).toContain("/apple-touch-icon.png");
    expect(sw).toContain("/favicon.ico");
  });

  it("only runtime-caches same-origin static assets", () => {
    expect(sw).toContain("STATIC_DESTINATIONS");
    expect(sw).toContain('url.origin !== self.location.origin');
  });
});

describe("PWA — root document head (Phase 17)", () => {
  const root = readSource("src/routes/__root.tsx");

  it("links the manifest, the Apple touch icon, and the PWA meta tags", () => {
    expect(root).toContain('rel: "manifest"');
    expect(root).toContain('href: "/manifest.webmanifest"');
    expect(root).toContain('rel: "apple-touch-icon"');
    expect(root).toContain('href: "/apple-touch-icon.png"');
    expect(root).toContain('name: "apple-mobile-web-app-capable"');
    expect(root).toContain('name: "apple-mobile-web-app-title"');
    expect(root).toContain('content: "MaamulTech"');
    // theme-color already existed; it must still match the manifest.
    expect(root).toContain('{ name: "theme-color", content: "#141d3d" }');
  });

  it("registers the service worker in production builds only", () => {
    expect(root).toContain('navigator.serviceWorker.register("/sw.js")');
    expect(root).toContain("import.meta.env.PROD");
  });
});
