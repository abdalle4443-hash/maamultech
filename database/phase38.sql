-- Phase 38: lock/unlock a user in one school/madrasa (membership-level),
-- plus auto-deactivate students absent 3 consecutive weeks.
--
-- User lock: locked_at on the membership row. Null = not locked; a
-- timestamp = locked in that school since then. The account, its data,
-- and memberships of other schools are untouched. The server checks
-- locked_at on every request (sessionUser), so an existing session loses
-- that school at once; unlocking (locked_at = null) restores access.
-- The server also adds this column lazily (ensurePhase38), so deploying
-- the code before running this file cannot break login. Safe to run twice.
alter table public.school_memberships add column if not exists locked_at timestamptz;

-- Auto-deactivate needs no schema change: students live in the school
-- workspace AppState (isActive / autoDeactivatedAt / reactivatedAt).
