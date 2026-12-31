-- Phase 20 (2026-12-31): mobile-money SMS reconciliation.
-- The school's Zaad/eDahab/EVC number receives fees; operator SMS pasted by
-- the admin are parsed and matched to open invoices (mobile-money.ts).
-- Exact unambiguous matches create a normal workspace Payment; ambiguous
-- ones wait in needs_confirm. The server also creates this table lazily
-- (ensurePhase20Tables in backend.server.ts), so deploying the code before
-- running this file is safe; run it anyway for schema parity.
create extension if not exists pgcrypto;

create table if not exists public.school_mobile_money_txns (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  provider text not null default 'unknown'
    check (provider in ('zaad','edahab','evc','unknown')),
  direction text not null default 'unknown'
    check (direction in ('in','out','unknown')),
  amount numeric,
  currency text not null default 'USD' check (currency in ('USD','SLSH')),
  -- Balance of the school number after the transaction, from the SMS.
  balance_after numeric,
  counterparty_phone text,
  counterparty_name text not null default '',
  reference text not null default '',
  invoice_ref text not null default '',
  txn_date date,
  raw_text text not null,
  -- provider+reference, or a hash of the SMS: re-pasting never double-counts.
  dedupe_key text not null,
  status text not null default 'unmatched'
    check (status in ('matched','needs_confirm','unmatched','ignored')),
  match_reason text not null default '',
  candidates jsonb not null default '[]'::jsonb,
  -- Workspace ids (invoices/payments live in the JSONB workspace).
  matched_invoice_id text,
  matched_student_id text,
  payment_id text,
  imported_by uuid references public.app_users(id) on delete set null,
  confirmed_by uuid references public.app_users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (school_id, dedupe_key)
);
create index if not exists school_mobile_money_school_idx
  on public.school_mobile_money_txns(school_id, status, created_at desc);

alter table public.school_mobile_money_txns enable row level security;
drop policy if exists school_mobile_money_isolation on public.school_mobile_money_txns;
create policy school_mobile_money_isolation on public.school_mobile_money_txns
  using (school_id = public.current_school_id())
  with check (school_id = public.current_school_id());
