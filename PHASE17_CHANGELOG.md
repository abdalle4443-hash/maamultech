# MaamulTech — Phase 17: PWA (Progressive Web App) — 2026-11-27

Makes the existing MaamulTech web app installable as a phone app (Android
"Add to Home Screen" / install prompt, iOS Safari "Add to Home Screen").
No feature was rebuilt and no Phase 1–16 behaviour changed — this phase only
adds installability on top of the web app you already use.

## What was added

- `public/manifest.webmanifest` — name/short_name "MaamulTech", start_url "/",
  scope "/", display "standalone", orientation "portrait", theme_color and
  background_color "#141d3d" (the app's own navy — same value as the existing
  theme-color meta; no new palette).
- `public/icons/icon-192.png` (192x192) and `public/icons/icon-512.png`
  (512x512) — the MaamulTech "M" mark (Manrope ExtraBold, brand blue #006aca,
  the same glyph as the existing favicon.ico), on transparent background.
- `public/icons/icon-maskable-512.png` (512x512, maskable) — white "M" on the
  navy #141d3d background, inside the maskable safe zone (verified with a
  circle-crop simulation).
- `public/apple-touch-icon.png` (180x180) — blue "M" on white, for iOS.
- `public/sw.js` — minimal, safe service worker:
  - Precaches only static public assets (manifest + icons + favicon).
  - Runtime-caches only same-origin static assets (images, scripts, styles,
    fonts, /assets/*, /icons/*).
  - NEVER intercepts or caches /api/*, navigations, or auth pages — those are
    always network-only, so no user data or login state is ever served stale.
- `src/routes/__root.tsx` — head now links the manifest + Apple touch icon
  and carries the Apple PWA meta tags (capable, status-bar-style,
  title "MaamulTech"); the service worker is registered in production builds
  only, so the Vite dev server (HMR) is never cached.
- `src/test/pwa.test.ts` — 13 new tests: manifest fields, exact icon sizes,
  service-worker guards (fetch handler, /api never cached, navigations never
  cached), root head tags.

## What was deliberately NOT added

- No in-app "Install app" button or banner. The browser's own install prompt
  (Chrome menu / address bar on Android, Share → Add to Home Screen on iOS)
  is the standard path and needs no extra UI; nothing nags the user.
- No school logo is used as the app icon — the icon is the MaamulTech brand
  "M", not any one school's logo (e.g. the Al-Nuur banner stays school-only).

## Install steps (user)

1. Extract this ZIP to a NEW folder (do not extract over an old folder).
2. Copy `.env` from your old folder into the new one (the ZIP has no .env).
3. `cd saafi-school-hub-postgresql` (the folder INSIDE the extracted folder).
4. `npx -y npm@11 install`
5. `npm run dev` — check the app opens on the new local link as usual.
6. Push to GitHub (same git commands as Phase 16) — Railway redeploys
   automatically, now with PWA.
7. On the Samsung phone, open **maamultech.com** in Chrome → menu (⋮) →
   **"Add to Home Screen"** (or tap the install prompt when it appears).
   The MaamulTech icon appears on the home screen and opens fullscreen,
   like a real app. On iPhone: Safari → Share → "Add to Home Screen".
8. To update later: the installed app updates itself from the deployed site;
   nothing to reinstall.

## Verification (this build)

- Tests: 347 passed, 19 skipped (DB-integration, no PostgreSQL on the VM),
  0 failed (Phase 16 baseline 334 + 13 new PWA tests).
- Typecheck: clean. Build: OK (3.48s).
- Built server booted on PORT=8080 and answered HTTP 200 for
  /manifest.webmanifest (application/manifest+json), /sw.js, all three icons,
  /apple-touch-icon.png, /favicon.ico, and / — and the rendered homepage HTML
  contains the manifest link, apple-touch-icon link, theme-color and Apple
  PWA meta tags.
- NOT verified here: the real install prompt on a phone — only the user can
  confirm that on their Samsung (Chrome) / iPhone (Safari) after deploy.
