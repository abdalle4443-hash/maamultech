-- Phase 21 (2026-12-31): outgoing mobile-money categorization + salary tick.
-- Outgoing SMS get a category (salary/rent/electricity/transport/other);
-- a salary sent to a teacher's phone ticks payroll (workspace PayrollRecord).
-- Low-balance alert threshold per school. Server also applies lazily
-- (ensurePhase20Tables), so deploying before running this file is safe.
alter table public.school_mobile_money_txns
  add column if not exists category text
    check (category in ('salary','rent','electricity','transport','other')),
  add column if not exists employee_id text,
  add column if not exists payroll_record_id text;

create table if not exists public.school_mobile_money_settings (
  school_id uuid primary key references public.schools(id) on delete cascade,
  low_balance_threshold_usd numeric,
  updated_at timestamptz not null default now()
);
alter table public.school_mobile_money_settings enable row level security;
drop policy if exists school_mobile_money_settings_isolation on public.school_mobile_money_settings;
create policy school_mobile_money_settings_isolation on public.school_mobile_money_settings
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
