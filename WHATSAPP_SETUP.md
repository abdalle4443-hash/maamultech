# MaamulTech — WhatsApp Cloud API (inbound replies + absence template)

Inbound replies are deliberately restricted to Meta's first **1,000 delivered
service replies per WhatsApp Business phone number per month**. It stops
before the free allowance is exceeded.

Outbound, exactly ONE paid template is wired: the approved Utility template
**`maqnaansho_arday`** (English) for absence alerts —
"Assalamu alaikum {{1}}. Ardayga {{2}} maanta dugsiga waa ka maqan yahay.
Fadlan xafiiska dugsiga la soo xiriir." ({{1}} parent, {{2}} student).
No Marketing/Authentication templates, and the invoice/homework/exam
templates are NOT wired yet — those flows stay manual/textbee.

## Two channels, side by side

- **Outbound alerts:** automatic SMS (Phase 13, textbee) for absence, exam
  results and invoice reminders, up to 50/day and 300/month free per
  school — OR, per school, the WhatsApp absence template (below). The
  SMS channel works on localhost and is NOT removed.
- **WhatsApp inbound:** a parent messages the school's
  connected WhatsApp Business number first. MaamulTech replies inside the
  resulting customer-service window:
  - `XAADIRIS` — today's attendance for the student linked to the sender's
    phone number.
  - `LACAG` — the outstanding fee balance for that student.
  - Any other text — explains the two commands.

If the same parent phone is linked to more than one child, the parent can
include the child's full name or admission number. If the number is linked
to more than one school, the parent must include the school name. Unknown
numbers receive a generic response and no student information is disclosed.

## Absence template (business-initiated, paid)

How a school turns it on — both steps, per school, admin only:

1. Server env has `WHATSAPP_ACCESS_TOKEN` + `WHATSAPP_PHONE_NUMBER_ID`
   (Settings shows "WhatsApp server: configured ✓").
2. Settings → Automatic SMS → provider **"Automatic WhatsApp (absence
   only)"**, with **Absence messages** ticked.

The default provider is still **Manual** — nothing sends by itself until
an admin opts a school in. Saving attendance then queues one
`message_queue` row per absent guardian (provider `whatsapp_template`),
deduped by student + date — the same dedupe key as SMS absence, so
re-saving attendance or switching channel the same day never
double-notifies. The worker sends the template via the Graph API and
stores Meta's message id as `external_id`.

Costs/limits: each absence template is a paid Utility conversation
(billed by Meta to the linked payment method), outside the 1,000 free
service replies. New numbers are limited to **250 business-initiated
conversations per 24h** until Meta raises the tier; rate-limit responses
push rows to the next day instead of dropping them. An ambiguous network
failure is not retried (Meta has no idempotency key — a retry could send
and bill a duplicate); the row fails with an "outcome unknown" error.

## Important free-tier boundary

The 1,000/month free service-reply counter is **shared by all schools**
on the single configured WhatsApp Business number. Once it is used up in
the current Mogadishu calendar month, further replies are skipped until
the next month. Absence templates do not use this counter.

## Why WhatsApp replies do not work on localhost

Meta must be able to reach the server at a public HTTPS address to deliver
webhooks. Until the app is deployed on a public domain, the webhook is
dormant: it answers 403 (GET verification) / 401 (POST) and sends nothing.
SMS (Phase 13) is the channel that works on localhost today.

## Meta setup

1. Create or use a Meta Business account and a Meta Developer app with the
   WhatsApp product enabled.
2. Add/verify a WhatsApp Business phone number in WhatsApp Manager. This is
   the shared sender number for schools using this MaamulTech installation.
3. Create a permanent System User access token with the WhatsApp Business
   Messaging permissions required by Meta (`whatsapp_business_messaging`
   and `whatsapp_business_management`). Keep it private — never paste it
   in chat.
4. Copy the **Phone Number ID** from the WhatsApp API setup page, not the
   visible phone number.
5. Copy the Meta App Secret from App Settings → Basic.
6. Choose a long random webhook verification token. It is your own secret
   string; it is not the Meta access token.

## Server environment

Set these on the Node.js host (not in browser variables and not in each
school's settings):

```dotenv
WHATSAPP_ACCESS_TOKEN=your_permanent_system_user_access_token
WHATSAPP_PHONE_NUMBER_ID=your_meta_phone_number_id
WHATSAPP_VERIFY_TOKEN=your_long_random_webhook_verify_token
WHATSAPP_APP_SECRET=your_meta_app_secret
WHATSAPP_GRAPH_API_VERSION=v24.0
```

`DATABASE_URL`, `DATABASE_SSL`, and optional `DATABASE_CA` must already be
configured for the school database. Restart/redeploy the server after
adding the environment variables.

## Database migration

Run this SQL once against the same PostgreSQL database used by MaamulTech
(after `database/phase13.sql` if that was not run yet):

```bash
psql "$DATABASE_URL" -f database/phase15_whatsapp.sql
```

The migration creates a monthly counter and a webhook de-duplication table.
It does not modify `school_workspace_data`, student records, Phase 13 SMS
tables, or Backup & Restore data.

## Meta webhook configuration

1. Set the callback URL to `https://YOUR_PUBLIC_DOMAIN/api/whatsapp/webhook`.
2. Enter the exact same value as `WHATSAPP_VERIFY_TOKEN` in Meta's Verify
   Token field.
3. Complete webhook verification.
4. Subscribe the WhatsApp webhook to the `messages` field.
5. Confirm the configured Meta Phone Number ID equals
   `WHATSAPP_PHONE_NUMBER_ID` in the server environment.

The server verifies every POST using `X-Hub-Signature-256` and
`WHATSAPP_APP_SECRET`. It ignores events for other phone-number IDs.

## Test

1. Make sure the parent's WhatsApp number is saved in the student's
   **Phone** field. Somali formats such as `061...`, `61...`, and
   `+25261...` are normalized for matching.
2. From that parent's WhatsApp account, send `XAADIRIS` to the connected
   business number.
3. Send `LACAG` to request the outstanding balance.
4. Check the server logs and the `whatsapp_service_usage` table if a
   response does not arrive.

The free reply counter is shared across all schools on this single
configured WhatsApp Business number. It reserves a slot before sending.
An explicit Meta API rejection releases that slot; an ambiguous network
timeout keeps the slot reserved conservatively so the free limit cannot be
exceeded. Once 1,000 replies are used in the current Mogadishu calendar
month, further replies are skipped until the next month.

## Known limitation

The parent lookup reads each school's state inside a transaction with
`set_config('app.school_id', ...)` (the `withSchool` pattern), so it works
even when row-level security is forced on `school_workspace_data`. Note
the Phase 13 SMS worker's monthly invoice-reminder check still uses the
older bare cross-school read — a separate follow-up, not changed here.
