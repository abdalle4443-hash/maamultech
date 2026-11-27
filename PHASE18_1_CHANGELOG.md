# MaamulTech — Phase 18.1: Backup list fixed + automatic backups really run

## The problem (two parts)

**1. The Backup list was always empty.** `postgresListBackups` queried the
`school_workspace_backups` table directly from the pool, without setting
the row-level-security school context. That table has *forced* RLS
(`school_id = current_school_id()`), so without the context the query
saw no rows at all — on the live site the Backup list in Settings was
empty even though backups existed. (Found in Phase 18; the same defect
also broke downloading a backup: "Backup not found".)

**2. "Hourly" backups were not really hourly.** The automatic backup
only lived inside the workspace save path: a backup was written only
when somebody saved data *and* the last backup was over an hour old.
An idle school got no backups at all, and no scheduler was ever started
— the server had no backup timer anywhere. So the user could not see
any automatic backups, because on a quiet day none were taken.

## What changed

### 1. List (and download) fixed — one line each

`postgresListBackups` and `postgresDownloadBackup` now run their query
inside `withSchool(user.school_id, …)`, exactly like
`postgresCreateBackup` already did. Nothing else about the backup
system changed: same table, same 30-kept retention, same restore flow.
A school still sees only its own backups (verified by test).

### 2. A real hourly backup worker

New in `src/lib/backend.server.ts`, following the automatic-SMS worker's
pattern:

- `backupWorkerTick()` runs once an hour and writes a `"periodic"`
  backup of every school's current workspace whose last backup is over
  an hour old (or that has none yet), then prunes to the newest 30.
  A second tick within the hour writes nothing. One school failing
  never stops the others.
- It starts **at server start** — `src/server.ts` calls
  `ensureBackupWorkerStarted()` when the server process boots, and the
  lazy `db()` call is kept as well (dev/HMR); a `globalThis` flag means
  it can never start twice in one process. It never runs in tests
  (`VITEST` / `NODE_ENV=test`). Set `BACKUP_WORKER=off` to stop it
  (documented in `.env.example`, commented out).
- The first tick runs 60 seconds after boot, so a fresh deploy shows
  its first automatic backup within a minute (the "over an hour old"
  check means it writes nothing when a recent backup already exists).
  The server logs `[backup-worker] automatic hourly backups enabled`
  at boot — visible in the Railway logs.
- The save path keeps its own backup before a large deletion, unchanged.

No new migration, no new destination, no retention change.

## How to see it working

Settings → **Backup & Restore**: the list now shows the backups, newest
first, with date/time, reason and size — `"Hourly backup"` rows appear
about once an hour per school (plus `"Before a large deletion"` and
`"Manual backup"` rows when those happen). On Railway, the deploy log
shows `[backup-worker] automatic hourly backups enabled`.

## Install

Fresh folder → copy your `.env` into it → install → run → push:

```
cd saafi-school-hub-postgresql
npx -y npm@11 install
npm run dev
```

Then `git add -A` / `git commit -m "MaamulTech Phase 18.1 - backup list fix, automatic hourly backups"` /
`git push` — Railway redeploys and the hourly backups start on the live
link. **No migration to run on Neon** (code-only fix; the
`school_workspace_backups` table already exists there).

## Tests

- New test in `src/test/server-integration.test.ts` (real PostgreSQL):
  the worker tick writes exactly one `"periodic"` backup when a school
  has none, a second tick within the hour writes nothing, and another
  school's list never shows it.
- The pre-existing Phase 14 failure is FIXED by this change: the
  "backs up, lists, downloads and restores" test failed in the Phase 18
  baseline (empty list under forced RLS) and now passes, as does the
  cross-school isolation test.
- Full suite: **397 passed, 0 failed, 0 skipped (44 files)**.
  Typecheck clean. Build OK (3.38s).
- Verified on the built server (`PORT=8080`, real PostgreSQL): login
  page **200**, the server log shows the worker start line at boot, and
  the first tick wrote a `"periodic"` backup row about 60 seconds after
  boot (confirmed in the database).

## Notes / limits

- Backups are snapshots of the school's workspace data in Postgres.
  They do not copy uploaded files (same as before).
- Live behaviour on `maamultech.com` can only be confirmed after the
  user pushes and Railway redeploys.
