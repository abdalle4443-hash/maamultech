# MaamulTech School Hub

MaamulTech System School Management is a React + TypeScript school management application. It is designed for mobile and desktop browsers.

## Database and authentication

This version uses a **direct PostgreSQL database**. It does not use Supabase Auth, Supabase REST, Supabase Storage, or Supabase environment keys.

- Email/password accounts are stored in `app_users`.
- Passwords are salted and hashed with Node.js scrypt; plaintext passwords are never stored.
- Login creates a random server-side session represented by an HTTP-only, SameSite=Lax cookie.
- Session token hashes are stored in `app_sessions` and expire after 30 days.
- Each account's school information is stored in its own `school_data` row as JSONB. The server associates that row with the authenticated user; the browser cannot choose another user's ID.
- School data is cached in localStorage for responsiveness and synchronized to PostgreSQL after changes. Every save carries the server version it was based on; if another device saved first, the two sets of changes are **merged** (not overwritten). The header shows Saved / Saving / Unsaved / Not saved, failed saves are retried, and nothing is discarded while changes are unsaved.
- The server enforces role-specific workspace access: school admins manage the full school; teachers see assigned classes and edit attendance/exams; cashiers see student and finance data and edit invoices/payments; parents see only linked children; students see only their own profile, attendance, exams and fees. Parent and student access is read-only.

## PostgreSQL setup

You need Node.js 20+ and a PostgreSQL database (local PostgreSQL or a hosted PostgreSQL provider).

1. Create a PostgreSQL database and keep its connection details private.
2. Run these five files, in order, against that database using pgAdmin, DBeaver, `psql`, or your provider's SQL console: `database/schema.sql`, `database/multi_school.sql`, then `database/hardening.sql` (version numbers for safe saving, backups, login rate limiting, row-level security), then `database/advanced_features.sql` (email verification, password reset, invitations, and normalized invoice/payment records), and finally `database/student_subscriptions.sql` (student accounts, subscription administration/history, and student/staff limits).
3. Copy `.env.example` to `.env` and set `DATABASE_URL` to your PostgreSQL connection string. Keep it server-side; do not rename it to `VITE_DATABASE_URL` and do not publish it.
4. Install dependencies with `npm install`.
5. Add your Resend email settings (`RESEND_API_KEY`, `EMAIL_FROM`, and `APP_URL`) to `.env`. For local testing, `EMAIL_FROM=MaamulTech School Hub <onboarding@resend.dev>` can only deliver to the email address verified in your Resend account until you verify your own domain. In production, verify a sending domain in Resend and set `EMAIL_FROM` to an address on that domain; set `APP_URL` to your deployed HTTPS URL.
6. Start the development server with `npm run dev`.

Example local connection string:

```env
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/saafi_school_hub
DATABASE_SSL=false
```

`DATABASE_SSL` controls TLS to the database:

- `true` (default) encrypts **and verifies** the server certificate. If your provider uses its own certificate authority, put its certificate in `DATABASE_CA` (use `\n` for line breaks).
- `no-verify` encrypts but does not verify the certificate. Weaker (man-in-the-middle is possible); use it only if your provider cannot supply a CA.
- `false` disables TLS. Only for a trusted local database.

Never commit `.env` or share your database password.

## Modules

The dashboard contains 18 modules, including a weekly timetable. Registration, invoicing, payments, attendance, exams, file records, accounting, purchasing, library/assets, HR, banking, batch invoices, application, reports, services, messages, and settings are represented in the app. The weekly timetable is scoped by class, academic year and term; staff attendance is recorded by date.

Payments are records only (Cash / EVC Plus / Zaad / Bank); no real money moves and no payment gateway is connected. File Management stores document records, not uploaded file contents. Messages can open WhatsApp or the device SMS composer with a prefilled message; the user must press Send in that app. No SMS gateway or background SMS delivery is connected. Teacher/cashier/parent/student invitations and server-enforced workspace data permissions are available. Teachers are scoped to assigned classes; parents are scoped to selected children. Student accounts are supported through one-student invitations and a read-only student portal. Super Admins can assign plans, billing cycles, subscription status, end dates, amounts, currency and account limits; student and staff limits are checked on registration/invitation.

## Useful commands

```sh
npm run dev
npm run build
npm test
npm run typecheck   # TypeScript check (the build does not run it)
npm run check       # typecheck + lint + tests
```

### Reading exam result sheets (OCR)

