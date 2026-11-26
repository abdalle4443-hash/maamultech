-- MaamulTech Phase 8 migration.
-- Run AFTER student_subscriptions.sql, once, in the Neon SQL Editor (or psql):
--   psql "$DATABASE_URL" -f database/phase8.sql
-- Safe to run twice: every statement is IF NOT EXISTS / guarded.
--
-- NOTE: assignments and assignment submissions live in the synced school
-- JSONB (AppState) like exams and attendance, so no new tables are needed
-- for them. This migration only adds the audit table for admin password
-- resets (feature 5).

-- ---------------------------------------------------------------------------
-- 1. Admin password resets (feature 5): audit trail for the admin
--    "Reset password" action on the Users page. Passwords themselves are
--    hashed with scrypt in app_users and are NEVER stored or shown here —
--    this table records only who reset whose password, and when.
--    The server wraps this insert in try/catch, so a reset still works
--    even if this migration has not run yet.
-- ---------------------------------------------------------------------------
create table if not exists admin_password_resets (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  admin_user_id uuid not null references app_users(id) on delete cascade,
  target_user_id uuid not null references app_users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index if not exists admin_password_resets_school_created_idx
  on admin_password_resets (school_id, created_at desc);
