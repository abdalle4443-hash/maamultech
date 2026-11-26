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
