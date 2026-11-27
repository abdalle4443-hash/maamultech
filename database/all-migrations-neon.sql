-- MaamulTech — ALL migrations in order. Run ONCE in Neon SQL Editor.
-- Order: schema, multi_school, hardening, advanced_features, student_subscriptions, phase7, phase8, phase13, phase15_whatsapp

-- MaamulTech School Hub: direct PostgreSQL schema (no Supabase required).
-- Run once against your PostgreSQL database before starting the app.

create extension if not exists pgcrypto;

create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  full_name text not null,
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.app_sessions (
  id bigserial primary key,
  user_id uuid not null references public.app_users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists app_sessions_user_id_idx on public.app_sessions(user_id);
create index if not exists app_sessions_expires_at_idx on public.app_sessions(expires_at);

create table if not exists public.school_data (
  user_id uuid primary key references public.app_users(id) on delete cascade,
  app_state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Periodically remove expired sessions:
-- delete from public.app_sessions where expires_at < now();
-- MaamulTech multi-school PostgreSQL upgrade (additive; run after database/schema.sql)
create extension if not exists pgcrypto;

create table if not exists public.schools (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 slug text not null unique,
 address text not null default '',
 phone text not null default '',
 email text not null default '',
 logo_url text,
 primary_color text not null default '#2563eb',
 status text not null default 'pending' check (status in ('pending','active','suspended','rejected')),
 timezone text not null default 'Africa/Mogadishu',
 currency text not null default 'USD',
 academic_year text not null default '',
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);

alter table public.app_users add column if not exists platform_role text not null default 'user'
 check (platform_role in ('user','super_admin'));

create table if not exists public.school_memberships (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.schools(id) on delete cascade,
 user_id uuid not null references public.app_users(id) on delete cascade,
 role text not null check (role in ('school_admin','teacher','cashier','parent','student')),
 status text not null default 'pending' check (status in ('pending','active','suspended')),
 is_primary boolean not null default true,
 created_at timestamptz not null default now(),
 unique (school_id,user_id)
);
create index if not exists school_memberships_user_idx on public.school_memberships(user_id,status);
create index if not exists school_memberships_school_idx on public.school_memberships(school_id,role);

create table if not exists public.school_applications (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null unique references public.schools(id) on delete cascade,
 requested_by uuid not null references public.app_users(id) on delete cascade,
 status text not null default 'pending' check (status in ('pending','approved','rejected')),
 reviewed_by uuid references public.app_users(id),
 reviewed_at timestamptz,
 review_note text,
 created_at timestamptz not null default now()
);
create index if not exists school_applications_status_idx on public.school_applications(status,created_at);

create table if not exists public.school_invitations (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.schools(id) on delete cascade,
 email text not null,
 role text not null check (role in ('school_admin','teacher','cashier','parent','student')),
 token_hash text not null unique,
 invited_by uuid not null references public.app_users(id),
 expires_at timestamptz not null,
 accepted_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists school_invitations_school_idx on public.school_invitations(school_id);

create table if not exists public.school_subscriptions (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null unique references public.schools(id) on delete cascade,
 plan text not null default 'trial' check (plan in ('trial','basic','standard','premium','custom')),
 billing_cycle text not null default 'monthly' check (billing_cycle in ('monthly','yearly','free')),
 status text not null default 'trial' check (status in ('trial','active','past_due','cancelled','suspended')),
 starts_at timestamptz not null default now(),
 ends_at timestamptz,
 amount numeric(12,2) not null default 0 check (amount >= 0),
 currency text not null default 'USD',
 created_at timestamptz not null default now()
);

create table if not exists public.school_workspace_data (
 school_id uuid primary key references public.schools(id) on delete cascade,
 app_state jsonb not null default '{}'::jsonb,
 updated_at timestamptz not null default now()
);

create table if not exists public.school_audit_log (
 id bigserial primary key,
 school_id uuid references public.schools(id) on delete set null,
 actor_user_id uuid references public.app_users(id) on delete set null,
 action text not null,
 entity_type text not null,
 entity_id text,
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index if not exists school_audit_school_created_idx on public.school_audit_log(school_id,created_at desc);

-- Backfill existing accounts into their own school and preserve their records.
do $$
declare
 u record;
 new_school_id uuid;
 school_name text;
 school_slug text;
begin
 for u in
  select au.id,au.email,au.full_name,sd.app_state
  from public.app_users au left join public.school_data sd on sd.user_id=au.id
  where not exists (select 1 from public.school_memberships sm where sm.user_id=au.id)
 loop
  school_name := coalesce(nullif(u.app_state->'school'->>'name',''),u.full_name || ' School');
  school_slug := regexp_replace(lower(school_name),'[^a-z0-9]+','-','g') || '-' || substr(u.id::text,1,8);
  insert into public.schools(name,slug,email,status)
  values (school_name,school_slug,u.email,'active') returning id into new_school_id;
  insert into public.school_memberships(school_id,user_id,role,status,is_primary)
  values (new_school_id,u.id,'school_admin','active',true);
  insert into public.school_subscriptions(school_id,plan,billing_cycle,status)
  values (new_school_id,'trial','free','trial');
  insert into public.school_workspace_data(school_id,app_state)
  values (new_school_id,coalesce(u.app_state,'{}'::jsonb));
 end loop;
end $$;

-- Tenant context for a restricted application database role.
create or replace function public.current_school_id()
returns uuid language sql stable
as $$ select nullif(current_setting('app.school_id',true),'')::uuid $$;

alter table public.school_workspace_data enable row level security;
drop policy if exists school_workspace_isolation on public.school_workspace_data;
create policy school_workspace_isolation on public.school_workspace_data
 using (school_id=public.current_school_id())
 with check (school_id=public.current_school_id());

alter table public.school_audit_log enable row level security;
drop policy if exists school_audit_isolation on public.school_audit_log;
create policy school_audit_isolation on public.school_audit_log
 using (school_id=public.current_school_id())
 with check (school_id=public.current_school_id());

-- Manually designate the first platform owner after verifying their email:
-- update public.app_users set platform_role='super_admin' where email='OWNER_EMAIL';
-- Approve a school only after reviewing its application:
-- update public.schools set status='active' where id='SCHOOL_UUID';
-- update public.school_memberships set status='active' where school_id='SCHOOL_UUID' and role='school_admin';
-- update public.school_applications set status='approved',reviewed_at=now() where school_id='SCHOOL_UUID';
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
-- MaamulTech School Hub advanced features. Run fourth, after hardening.sql. Safe to re-run.

-- Email verification and one-time password reset tokens.
alter table public.app_users add column if not exists email_verified_at timestamptz;
create table if not exists public.saafi_migrations (key text primary key, applied_at timestamptz not null default now());
-- Existing accounts predate email verification, so preserve their access exactly once.
do $$
begin
  if not exists (select 1 from public.saafi_migrations where key='email_verification_backfill_v1') then
    update public.app_users set email_verified_at = created_at where email_verified_at is null;
    insert into public.saafi_migrations(key) values ('email_verification_backfill_v1');
  end if;
end $$;

create table if not exists public.auth_tokens (
  id bigserial primary key,
  user_id uuid not null references public.app_users(id) on delete cascade,
  purpose text not null check (purpose in ('verify_email','reset_password')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists auth_tokens_user_purpose_idx
  on public.auth_tokens(user_id, purpose, created_at desc);

-- Invitations are scoped to a school and one role. A token can only be accepted once.
alter table public.school_invitations add column if not exists accepted_by uuid references public.app_users(id);
alter table public.school_invitations add column if not exists revoked_at timestamptz;
alter table public.school_invitations add column if not exists student_ids jsonb not null default '[]'::jsonb;
alter table public.school_invitations add column if not exists class_ids jsonb not null default '[]'::jsonb;

-- Explicit parent-to-student links. Student records remain in the workspace JSONB for now.
create table if not exists public.school_parent_students (
  school_id uuid not null references public.schools(id) on delete cascade,
  parent_user_id uuid not null references public.app_users(id) on delete cascade,
  student_id text not null,
  created_at timestamptz not null default now(),
  primary key (school_id,parent_user_id,student_id)
);
create index if not exists school_parent_students_parent_idx
  on public.school_parent_students(school_id,parent_user_id);

create table if not exists public.school_teacher_classes (
  school_id uuid not null references public.schools(id) on delete cascade,
  teacher_user_id uuid not null references public.app_users(id) on delete cascade,
  class_id text not null,
  created_at timestamptz not null default now(),
  primary key (school_id,teacher_user_id,class_id)
);
create index if not exists school_teacher_classes_teacher_idx
  on public.school_teacher_classes(school_id,teacher_user_id);

-- Normalized invoice/payment records. The JSON payload preserves every current UI field.
create table if not exists public.school_invoices (
  school_id uuid not null references public.schools(id) on delete cascade,
  id text not null,
  invoice_number text not null,
  student_id text not null,
  invoice_date date,
  total numeric(14,2) not null default 0,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (school_id, id),
  unique (school_id, invoice_number)
);
create index if not exists school_invoices_student_idx
  on public.school_invoices(school_id, student_id, invoice_date desc);

create table if not exists public.school_payments (
  school_id uuid not null references public.schools(id) on delete cascade,
  id text not null,
  payment_number text not null,
  invoice_id text not null,
  amount numeric(14,2) not null check (amount >= 0),
  payment_date date,
  method text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key (school_id, id),
  unique (school_id, payment_number),
  foreign key (school_id, invoice_id) references public.school_invoices(school_id, id)
    on delete cascade deferrable initially deferred
);
create index if not exists school_payments_invoice_idx
  on public.school_payments(school_id, invoice_id, payment_date desc);

-- One-time migration of existing JSONB workspace data into normalized tables.
-- hardening.sql forces RLS on the workspace table; temporarily remove FORCE so
-- the trusted schema owner can backfill every tenant, then restore it immediately.
begin;
alter table public.school_workspace_data no force row level security;
do $$
declare r record; inv jsonb; pay jsonb; lines jsonb; total_value numeric; subtotal_value numeric; tax_value numeric;
begin
  for r in select school_id, app_state from public.school_workspace_data loop
    for inv in select value from jsonb_array_elements(coalesce(r.app_state->'invoices','[]'::jsonb)) loop
      lines := coalesce(inv->'lines','[]'::jsonb);
      select round(coalesce(sum(round((coalesce(x->>'quantity','0'))::numeric *
          (coalesce(x->>'unitPrice','0'))::numeric,2)),0),2),
        round(coalesce(sum(round(round((coalesce(x->>'quantity','0'))::numeric *
          (coalesce(x->>'unitPrice','0'))::numeric,2) * coalesce(x->>'taxPct','0')::numeric / 100,2)),0),2)
        into subtotal_value,tax_value from jsonb_array_elements(lines) x;
      total_value := round(greatest(0, subtotal_value - coalesce((inv->>'discount')::numeric,0) + tax_value),2);
      insert into public.school_invoices(school_id,id,invoice_number,student_id,invoice_date,total,payload)
      values (r.school_id, inv->>'id', coalesce(nullif(inv->>'number',''),inv->>'id'),
        coalesce(inv->>'studentId',''), nullif(inv->>'date','')::date, total_value, inv)
      on conflict (school_id,id) do update set payload=excluded.payload,
        invoice_number=excluded.invoice_number, student_id=excluded.student_id,
        invoice_date=excluded.invoice_date, total=excluded.total, updated_at=now();
    end loop;
    for pay in select value from jsonb_array_elements(coalesce(r.app_state->'payments','[]'::jsonb)) loop
      insert into public.school_payments(school_id,id,payment_number,invoice_id,amount,payment_date,method,payload)
      values (r.school_id,pay->>'id',coalesce(nullif(pay->>'number',''),pay->>'id'),
        pay->>'invoiceId',coalesce((pay->>'amount')::numeric,0),nullif(pay->>'date','')::date,
        coalesce(pay->>'method','Cash'),pay)
      on conflict (school_id,id) do update set payload=excluded.payload,
        payment_number=excluded.payment_number, invoice_id=excluded.invoice_id,
        amount=excluded.amount, payment_date=excluded.payment_date, method=excluded.method;
    end loop;
  end loop;
end $$;
alter table public.school_workspace_data force row level security;
commit;

alter table public.school_invoices enable row level security;
drop policy if exists school_invoices_isolation on public.school_invoices;
create policy school_invoices_isolation on public.school_invoices
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
alter table public.school_payments enable row level security;
drop policy if exists school_payments_isolation on public.school_payments;
create policy school_payments_isolation on public.school_payments
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
alter table public.school_invoices force row level security;
alter table public.school_payments force row level security;
alter table public.school_parent_students enable row level security;
drop policy if exists school_parent_students_isolation on public.school_parent_students;
create policy school_parent_students_isolation on public.school_parent_students
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
alter table public.school_parent_students force row level security;
alter table public.school_teacher_classes enable row level security;
drop policy if exists school_teacher_classes_isolation on public.school_teacher_classes;
create policy school_teacher_classes_isolation on public.school_teacher_classes
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
alter table public.school_teacher_classes force row level security;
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
-- MaamulTech Phase 7 migration.
-- Run AFTER student_subscriptions.sql, once, in the Neon SQL Editor (or psql):
--   psql "$DATABASE_URL" -f database/phase7.sql
-- Safe to run twice: every statement is IF NOT EXISTS / guarded.

-- ---------------------------------------------------------------------------
-- 1. Username login (item 14a): login is username + password only.
--    Email is still collected at first school registration, but sign-in no
--    longer uses it. Existing users get a username from their email
--    local-part (the part before @), made unique with a -2, -3 suffix.
-- ---------------------------------------------------------------------------
alter table app_users add column if not exists username text;

update app_users u
   set username = sub.username
  from (
    select id,
           case when rn = 1 then base else base || '-' || rn end as username
      from (
        select id,
               row_number() over (partition by base order by created_at, id) as rn,
               base
          from (
            select id, created_at,
                   coalesce(
                     nullif(regexp_replace(lower(split_part(email, '@', 1)), '[^a-z0-9._-]', '', 'g'), ''),
                     'user'
                   ) as base
              from app_users
             where username is null or username = ''
          ) b
      ) r
  ) sub
 where u.id = sub.id;

create unique index if not exists app_users_username_unique
  on app_users (lower(username));

-- ---------------------------------------------------------------------------
-- 2. School lock (item 14b): a locked school's users cannot sign in until
--    the super admin unlocks it again. Separate from status (pending/active/
--    suspended), which is about approval and subscription.
-- ---------------------------------------------------------------------------
alter table schools add column if not exists is_locked boolean not null default false;

-- ---------------------------------------------------------------------------
-- 3. Real file uploads (item 6): metadata for files stored on the server disk
--    under UPLOADS_DIR. The file bytes are NOT in the database and NOT in the
--    synced school JSON — only this row describes them. `stored_name` is the
--    random file name on disk inside the school's folder; `name` is the
--    original name shown to the user.
-- ---------------------------------------------------------------------------
create table if not exists uploaded_files (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  name text not null,
  mime text not null default 'application/octet-stream',
  size bigint not null default 0,
  category text not null default 'Documents',
  student_id text,
  uploaded_by text not null default '',
  stored_name text not null,
  created_at timestamptz not null default now()
);

create index if not exists uploaded_files_school_idx
  on uploaded_files (school_id, created_at desc);
create index if not exists uploaded_files_student_idx
  on uploaded_files (school_id, student_id);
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
-- MaamulTech Phase 13 migration.
-- Run AFTER phase8.sql, once, in the Neon SQL Editor (or psql):
--   psql "$DATABASE_URL" -f database/phase13.sql
-- Safe to run twice: every statement is IF NOT EXISTS / guarded.
--
-- Automatic SMS (textbee gateway): the outbox the server worker drains.
-- One row per message. The dedupe key makes every trigger idempotent:
-- re-saving attendance, re-running a batch or re-running the monthly
-- invoice job can never queue the same message twice for the same
-- student + event (INSERT ... ON CONFLICT DO NOTHING).
-- Rows are per-school (school_id); a school's rows never leak to
-- another school because every query filters on school_id.

create table if not exists message_queue (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references schools(id) on delete cascade,
  -- absence | exam_result | invoice_reminder | test
  kind text not null,
  -- pending | sending | sent | failed. "sending" is transient: the worker
  -- claims a row while it calls the gateway; a row stuck in "sending"
  -- for more than 10 minutes is treated as pending again.
  status text not null default 'pending',
  recipient_phone text not null,
  message text not null,
  -- Which gateway accepted the row: "textbee" (automatic) or "manual"
  -- (the existing wa.me queue — manual rows are never inserted here).
  provider text not null default 'textbee',
  -- textbee device id to send from (null = the account's default device).
  device_id text,
  -- Idempotency key, e.g. absence:<studentId>:2026-11-23,
  -- exam_result:<studentId>:single:<examId>,
  -- invoice_reminder:<studentId>:2026-11.
  dedupe_key text not null,
  student_id text,
  invoice_id text,
  -- Invoice reminders only: the YYYY-MM the reminder is for.
  month text,
  attempts int not null default 0,
  last_error text,
  -- textbee smsBatchId, so delivery can be followed up in textbee.
  external_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  next_attempt_at timestamptz
);

-- One message per student + event, per school.
create unique index if not exists message_queue_dedupe_idx
  on message_queue (school_id, dedupe_key);

-- What the worker drains: pending rows, oldest first.
create index if not exists message_queue_pending_idx
  on message_queue (status, created_at)
  where status in ('pending', 'sending');

-- Per-school history (Settings shows counts + recent failures).
create index if not exists message_queue_school_idx
  on message_queue (school_id, created_at desc);
-- Phase 15: Meta WhatsApp Cloud API (inbound parent replies only).
-- Run once after multi_school.sql and hardening.sql. Safe to run repeatedly.
-- Adapted from the ChatGPT "phase14_whatsapp_free.sql" (renamed to avoid
-- confusion with Phase 14 Backup & Restore, which this does not touch).
-- No message body or parent phone number is stored in these usage tables.
-- Phase 13 textbee SMS is NOT removed by this migration.

create table if not exists public.whatsapp_service_usage (
  phone_number_id text not null,
  month_start date not null,
  sent_count integer not null default 0 check (sent_count >= 0 and sent_count <= 1000),
  updated_at timestamptz not null default now(),
  primary key (phone_number_id, month_start)
);

create table if not exists public.whatsapp_inbound_messages (
  provider_message_id text primary key,
  received_at timestamptz not null default now()
);

create index if not exists whatsapp_inbound_messages_received_idx
  on public.whatsapp_inbound_messages (received_at desc);
-- Phase 18 (2026-11-27): invitation-only onboarding.
-- Public signup is closed (SIGNUP_ENABLED, default off). New schools and
-- staff join through a single-use invitation link. Only the SHA-256 hash
-- of the token is stored — the raw token is shown once, when the link is
-- created, and shared by the administrator (e.g. WhatsApp). No email is
-- sent: Resend test mode only delivers to one address.
-- school_id is NULL for a new-school invite (the school is created when the
-- invite is accepted); school_name carries the new school's name.
-- Invites expire after 7 days and can be used exactly once.
create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  email text not null,
  role text not null check (role in ('school_admin', 'teacher', 'cashier')),
  school_id uuid references public.schools(id) on delete cascade,
  school_name text,
  invited_by uuid not null references public.app_users(id),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  check (school_id is not null or school_name is not null)
);
create index if not exists invitations_token_idx on public.invitations(token_hash);
create index if not exists invitations_school_idx on public.invitations(school_id);
create index if not exists invitations_email_idx on public.invitations(email);
