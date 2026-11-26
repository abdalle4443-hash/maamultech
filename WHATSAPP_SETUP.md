# MaamulTech — WhatsApp Cloud API (Phase 15, inbound replies only)

This integration is deliberately restricted to Meta's first **1,000 delivered
service replies per WhatsApp Business phone number per month**. It stops
before the free allowance is exceeded. It does not send Utility, Marketing,
Authentication, or other paid templates.

## Two channels, side by side

- **Outbound alerts stay on automatic SMS (Phase 13, textbee):** absence,
  exam results and invoice reminders the school sends, up to 50/day and
  300/month free per school. That channel works on localhost and is NOT
  removed by this phase.
- **WhatsApp (this phase) is inbound-only:** a parent messages the school's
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

## Important free-tier boundary

The school cannot initiate an absence alert or a monthly invoice reminder
over WhatsApp in this free-only mode. Those messages require a
business-initiated template and are outside the 1,000 free service-reply
allowance — that is what the textbee SMS channel is for. The 1,000/month
WhatsApp counter is **shared by all schools** on the single configured
WhatsApp Business number. Once it is used up in the current Mogadishu
calendar month, further replies are skipped until the next month.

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
month, further replies are skipped until the next month. No payment method
or paid fallback is called by this application.

## Known limitation

The parent lookup reads each school's state inside a transaction with
`set_config('app.school_id', ...)` (the `withSchool` pattern), so it works
even when row-level security is forced on `school_workspace_data`. Note
the Phase 13 SMS worker's monthly invoice-reminder check still uses the
older bare cross-school read — a separate follow-up, not changed here.
