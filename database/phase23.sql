-- Phase 23: Android app SMS ingest device tokens.
-- Server also creates this lazily (ensurePhase23Tables), so deploying
-- before running this file is safe. Token stored only as SHA-256 hash.
create table if not exists public.school_sms_devices (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name text not null default 'Taleefanka dugsiga',
  token_hash text not null unique,
  sim_label text not null default '',
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);
create index if not exists school_sms_devices_school_idx
  on public.school_sms_devices(school_id, created_at desc);
alter table public.school_sms_devices enable row level security;
drop policy if exists school_sms_devices_isolation on public.school_sms_devices;
create policy school_sms_devices_isolation on public.school_sms_devices
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
