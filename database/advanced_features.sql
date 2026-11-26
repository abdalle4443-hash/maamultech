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
