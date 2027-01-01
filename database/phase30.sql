-- Phase 30 (2027-01-01): school vs personal money, notifications, payees.
-- Every mobile-money transaction gets scope school|personal|undecided.
-- Only school counts in history/totals/reports; personal is retained for
-- audit (admin-only hidden view), undecided raises a notification asking
-- "Mid dugsi mise mid shaqsi?" Registered payees (rent/electricity/water/
-- internet/salary) auto-classify outgoing money as school + category.
-- Remembered numbers auto-classify future transactions.
-- Server also applies this lazily (ensurePhase20Tables), so deploying
-- before running this file is safe; run it anyway for schema parity.
alter table public.school_mobile_money_txns
  add column if not exists scope text not null default 'undecided'
    check (scope in ('school','personal','undecided'));
-- Backlog: already-matched student payments / salary ticks are school
-- money; everything else stays undecided for the manager to classify
-- (grouped by number in the UI for bulk answers).
update public.school_mobile_money_txns set scope='school'
  where status='matched' and scope='undecided';

alter table public.school_mobile_money_txns
  drop constraint if exists school_mobile_money_txns_category_check;
alter table public.school_mobile_money_txns
  add constraint school_mobile_money_txns_category_check
    check (category in ('salary','rent','electricity','water','internet','transport','other'));
alter table public.school_mobile_money_recipients
  drop constraint if exists school_mobile_money_recipients_category_check;
alter table public.school_mobile_money_recipients
  add constraint school_mobile_money_recipients_category_check
    check (category in ('salary','rent','electricity','water','internet','transport','other'));

create table if not exists public.school_mobile_money_payees (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name text not null,
  phone text not null,
  category text not null
    check (category in ('salary','rent','electricity','water','internet','transport','other')),
  expected_amount numeric,
  day_of_month integer check (day_of_month between 1 and 31),
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_id, phone)
);

create table if not exists public.school_mobile_money_scope_rules (
  school_id uuid not null references public.schools(id) on delete cascade,
  phone text not null,
  scope text not null check (scope in ('school','personal')),
  person_name text not null default '',
  created_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (school_id, phone)
);

create table if not exists public.school_money_notifications (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  txn_id uuid not null references public.school_mobile_money_txns(id) on delete cascade,
  phone text,
  person_name text not null default '',
  registered boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending','read','dismissed','resolved')),
  resolved_scope text check (resolved_scope in ('school','personal')),
  resolved_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique (school_id, txn_id)
);
create index if not exists school_money_notifications_idx
  on public.school_money_notifications(school_id, status, created_at desc);

alter table public.school_mobile_money_payees enable row level security;
drop policy if exists school_mobile_money_payees_isolation on public.school_mobile_money_payees;
create policy school_mobile_money_payees_isolation on public.school_mobile_money_payees
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());

alter table public.school_mobile_money_scope_rules enable row level security;
drop policy if exists school_mobile_money_scope_rules_isolation on public.school_mobile_money_scope_rules;
create policy school_mobile_money_scope_rules_isolation on public.school_mobile_money_scope_rules
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());

alter table public.school_money_notifications enable row level security;
drop policy if exists school_money_notifications_isolation on public.school_money_notifications;
create policy school_money_notifications_isolation on public.school_money_notifications
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
