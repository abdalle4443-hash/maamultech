# MaamulTech — Phase 18.3: DB pool init at server boot (dev `Buffer` / `node:module` crash)

## The bug (local `npm run dev` only — production was never affected)

On the user's PC, `http://localhost:5173/` showed the app's own error page
("This page didn't load") instead of the login page. The browser console showed,
in turn, two errors:

1. Phase 18.1: `ReferenceError: Buffer is not defined` (+ Vite warning
   "Module 'events' has been externalized"). Cause: in Vite dev, the client-served
   `/src/lib/backend.server.ts` kept its static `import { Pool } from "pg"`, and
   `pg` uses `Buffer`/`EventEmitter` at module scope, which do not exist in a
   browser.
2. Phase 18.2 (fix attempt): `Error: Module "node:module" has been externalized
   for browser compatibility. Cannot access "node:module.createRequire" in client
   code`. Cause: the lazy fix used `import { createRequire } from "node:module"`.
   Vite rewrites that import into a top-level destructuring
   (`const createRequire = __vite__cjsImport2_node_module["createRequire"]`)
   which is evaluated at module load — and the browser-external stub throws on
   ANY property access. So the import itself throws, before any of our code runs.
   Lesson: in a module Vite serves to the browser, no static `node:*` import is
   safe if its binding is touched at evaluation time.

Why the client-served module keeps server code at all: the TanStack/Vite client
transform stubs `createServerFn` handlers into RPC calls, but it KEEPS exported
plain functions (`isSignupEnabled`, `SIGNUP_CLOSED_MESSAGE`, `backupWorkerTick`,
SMS worker functions) and their transitive closure — including `db()`. It does
prune imports used only inside stubbed handler bodies (`node:crypto`,
`node:fs`, `node:path`, `node:util`, the static `pg` import). So the kept closure
must contain zero Node imports that evaluate on the client.

## The fix

- `src/lib/backend.server.ts`: all `createRequire` code removed. New
  `export async function initDbPool()` does `const { Pool } = await import("pg")`
  **inside the function only** (dynamic import — never evaluated on the client),
  creates the pool with the exact same config as before (`DATABASE_URL`,
  `ssl: sslOption()`, `max: 10`, `idleTimeoutMillis: 30_000`), cached in the
  existing `pool` variable (idempotent, retry-safe after a failure). `db()` is
  still sync and now returns the cached pool, or throws a clear
  `Error("Database pool is not initialized — call initDbPool() at server startup")`.
  `import type { Pool, PoolClient } from "pg"` is type-only (erased). No polyfill.
- `src/server.ts`: `await initDbPool()` at boot (top-level await), before
  `ensureBackupWorkerStarted()`.
- `src/test/server-integration.test.ts`, `src/test/whatsapp-webhook.test.ts`:
  `await api.initDbPool()` in `beforeAll` (after `DATABASE_URL` is set). Other
  suites that import `backend.server` never call `db()`, so they needed no change.
- `scripts/admin.mjs`: untouched (has its own pg pool).
  `src/lib/whatsapp-webhook.server.ts`: untouched (server-only, never client-served).
  `vite.config.ts`: unchanged (`"pg"` already in Nitro `traceDeps` from 18.2, so
  the production server bundle still resolves the dynamic import).

## Verification

- `npx tsc --noEmit`: clean.
- Full suite `npx vitest run` (real PostgreSQL 16, `maamultech_test`): **397 passed,
  0 failed, 44/44 files** (same as 18.1/18.2).
- `npm run build`: OK, 3.15 s.
- Built server (`node .output/server/index.mjs`): login page HTTP 200; the 60 s
  first backup tick wrote a new `periodic` backup row with 0 tick failures —
  `initDbPool()` → `db()` → `backupWorkerTick()` works end-to-end in production.
- Dev server: `/` HTTP 200; the transformed client module
  `/src/lib/backend.server.ts` has exactly 4 import statements (TanStack
  `createClientRpc`, `createServerFn`, `backup.ts`, `sms.ts` — all browser-safe),
  **zero `__vite-browser-external` imports, zero runtime `from "pg"` / `node:` imports**.
- Missing-`.env` tolerance (added after the first 18.3 build): if `DATABASE_URL`
  is not set, `initDbPool()` logs a clear warning and boots anyway — the login
  page renders without a DB, and only a server function that actually needs the
  database fails, with a clear error. Verified on the build VM: dev server with
  NO `.env` → `/` HTTP 200 + warning only; dev server WITH a test database →
  `/` HTTP 200, no warning, no errors, backup-worker start line present.

## Browser test — NOT yet done on the build machine (please confirm on your PC)

A real headless-browser load test could not run on the build VM: the Playwright
Chromium download is blocked by policy (HTTP 403), the sandboxed Chromium cannot
reach the VM's localhost (isolated network), and the direct Chromium binary is
blocked from localhost by forced Local Network Access checks. The static checks
above prove the exact failure class (a Node import evaluating in the browser) is
gone, but only a real browser load proves the page renders.

**After installing 18.3, open http://localhost:5173/: if the login page renders
("Gal" + MaamulTech) with no red error in F12 Console, the bug is fixed. If any
console error appears, send a screenshot of it.**

## Install

1. Extract this ZIP to a NEW folder.
2. Copy `.env` from the old Phase 18.2 folder into the new
   `saafi-school-hub-postgresql` folder (the ZIP has no `.env`).
3. In the new folder, in order: `npx -y npm@11 install` → `npm run dev`
4. Open http://localhost:5173/

No database migration is needed for 18.3 (code-only fix). `database/phase18_invites.sql`
(Phase 18) still needs running on Neon if not done yet, before the live push.
