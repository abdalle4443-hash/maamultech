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
