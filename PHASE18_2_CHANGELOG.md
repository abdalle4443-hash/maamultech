# MaamulTech — Phase 18.2: Dev-mode crash fixed (`Buffer is not defined`)

## The problem

On the user's PC, `npm run dev` + opening http://localhost:5173/ showed the
app's own error page ("This page didn't load") on every page. The browser
console (F12) showed:

```
ReferenceError: Buffer is not defined
```

in the `<Lazy>` component (route match `__root__/`), plus the Vite warning:

```
Module "events" has been externalized for browser compatibility.
Cannot access "events.EventEmitter" in client code.
```

**Root cause:** `src/lib/backend.server.ts` had a static runtime import,
`import { Pool } from "pg"`. TanStack Start serves that module to the
browser (its server functions are called from client code), and in Vite
dev the `pg` package got bundled into the client graph. `pg` uses
`Buffer` and `EventEmitter` at module scope, and neither exists in a
browser — so the page crashed as soon as the client module loaded.

The production build was **not** affected: the built server bundle never
shipped `pg` to the browser (it is tree-shaken out of the client JS), so
maamultech.com worked throughout. This was a dev-only crash — but it
blocked all local testing, so it had to be fixed structurally, not
worked around.

## What changed

### 1. `pg` is now loaded lazily, server-side only — `src/lib/backend.server.ts`

- The static import is now **type-only**: `import type { Pool, PoolClient } from "pg";`
  (erased at compile time, so nothing of `pg` reaches the client graph).
- The `Pool` constructor is loaded **inside `db()` only** (via
  `getPoolConstructor()`), using `createRequire(import.meta.url)` from
  `node:module` — called inside the function, never at module scope — and
  cached after the first load. `db()` only ever runs server-side, so the
  browser never evaluates that path.
- `db()` keeps its exact API and behaviour (same connection string, SSL
  option, pool size 10, 30 s idle timeout, same lazy start of the SMS and
  backup workers). No other code changed: `PoolClient` is still only a
  type, and the `node:` builtins (`crypto`, `fs/promises`, `path`,
  `util`, `module`) are externalized to stubs by Vite and only called
  server-side, exactly as before.
- No polyfill was added (no `buffer` polyfill, no
  `vite-plugin-node-polyfills`). The fix is to keep `pg` out of the
  client graph, not to polyfill Node in the browser.

### 2. `pg` kept external in the production bundle — `vite.config.ts`

`"pg"` was added to Nitro's `traceDeps` (alongside the existing
`tesseract.js*` entries). Now that the import is dynamic, the production
server bundle must still find `pg` in `node_modules` next to it at
runtime. Nothing else in `vite.config.ts` changed.

## Verification (all on this VM, real PostgreSQL 16, test DB `maamultech_test`)

- `npx tsc --noEmit` — clean.
- Full test suite `npx vitest run` — **397 passed, 0 failed, 44/44 files**
  (same as Phase 18.1). `server-integration.test.ts` alone: 22/22.
- `npm run build` — OK (3.37 s).
- Built server (`node .output/server/index.mjs`, port 8081): login page
  **HTTP 200**; the first hourly backup tick (60 s after boot, which
  queries the database through the lazy `pg` load) ran with **no error**.
- Dev server (port 5201): `/` returns **HTTP 200**; the transformed
  client module `/src/lib/backend.server.ts` contains **no `pg` import**
  and **no top-level `Buffer`/`EventEmitter` use** (the only matches are
  words inside a source comment); the Vite "events externalized" warning
  is gone.

## Install (replaces Phase 18.1 — install into a NEW folder)

1. Extract the ZIP to a **new** folder.
2. Copy `.env` from your old Phase 18.1 folder into the new
   `saafi-school-hub-postgresql` folder (the ZIP has no `.env`).
3. In the new folder, in order:
   - `npx -y npm@11 install`
   - `npm run dev`
4. Open http://localhost:5173/ — the login page loads (no more
   "This page didn't load"). No database migration is needed for 18.2
   (code-only fix); if you have not run `database/phase18_invites.sql`
   yet (Phase 18), run it on your database as before.
