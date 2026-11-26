# MaamulTech multi-school rollout (PostgreSQL)

This package uses a direct PostgreSQL connection from the TanStack Start server.
It does **not** use Supabase Auth or a browser-side database key.

## What changed in this revision

- Added `database/multi_school.sql`, an additive migration for schools, memberships,
  school applications, invitations, subscription records, audit events and one
  tenant-scoped workspace JSON document per school.
- Existing accounts and their `school_data` records are backfilled into a school
  with an active `school_admin` membership. The original table is retained as a
  rollback copy.
- New public sign-ups create a school application and a pending school-admin
  membership. They cannot sign in until the application is approved.
- Login sessions carry the selected school ID, school name and membership role.
- New school owners verify their email through Resend before they can sign in; school approval remains a separate Super Admin decision.
- The Super Admin page lists all schools, shows active member/student totals, supports suspending/reactivating approved schools, and manages each school subscription (plan, status, billing cycle, amount, currency, end date and account limits). Subscription changes are recorded in a history table and audit log.
- School administrators can invite teachers, cashiers, parents and students. Teachers are linked to selected classes; parents are linked to selected students; each student login is linked to exactly one student record. Server-side workspace projections restrict each role to its permitted records.
- Password reset uses short-lived, single-use email tokens. Invitation tokens are single-use and expire after seven days. Existing accounts can accept invitations with their current password; new invitees can create accounts during acceptance.
- Invoices and payments are backfilled into separate tenant-scoped PostgreSQL tables and mirrored transactionally when the workspace saves.
- School workspace saves/loads now use `school_workspace_data.school_id`.
- Browser cache keys are namespaced by school ID to avoid mixing unrelated
  school workspaces on the same browser.
- Demo data now contains 300 fictional students across 12 classes, 300 sample
  invoices, attendance for a full class, sample exams, staff, books/loans,
  bank accounts/transactions, suppliers, stock, assets and messages.
- The Add student button now explains why registration cannot proceed when no
  class exists.

## Setup order

1. Create a PostgreSQL database and a dedicated database user for the application.
2. Copy `.env.example` to `.env` and set `DATABASE_URL` and `DATABASE_SSL`.
   Keep this value server-side; never rename it to a `VITE_` variable.
3. Run `database/schema.sql` once.
4. Run `database/multi_school.sql` once, after the original schema.
5. Run `database/hardening.sql` after `database/multi_school.sql`.
6. Run `database/advanced_features.sql` after `database/hardening.sql`.
7. Run `database/student_subscriptions.sql` after `database/advanced_features.sql` to enable student logins, subscription management/history, and student/staff limits.
8. Configure `RESEND_API_KEY`, `EMAIL_FROM` and `APP_URL` in `.env`. During Resend test mode, email can only be delivered to the Resend account's verified recipient until you verify your own domain.
9. Designate the first platform owner after verifying their email:

   ```sql
   update public.app_users
      set platform_role = 'super_admin'
    where email = 'owner@example.com';
   ```

10. Start the app with `npm install` and `npm run dev`.

## Approving a school

A new school application is pending by default. A trusted platform operator
reviews it, then runs the following statements using the actual school UUID:

```sql
update public.schools
   set status = 'active', updated_at = now()
 where id = 'SCHOOL_UUID';

update public.school_memberships
   set status = 'active'
 where school_id = 'SCHOOL_UUID' and role = 'school_admin';

update public.school_applications
   set status = 'approved', reviewed_at = now()
 where school_id = 'SCHOOL_UUID';
```

Find pending applications with:

```sql
select a.id as application_id, a.status, a.created_at,
       s.id as school_id, s.name as school_name, s.email,
       u.full_name as applicant_name, u.email as applicant_email
  from public.school_applications a
  join public.schools s on s.id = a.school_id
  join public.app_users u on u.id = a.requested_by
 where a.status = 'pending'
 order by a.created_at;
```

## Important production-readiness note

The current implementation completes the core multi-school onboarding, Super Admin school directory, staff and parent invitation flow with class/student scoping, email verification/password reset, server-side role-based data projection, and normalized invoice/payment persistence. Before onboarding a large number of real schools, still finish and test:

- Actual school subscription payment collection, invoicing and automated renewal (the current increment manages plan metadata and limits but does not process money).
- Full integration of student account identity with a normalized student registry; student records remain in the workspace JSONB document.
- Route-level UI restrictions for every module, in addition to the server-side workspace data projection.
- Tenant-isolation tests covering read, insert, update, delete and export paths.
- A restricted PostgreSQL runtime role (not the database owner) before relying on RLS as a production security boundary.
- Production email delivery from a verified domain, backups, monitoring and deployment-specific rate limits.

Most operational modules still keep their UI-compatible workspace snapshot in JSONB. Invoices and payments now also have normalized tenant-scoped tables; additional modules can be normalized progressively as reporting needs grow.

## Demo data

Use Settings → Demo data → Load sample data to load the fictional 300-student
dataset into the currently signed-in school's workspace. Do not use demo
records as real student or financial information.

## Hardening migration (required)

Run `database/hardening.sql` after `schema.sql` and `multi_school.sql`. It adds the
workspace `version` column (safe concurrent saving), rolling backups, and the login-attempt
log. Then run `database/advanced_features.sql` to add email tokens, invitations and the
normalized invoice/payment tables. Finally run `database/student_subscriptions.sql` to add student account links, subscription change history, and plan limits. The application sets `app.school_id` inside a
transaction for every school query. Schedule the housekeeping statements at the end of
that file (expired sessions, old login attempts).

Approving schools: make an account a platform administrator with
`npm run admin -- make-super-admin <email>`, then sign in and use `/admin`. The same
approval is available from the command line (`npm run admin -- pending`, `approve`).
