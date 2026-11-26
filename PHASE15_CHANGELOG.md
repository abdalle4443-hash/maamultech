# Phase 15 — WhatsApp merge (textbee SMS kept + Meta WhatsApp inbound replies)

## What this phase is

A MERGE of two channels, not a replacement. The ChatGPT
"phase14-whatsapp-free" ZIP removed Phase 13 SMS entirely; this phase
corrects that: **Phase 13 textbee SMS stays fully intact** (outbound
absence / exam / invoice alerts, wa.me queue, per-school config, worker,
caps) and the Meta WhatsApp webhook is added as a **second, inbound-only**
channel.

## Included

- Added a Meta WhatsApp webhook at `/api/whatsapp/webhook`
  (`src/lib/whatsapp-webhook.server.ts`, wired first in `src/server.ts`).
- Verifies Meta webhook signatures with `WHATSAPP_APP_SECRET` (HMAC-SHA256,
  timing-safe compare).
- Sends only plain-text service replies after a parent messages the
  connected business number. The school never initiates a WhatsApp message.
- Enforces a hard cap of 1,000 outgoing service replies per configured
  WhatsApp phone-number ID per Mogadishu calendar month (shared by ALL
  schools on the one number; at the cap, replies are silently skipped).
- Supports `XAADIRIS` (today's attendance) and `LACAG` (outstanding fee
  balance), all replies in Somali.
- Matches Somali phone formats (`061...`, `61...`, `+252...`) to student
  guardian phone records; disambiguates several children / several schools
  by name; unknown senders get a generic reply and no student data.
- De-duplicates webhook message IDs; does not store inbound message bodies
  or sender phone numbers in the quota tables. A reserved quota slot is
  released only when Meta explicitly rejects a send; ambiguous network
  failures keep the slot reserved to avoid crossing the free limit.
- FIXED a bug in ChatGPT's lookup: it read `school_workspace_data` without
  a school context, which forced row-level security silently returns
  nothing for — every parent would have got the "not linked" reply. The
  merge lists the schools first and reads each school's state with
  `set_config('app.school_id', ...)` (the `withSchool` pattern).
- New migration `database/phase15_whatsapp.sql` (creates
  `whatsapp_service_usage` + `whatsapp_inbound_messages`; idempotent).
- New docs: `WHATSAPP_SETUP.md` (full checklist) and this changelog.
- New tests: `src/test/whatsapp-webhook.test.ts` (HMAC, phone
  normalisation, XAADIRIS/LACAG replies, 1,000/month cap, unknown sender,
  dedupe — the DB parts are gated on `TEST_DATABASE_URL`, like the other
  server-integration tests).

## Deliberately NOT adopted from the ChatGPT ZIP

- **Phase 13 SMS was NOT removed.** `src/lib/sms.ts`,
  `database/phase13.sql`, `src/test/sms.test.ts`, the SMS worker, the
  per-school textbee config, `SmsSettings`, the wa.me links and SMS
  composer, and the SMS strings all stay exactly as they were.
- **Auto-approve was NOT changed.** New sign-ups keep the Phase 9
  behaviour: school + owner membership `active`, `needsApproval: false`,
  and the `school_applications` row keeps its default status `pending`
  so the admin-review path stays.
- **Backup & Restore (Phase 14) untouched** — `src/lib/backup.ts` is
  byte-identical.

## Deliberate $0 limitation

The app does not send school-initiated absence alerts, invoice reminders,
exam results, or paid WhatsApp templates. Those are not covered by the
free service-reply allowance. Parents must start the WhatsApp
conversation. The shared 1,000/month limit applies to all schools using
the single configured WhatsApp Business phone number.

## Required setup

1. Install like Phase 14 (fresh folder → copy `.env` → `npm install` →
   `npm run dev`). Run `database/phase13.sql` once first if it was never
   run, then run `database/phase15_whatsapp.sql` once.
2. Configure the five `WHATSAPP_*` variables in the server environment
   (see `.env.example`). Without them the webhook is dormant and harmless.
3. Deploy on a public HTTPS domain, then configure Meta's webhook
   callback as `https://YOUR_DOMAIN/api/whatsapp/webhook`, verify it, and
   subscribe to `messages`.
4. Follow `WHATSAPP_SETUP.md` for the full checklist.

Until the deploy happens, WhatsApp replies do nothing (Meta cannot reach
localhost). SMS (Phase 13) is the channel that works on localhost today.
