-- MaamulTech School Hub: sync, backup and security hardening.
-- Run third, after database/schema.sql and database/multi_school.sql. Safe to re-run.

-- 1) Optimistic concurrency: every save names the version it was based on, so one
--    device can no longer silently overwrite another device's newer data.
alter table public.school_workspace_data
  add column if not exists version integer not null default 1;

-- 2) Rolling backups of the workspace (taken by the server before overwriting).
create table if not exists public.school_workspace_backups (
  id bigserial primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  version integer not null,
  app_state jsonb not null,
  reason text not null default 'periodic',
  created_at timestamptz not null default now()
);
create index if not exists school_workspace_backups_school_idx
  on public.school_workspace_backups(school_id, created_at desc);

-- 3) Login / sign-up attempt log used for rate limiting.
create table if not exists public.auth_attempts (
  id bigserial primary key,
  key text not null,
  kind text not null,
  created_at timestamptz not null default now()
);
create index if not exists auth_attempts_key_idx on public.auth_attempts(key, kind, created_at desc);

-- 4) Row-level security that actually applies. FORCE makes the policies bind the
--    table owner too (the app always sets app.school_id inside a transaction).
alter table public.school_workspace_backups enable row level security;
drop policy if exists school_backups_isolation on public.school_workspace_backups;
create policy school_backups_isolation on public.school_workspace_backups
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());

alter table public.school_workspace_data force row level security;
alter table public.school_audit_log force row level security;
alter table public.school_workspace_backups force row level security;

-- 5) Housekeeping you can schedule (daily):
-- delete from public.app_sessions where expires_at < now();
-- delete from public.auth_attempts where created_at < now() - interval '2 days';
-- delete from public.auth_tokens where expires_at < now() - interval '7 days' or used_at < now() - interval '30 days';
-- delete from public.school_invitations where expires_at < now() - interval '30 days' and accepted_at is null;
