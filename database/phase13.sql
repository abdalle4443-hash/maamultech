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
