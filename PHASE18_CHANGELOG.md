# MaamulTech — Phase 18: Public signup closed, invitation-only onboarding

## What changed

Public self-service signup is CLOSED. Anybody could create a free school
account from the public link without paying — now only the login page is
left, and new schools and staff join through a single-use invitation link
that an administrator shares manually.

### 1. Public signup closed (env flag, default OFF)

- `SIGNUP_ENABLED` in `.env` (documented in `.env.example`, commented out).
  Default is OFF. Set `SIGNUP_ENABLED=true` only to re-open self-service
  registration, e.g. for a launch window.
- While OFF: the signup form is hidden on the login page (the page shows
  "New school accounts are created by the MaamulTech administrator." instead),
  and the server rejects every signup attempt before any database work
  (`postgresSignUp` throws "Registration is closed…").
- Login is unchanged: username + password only. All existing accounts keep
  working.

### 2. Invitation system (new)

- New migration `database/phase18_invites.sql` — creates the `invitations`
  table: `id, token_hash, email, role, school_id, school_name, invited_by,
  expires_at, used_at, created_at`. Only the SHA-256 hash of the token is
  stored — the raw token is shown once, when the link is created. **Run
  this file on the Neon database** (SQL Editor, one file at a time, as with
  the earlier migrations). It is also appended to
  `database/all-migrations-neon.sql`.
- Link format: `{APP_URL}/invite/<token>` (built from `APP_URL`, like the
  existing invitation links).
- **Who can invite whom:**
  - Platform super-admin (on `/admin`, "Invite a new school"): invites a
    NEW SCHOOL admin. The invite carries the new school's name; accepting
    it creates the school (status `active`, trial subscription) + the admin
    user (`email_verified_at = now()`, membership `school_admin` `active`),
    exactly like signup used to.
  - School admin (on `/users`, "Invite staff"): invites a Teacher or a
    Cashier into their own school. Staff limits are enforced exactly like
    the existing invitation flow.
- **Accepting (`/invite/<token>`):** the invited email is shown locked; the
  person enters their full name (new accounts) + password (at least 8
  characters; an existing account must enter its current password). Accept
  creates the user (username = email local part, as everywhere else),
  assigns the invited role + active membership, and marks the token used —
  all in one transaction, so a link can never be accepted twice. Then the
  user signs in on the login page with their new username (pre-filled).
- **Single-use, 7-day expiry.** Invalid, already-used, or expired links
  show "This invitation link is no longer valid."
- **No email is sent.** Resend test mode only delivers to one address, so
  the administrator copies the link from the page and shares it manually
  (e.g. WhatsApp). The link is shown only once — only its hash is stored,
  so a lost link cannot be shown again. Cancel a pending invite from the
  same card (admin page / users page) and create a fresh one.
- The older invitation system (`school_invitations`, `/accept-invitation`)
  is untouched and still works for the invites it already handled.

### 3. Role-based login views — verified, no holes found

A teacher account was created through an invite, signed in, and its
workspace load was checked against a real database:

- A teacher receives ONLY their linked classes' students, attendance,
  exams, timetable, subjects, assignments and fellow teachers of their
  classes. **No invoices, no payments, no bank accounts, no accounting,
  no payroll, no suppliers, no services** — the server projects the
  workspace per role before sending it, so finance data never reaches a
  teacher's browser (not just hidden in the menu).
- A teacher opening a finance route is sent back to the dashboard by the
  school layout, and a direct save that tries to change invoices/payments
  is ignored by the server (the stored finance data stays untouched).
- The dashboard AI Report for a teacher therefore has no finance in it.
- Nothing was changed here: the gating was already correct (Phase 8/11).

### 4. Admin fallback (script)

If the invite UI ever has an issue, the super-admin can still onboard a
school from the terminal (same behaviour as signup: user + active school
+ active `school_admin` membership, prints the login username):

```
node --env-file=.env scripts/admin.mjs create-school <email> <full-name> <school-name> [password]
```

Against the live database use a separate `.env.neon` file (never overwrite
the local `.env`):
```
node --env-file=.env.neon scripts/admin.mjs create-school admin@school.so "Axmed Cali" "Al-Nuur Secondary School"
```

## Install

Fresh folder → copy your `.env` into it → install → run → push:

```
cd saafi-school-hub-postgresql
npx -y npm@11 install
npm run dev
```

Then `git add -A` / `git commit -m "MaamulTech Phase 18 - no public signup, invitations"` /
`git push` — Railway redeploys, and from then on public signup is closed on
the live link (`maamultech.com`) and invitation links work there. Also run
`database/phase18_invites.sql` on the Neon database before (or right after)
the deploy, or the invite pages will error.

## Tests

- New `src/test/invitations.test.ts` (9 tests, no database): invite
  creation/listing/revocation need a session; empty tokens and invalid
  input fail before any database call.
- New tests in `src/test/server-integration.test.ts` (4 tests, real
  PostgreSQL): super-admin new-school invite end-to-end (create → preview
  → accept creates school + user + trial subscription → single-use →
  new admin signs in); school-admin teacher invite + teacher workspace has
  no finance data + teacher cannot invite or change finance; expired and
  cancelled invites are dead and a cancelled one can be re-created;
  public signup stays closed unless `SIGNUP_ENABLED` is set.
- Existing signup tests were adapted to the flag (they set
  `SIGNUP_ENABLED=true`); the WhatsApp webhook suite sets it too.
- Full suite, typecheck and build pass (see the delivery report for the
  exact counts). One pre-existing failure remains, unrelated to Phase 18:
  the Phase 14 backup-list test — `postgresListBackups` queries the backups
  table without setting the RLS school context, so under forced RLS it
  always returns an empty list. It was failing before Phase 18 (masked
  locally when the app runs as the postgres superuser, which bypasses RLS).
  Fix (one line, not done here — out of scope): run that list query inside
  `withSchool(user.school_id, …)` like `postgresCreateBackup` already does.

## Notes / limits

- Invite links are bearer links: anyone holding one can use it before it
  expires, but only for the invited email address, once, within 7 days.
- A teacher invite does not link classes — the teacher sees no students
  until the school admin links their classes (Settings → Invitations, the
  existing flow, or the Teachers page).
- The PWA (Phase 17) is untouched: manifest, service worker and icons are
  unchanged.
