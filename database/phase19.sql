-- Phase 19 (2026-12-31): targeted announcements + QR-verifiable certificates.
-- Activity log reuses the existing school_audit_log table (multi_school.sql).
-- The server also creates these tables lazily (ensurePhase19Tables in
-- backend.server.ts), so deploying the code before running this file is
-- safe; run it anyway to keep the schema in version control parity.
create extension if not exists pgcrypto;

create table if not exists public.school_announcements (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  title text not null,
  body text not null,
  -- all = every role, teachers = teachers only, class = one class only
  audience text not null default 'all' check (audience in ('all','teachers','class')),
  -- Workspace class id (classes live in the JSONB workspace, not a table)
  class_id text,
  class_name text,
  priority text not null default 'normal' check (priority in ('normal','high')),
  pinned boolean not null default false,
  expires_at timestamptz,
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (audience <> 'class' or class_id is not null)
);
create index if not exists school_announcements_school_idx
  on public.school_announcements(school_id, pinned desc, created_at desc);

create table if not exists public.school_certificates (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  -- Printed number, e.g. MT-CERT-2026-0042 (unique per school)
  number text not null,
  -- SHA-256 of the unguessable code in the QR link; the number alone
  -- (sequential) must never be enough to verify or enumerate.
  verify_code_hash text not null,
  student_id text not null,
  student_name text not null,
  class_name text not null default '',
  title text not null,
  achievement text not null default '',
  issued_on date not null default current_date,
  status text not null default 'valid' check (status in ('valid','revoked')),
  issued_by uuid references public.app_users(id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (school_id, number)
);
create index if not exists school_certificates_number_idx
  on public.school_certificates(number);

-- Tenant isolation, same pattern as school_workspace_data / school_audit_log.
-- Public QR verification runs without a school context and matches on
-- number + code hash in application code; it never lists certificates.
alter table public.school_announcements enable row level security;
drop policy if exists school_announcements_isolation on public.school_announcements;
create policy school_announcements_isolation on public.school_announcements
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());

alter table public.school_certificates enable row level security;
drop policy if exists school_certificates_isolation on public.school_certificates;
create policy school_certificates_isolation on public.school_certificates
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