**Exams → Import Results** reads a photo, scan or PDF of a result sheet and lets the teacher review every row before anything is saved. Reading happens on the server through one provider of your choice, selected with `OCR_PROVIDER` (see `.env.example`):

| `OCR_PROVIDER` | Needs                                                         | Files         | Notes                                                             |
| -------------- | ------------------------------------------------------------- | ------------- | ----------------------------------------------------------------- |
| `openai`       | `OPENAI_API_KEY` (`OPENAI_MODEL`, `OPENAI_BASE_URL`)          | JPG, PNG, PDF | Vision model; best for handwriting and mixed languages.           |
| `gemini`       | `GEMINI_API_KEY` (`GEMINI_MODEL`)                             | JPG, PNG, PDF | Google Gemini API.                                                |
| `azure`        | `AZURE_DI_ENDPOINT`, `AZURE_DI_KEY`                           | JPG, PNG, PDF | Document Intelligence `prebuilt-layout`; best for printed tables. |
| `tesseract`    | nothing (optionally `TESSERACT_LANGS`, `TESSERACT_LANG_PATH`) | JPG, PNG      | Runs inside the server; printed sheets only; lowest accuracy.     |

If `OCR_PROVIDER` is empty, the first provider whose credentials are set is used. With none configured, teachers can still type marks by hand. Reads are limited to 20 per user per hour and files to 6 MB.

### Production build and deployment

```sh
npm ci
npm run build          # creates .output/ (a self-contained Node.js server)
npm start              # node --env-file=.env .output/server/index.mjs
```

Run the SQL files in `database/` (in the order listed above), set the environment variables from `.env.example` on the host, and put the app behind HTTPS. Nothing in the build or runtime depends on a hosted builder platform; any Node.js 20+ host or container works. Set `PORT` to change the listening port (default 3000).

### Authentication, invitations and financial records

- New school registrations require email verification and Super Admin approval. Verification links expire after 24 hours.
- Password reset links expire after one hour; all active sessions are revoked after a successful reset.
- School administrators can invite teachers, cashiers, parents and students from **Settings → Staff & student account invitations**. Teacher invitations include assigned classes; parent invitations include linked children; student invitations link exactly one student record. New invitees can create an account directly from the invitation link; existing users can sign in or verify their account with their current password. Invitations expire after seven days.
- Invoices and payments continue to synchronize with the app's workspace while also being transactionally mirrored into `school_invoices` and `school_payments` for reporting and integrity. The advanced migration backfills existing records.
- Parent invitations can be linked to one or more selected students. Parent accounts receive a read-only projection containing only those students, their attendance/exam results, and their invoices/payments. Student accounts receive a read-only projection for exactly one linked student and cannot access other school modules.

### Operator commands

```sh
npm run admin -- pending                      # schools waiting for approval
npm run admin -- approve <school-id>
npm run admin -- reset-password <email>       # prints a new random password once
npm run admin -- make-super-admin <email>     # then approve schools at /admin in the app
```

## Security and deployment notes

- Deploy on a Node.js-compatible host; the PostgreSQL driver requires a Node runtime.
- Use HTTPS in production so the session cookie is protected in transit.
- Use a dedicated database user with only the permissions this application needs.
- Back up PostgreSQL regularly and restrict access to the database network.
- Configure `DATABASE_URL` in the hosting provider's server environment, not in frontend build-time variables.
- Existing Supabase user accounts are not automatically imported. If the old Supabase database contains school records, export/import those records separately before switching users to this version. The new account password hashes cannot be recovered from Supabase; users will need new accounts/passwords unless you implement a controlled account migration.

## PostgreSQL multi-school setup

See [MULTI_SCHOOL_SETUP.md](./MULTI_SCHOOL_SETUP.md) for the PostgreSQL setup,
the multi-school migration, school approval steps, and production-readiness
requirements. Run `database/schema.sql` first and then each numbered migration in the setup instructions. New school registrations remain pending until a platform operator
approves them. Demo data contains 300 fictional students and must be cleared
before real student records are entered.

### Timetable and staff attendance update

- School administrators can create or replace one lesson per class/day/period, by academic year and term. Teacher double-booking across classes is blocked. Teachers can view the timetable; only school administrators can edit it.
- Timetable and staff attendance records are stored in each school workspace JSONB document and participate in the existing three-way synchronization/merge process. No extra SQL migration is required for these two arrays.
- HR now includes daily staff attendance. Messages can hand off a prepared message to the device SMS composer; delivery remains manual and requires the user to press Send.
