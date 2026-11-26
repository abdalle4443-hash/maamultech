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
