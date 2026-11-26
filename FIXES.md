# What was fixed (review of the original generated version)

## Data loss / sync

- **Two devices overwrote each other** ("last write wins"). Saves now carry the server version; on a conflict the server refuses and the browser **merges** the two sets of changes (`src/lib/sync.ts`) and saves again. Numbers issued twice at the same time are renumbered.
- **Silent save failures.** A header badge shows Saved / Saving / Unsaved / Not saved; failed saves are retried with back-off; closing the tab with unsaved changes warns.
- **Reload overwrote local edits / network blip logged you out and wiped the cache.** Local data is only replaced by the server copy when nothing is unsaved; unsaved edits are merged after a reload or a new sign-in; only a real "session ended" error signs you out (data kept on the device).
- **`signOut` crashed** (`DATA_KEY` did not exist). Fixed; sign-out now saves first and asks before discarding unsaved changes.
- **Server keeps rolling backups** (hourly, and always before a large deletion) and an audit log of every save.

## Roles and security

- The server enforces role-specific workspace access: school admin has full access; cashiers receive student and finance data and can edit invoices/payments; teachers receive only assigned classes and can edit their attendance/exams; parents receive only selected children and are read-only; student role receives a read-only projection for exactly one linked student.
- Login/sign-up **rate limiting**; unknown-email logins take as long as wrong-password logins; expired sessions are cleaned up.
- **Change password** in Settings (signs out other devices); operator `reset-password` command for forgotten passwords.
- **School approval and directory** UI at `/admin` (platform administrators), including school/member/student totals, suspend/reactivate actions and subscription plan/status/limit management with an audit history, plus a CLI.
- Database TLS is **verified by default** (`DATABASE_SSL`, `DATABASE_CA`).
- **Row-level security now actually applies** (`FORCE`, and `app.school_id` is set per transaction).
- "Clear all data / load demo data" is school-admin only.

## Email, invitations and parent/teacher access

- Resend email delivery is configured through server-only `RESEND_API_KEY`, `EMAIL_FROM` and `APP_URL` environment variables.
- New school-owner registrations receive a 24-hour, single-use email-verification link; unverified owners cannot sign in or be approved.
- Password reset uses a one-hour, single-use token and revokes existing sessions after a successful reset.
- School administrators can invite teachers, cashiers, parents and students. Teacher invitations are linked to selected classes; parent invitations are linked to selected students; student invitations are linked to exactly one student record. New invitees can create accounts from the invitation link; existing accounts can authenticate with their current password.
- Parent portal `/application` is read-only and receives only linked student records, attendance, exam marks, invoices and payments. Student portal `/dashboard` is read-only and receives only the linked student profile, attendance, exam results and fee records; guardian contact details are removed.
- Teacher and cashier workspace data is filtered server-side; write permissions are checked and scoped before saving.
- If Resend test mode cannot deliver to an invitee, the school administrator can copy the generated invitation link from Settings.

## Accounting and records

- **Invoice / payment / PO / admission numbers are never reused** after a delete.
- **Ledger and profit & loss no longer count the same money twice** (a payment and the deposit of it; a salary and the withdrawal that paid it). Withdrawals count as an expense only when marked.
- **Edit** invoices, payments and staff; **delete** bank transactions (never leaving a negative balance).
- Invoices and payments are backfilled into `school_invoices` and `school_payments`, then mirrored transactionally on each workspace save. The JSONB workspace remains the compatibility source for the existing UI.
- Batch invoices skip students already invoiced for that service this month; the class/service pickers are correct even when data loads late.
- Deleting a class is blocked while attendance exists; deleting staff with salary records is blocked; saving exam marks keeps marks of students who moved class.

## Quality

- The previous project baseline included TypeScript, ESLint and Vitest checks. The current revision's changed TypeScript/TSX files were syntax-transpiled successfully.
- A full `npm run check` / database integration run was not possible in this environment because dependency installation did not complete; run the full checks locally after `npm install` and apply all four SQL migrations.

## Still not done

- School subscription payment collection, invoice generation and automated renewal; current subscription plans/status/limits are managed by Super Admin but no money is collected.
- Student accounts are implemented; broader per-module UI restrictions for school admins are not a substitute for server-side permissions.
- Tenant-isolation and role-scope integration tests against a real PostgreSQL database.
- Production email delivery to arbitrary recipients requires a verified sending domain in Resend; test mode is limited to the account's verified recipient. Automatic SMS is not connected.
- Production deployment, monitoring, backup scheduling and a restricted PostgreSQL runtime role still need to be configured for the hosting environment.

- Added `database/student_subscriptions.sql`: student-account links, tenant RLS, subscription limits, subscription change history, and backfill for schools missing subscription rows. Student/staff limits are enforced when registering students and creating teacher/cashier invitations.
