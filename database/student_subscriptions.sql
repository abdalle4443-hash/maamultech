-- MaamulTech student accounts and school subscription administration.
-- Run fifth, after database/advanced_features.sql. Safe to re-run.

-- A student login is explicitly bound to one student record in one school.
create table if not exists public.school_student_accounts (
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references public.app_users(id) on delete cascade,
  student_id text not null,
  created_at timestamptz not null default now(),
  primary key (school_id, user_id),
  unique (school_id, student_id)
);
create index if not exists school_student_accounts_student_idx
  on public.school_student_accounts(school_id, student_id);

alter table public.school_student_accounts enable row level security;
drop policy if exists school_student_accounts_isolation on public.school_student_accounts;
create policy school_student_accounts_isolation on public.school_student_accounts
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
alter table public.school_student_accounts force row level security;

-- Subscription entitlements are managed only by platform administrators.
alter table public.school_subscriptions
  add column if not exists student_limit integer not null default 500,
  add column if not exists staff_limit integer not null default 50,
  add column if not exists notes text not null default '',
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by uuid references public.app_users(id);

do $$
begin
  if not exists (select 1 from pg_constraint where conname='school_subscriptions_student_limit_check') then
    alter table public.school_subscriptions add constraint school_subscriptions_student_limit_check check (student_limit > 0);
  end if;
  if not exists (select 1 from pg_constraint where conname='school_subscriptions_staff_limit_check') then
    alter table public.school_subscriptions add constraint school_subscriptions_staff_limit_check check (staff_limit > 0);
  end if;
end $$;

create table if not exists public.school_subscription_events (
  id bigserial primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  actor_user_id uuid references public.app_users(id) on delete set null,
  previous_values jsonb not null default '{}'::jsonb,
  new_values jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists school_subscription_events_school_idx
  on public.school_subscription_events(school_id, created_at desc);

-- Give existing trial schools enough room for the included demo dataset.
update public.school_subscriptions set student_limit=500 where plan='trial' and student_limit=100;
update public.school_subscriptions set staff_limit=50 where plan='trial' and staff_limit=10;
alter table public.school_subscriptions alter column student_limit set default 500;
alter table public.school_subscriptions alter column staff_limit set default 50;

-- Backfill any schools created before subscription provisioning was added.
insert into public.school_subscriptions(school_id, plan, billing_cycle, status)
select s.id, 'trial', 'free', 'trial'
from public.schools s
where not exists (select 1 from public.school_subscriptions ss where ss.school_id=s.id)
on conflict (school_id) do nothing;

alter table public.school_subscription_events enable row level security;
drop policy if exists school_subscription_events_isolation on public.school_subscription_events;
create policy school_subscription_events_isolation on public.school_subscription_events
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
alter table public.school_subscription_events force row level security;
