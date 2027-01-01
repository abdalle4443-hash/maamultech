-- Phase 22 (2027-01-01): mobile-money learning.
-- Guardian learning: a payer phone matched/confirmed for a student is
-- remembered, so the guardian's next payment auto-marks that student paid
-- (one phone can be learned for several siblings).
-- Recipient learning: an outgoing number categorized once (rent /
-- electricity / salary / transport / other) keeps that category.
-- Server also creates these lazily (ensurePhase20Tables), so deploying
-- before running this file is safe; run it anyway for schema parity.
create table if not exists public.school_mobile_money_guardians (
  school_id uuid not null references public.schools(id) on delete cascade,
  phone text not null,
  student_id text not null,
  guardian_name text not null default '',
  times_seen integer not null default 1,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (school_id, phone, student_id)
);

create table if not exists public.school_mobile_money_recipients (
  school_id uuid not null references public.schools(id) on delete cascade,
  phone text not null,
  category text not null
    check (category in ('salary','rent','electricity','transport','other')),
  employee_id text,
  recipient_name text not null default '',
  times_seen integer not null default 1,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (school_id, phone)
);

alter table public.school_mobile_money_guardians enable row level security;
drop policy if exists school_mobile_money_guardians_isolation on public.school_mobile_money_guardians;
create policy school_mobile_money_guardians_isolation on public.school_mobile_money_guardians
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());

alter table public.school_mobile_money_recipients enable row level security;
drop policy if exists school_mobile_money_recipients_isolation on public.school_mobile_money_recipients;
create policy school_mobile_money_recipients_isolation on public.school_mobile_money_recipients
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
