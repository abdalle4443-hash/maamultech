import { createServerFn } from "@tanstack/react-start";
import { deleteCookie, getCookie, getRequestIP, setCookie } from "@tanstack/react-start/server";
import {
  createHash as nodeCreateHash,
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Pool, PoolClient } from "pg";

import {
  ERR_AWAITING_APPROVAL,
  ERR_FORBIDDEN_PREFIX,
  ERR_NO_SESSION,
  ERR_SESSION_EXPIRED,
  ERR_USER_LOCKED,
} from "./errors";
import {
  assertRoleIn,
  assertSchoolAdmin,
  assertWritable,
  canReadWorkspace,
  validateLockUser,
  validateRemoveUser,
  WRITABLE_KEYS,
} from "./permissions";
import { LIST_KEYS, VALUE_KEYS } from "./sync";
import { normalizeOrgType, QURAN_NOT_KNOWN_MESSAGE } from "./madrasa";
import { applyAutoDeactivation } from "./auto-deactivate";
import { validateState } from "./state-validation";
import { createEmptyState } from "./seed";
import { projectStudentWorkspace } from "./role-projections";
import { withOfficialSchoolName, withPreservedBranding } from "./school-branding";
import {
  assertStaffLimit,
  assertStudentLimit,
  assertSubscriptionAllowsProvisioning as assertProvisioningStatus,
} from "./subscription-rules";
import {
  BACKUPS_KEPT,
  buildBackupFile,
  backupFileName,
  parseBackupFile,
  validateBackupAppState,
  type BackupRow,
} from "./backup";
import { invoiceTotals, isTeacherEmployee, issueNumber, round2, summarizeInvoice } from "./school";
import {
  planAbsenceSms,
  planExamSms,
  planHomeworkSms,
  planInvoiceReminders,
  messageQueueInsertSql,
  planInvoiceSms,
  resolveTextbeeApiKey,
  sendViaTextbee,
  smsQuotaRetryAt,
  smsQuotaStatus,
  SMS_MAX_ATTEMPTS,
  SMS_RETRY_DELAY_MINUTES,
  SMS_SEND_GAP_MS,
  SMS_STALE_SENDING_MINUTES,
  SMS_WORKER_BATCH_SIZE,
  SMS_WORKER_INTERVAL_MS,
  toE164,
  withSmsDefaults,
  type SmsCandidate,
  type SmsQuota,
} from "./sms";
import {
  decodeWhatsAppTemplateMessage,
  planAbsenceWhatsApp,
  planExamWhatsApp,
  planHomeworkWhatsApp,
  planInvoiceWhatsApp,
  sendWhatsAppTemplate,
  whatsappTemplateConfigured,
  WHATSAPP_TEMPLATE_PROVIDER,
  type WhatsAppTemplateKind,
} from "./whatsapp-template";
import type { AppState } from "./types";
import {
  announcementVisibleTo,
  diffWorkspace,
  sortAnnouncements,
  validateAnnouncementInput,
  type AnnouncementAudience,
  type AnnouncementPriority,
} from "./phase19";
import {
  classifyTransaction,
  dailySummary,
  expenseReport,
  moneyReport,
  scopeRuleFor,
  lowBalanceAlerts,
  matchMobileMoneySms,
  matchSalarySms,
  normalizePhone,
  resolveExpenseCategory,
  unmatchedWarnings,
  type DailySummary,
  type ExpenseCategory,
  parseSmsPaste,
  providerPaymentMethod,
  summarizeMobileMoney,
  type LearnedGuardian,
  type LearnedRecipient,
  type MatchCandidate,
  type MobileMoneyCurrency,
  type MobileMoneyDirection,
  type MobileMoneyProvider,
  type MobileMoneySummary,
  type MoneyReport,
  type MoneyScope,
  type ParsedMobileMoneySms,
  type RegisteredPayee,
  type ReportPeriod,
  type ScopeRule,
} from "./mobile-money";
import { OcrError, ocrConfigured, readResultSheet } from "./ocr/providers.server";
import type { ExtractedResultRow } from "./ocr/parse";

const scrypt = promisify(scryptCallback);
const COOKIE_NAME = "saafi_session";
/** Phase 7: super admin "entering" a school (item 9) — the school id the
 *  platform admin is currently viewing. Only honoured for super_admin. */
const ADMIN_SCHOOL_COOKIE = "saafi_admin_school";
const SESSION_DAYS = 30;
const BACKUP_EVERY_MS = 60 * 60 * 1000;
/** Phase 14: BACKUPS_KEPT lives in ./backup (single source). */
const poolGlobal = globalThis as typeof globalThis & { __maamultechPool?: Pool };
let pool: Pool | undefined = poolGlobal.__maamultechPool;

/**
 * Phase 18.3: pg reaches this module ONLY through initDbPool(), which the
 * server calls once at boot (src/server.ts) — never on the client. A static
 * `import { Pool } from "pg"` pulled pg into the Vite dev client graph, and
 * pg uses Buffer/EventEmitter at module scope, so the browser crashed on
 * every page load with `ReferenceError: Buffer is not defined`. The 18.2
 * attempt (createRequire inside db()) failed the same way: Vite externalizes
 * `node:module` to a stub that throws on ANY property access, and the
 * `import { createRequire }` binding is evaluated at module load — before
 * any of our code runs. A dynamic `await import("pg")` inside this function
 * is the only form that never evaluates on the client, because this function
 * is never called there (server functions are RPC stubs in the browser).
 * The `import type { Pool }` above is type-only and erased at compile time.
 * Idempotent (second call is a no-op) and safe to retry after a failure.
 */
let poolInitPromise: Promise<void> | undefined;
export async function initDbPool(): Promise<void> {
  if (pool) return;
  if (poolInitPromise) return poolInitPromise;
  poolInitPromise = (async () => {
    const connectionString = process.env["DATABASE_URL"];
    if (!connectionString) {
      // No database configured: boot anyway (the login page renders without
      // a DB) and fail later, with a clear error, only when a server function
      // actually needs the database (see db() below). A missing .env must not
      // take the whole server down at startup.
      console.warn("[db] DATABASE_URL is missing — database features will fail until .env is set.");
      return;
    }
    const { Pool } = await import("pg");
    pool = new Pool({ connectionString, ssl: sslOption(), max: 10, idleTimeoutMillis: 30_000 });
    poolGlobal.__maamultechPool = pool;
  })();
  try {
    await poolInitPromise;
  } catch (error) {
    poolInitPromise = undefined;
    throw error;
  }
}

/**
 * DATABASE_SSL: "true" (default) verifies the server certificate (set DATABASE_CA
 * if your provider uses its own certificate authority); "no-verify" encrypts but
 * does not verify (weaker, only for providers that need it); "false" disables TLS
 * (trusted local database only).
 */
function sslOption(): false | { rejectUnauthorized: boolean; ca?: string } {
  const mode = (process.env["DATABASE_SSL"] ?? "true").trim().toLowerCase();
  if (mode === "false" || mode === "disable" || mode === "off") return false;
  if (mode === "no-verify") return { rejectUnauthorized: false };
  const ca = process.env["DATABASE_CA"]?.replace(/\\n/g, "\n");
  return ca ? { rejectUnauthorized: true, ca } : { rejectUnauthorized: true };
}

function db(): Pool {
  if (!pool) pool = poolGlobal.__maamultechPool;
  if (!pool) {
    throw new Error("Database pool is not initialized — call initDbPool() at server startup");
  }
  // Phase 13: the automatic-SMS worker runs in this server process.
  // It is lazy (first database use) and guarded against tests and HMR.
  ensureSmsWorkerStarted();
  // Phase 18.1: the automatic hourly backup worker, same lazy start.
  ensureBackupWorkerStarted();
  return pool;
}

/** Runs `fn` in a transaction whose row-level-security context is one school. */
async function withSchool<T>(schoolId: string, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db().connect();
  try {
    await client.query("begin");
    await client.query("select set_config('app.school_id', $1, true)", [schoolId]);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Phase 19: announcements table. Created lazily (once per
 * process) so deploying this code before database/phase19.sql is run by
 * hand cannot break the live site; the SQL file remains the canonical
 * migration. RLS policies mirror school_workspace_data.
 */
let phase19Ready: Promise<void> | undefined;
async function ensurePhase19Tables(): Promise<void> {
  phase19Ready ??= (async () => {
    await db().query(`
      create table if not exists public.school_announcements (
        id uuid primary key default gen_random_uuid(),
        school_id uuid not null references public.schools(id) on delete cascade,
        title text not null, body text not null,
        audience text not null default 'all' check (audience in ('all','teachers','class')),
        class_id text, class_name text,
        priority text not null default 'normal' check (priority in ('normal','high')),
        pinned boolean not null default false,
        expires_at timestamptz,
        created_by uuid references public.app_users(id) on delete set null,
        created_at timestamptz not null default now(),
        check (audience <> 'class' or class_id is not null)
      );
      create index if not exists school_announcements_school_idx
        on public.school_announcements(school_id, pinned desc, created_at desc);
    `);
    // RLS needs current_school_id() (multi_school.sql); skip quietly if a
    // very old database does not have it yet — app code filters by school.
    await db()
      .query(
        `do $$ begin
           if exists (select 1 from pg_proc where proname = 'current_school_id') then
             execute 'alter table public.school_announcements enable row level security';
             execute 'drop policy if exists school_announcements_isolation on public.school_announcements';
             execute 'create policy school_announcements_isolation on public.school_announcements using (school_id = public.current_school_id()) with check (school_id = public.current_school_id())';
           end if;
         end $$`,
      )
      .catch(() => undefined);
  })();
  try {
    await phase19Ready;
  } catch (error) {
    phase19Ready = undefined;
    throw error;
  }
}

/** Phase 33: organisation type (school|madrasa). Lazy column add so
 *  deploying before database/phase33.sql cannot break login. */
let phase33Ready: Promise<void> | undefined;
async function ensurePhase33(): Promise<void> {
  phase33Ready ??= (async () => {
    await db().query(`
      alter table public.schools add column if not exists type text not null default 'school';
      alter table public.invitations add column if not exists school_type text not null default 'school';
    `);
    await db()
      .query(
        `do $$ begin
           if not exists (select 1 from pg_constraint where conname='schools_type_check') then
             alter table public.schools add constraint schools_type_check check (type in ('school','madrasa'));
           end if;
         end $$`,
      )
      .catch(() => undefined);
  })();
  try {
    await phase33Ready;
  } catch (e) {
    phase33Ready = undefined;
    throw e;
  }
}

/** Phase 38: membership-level user lock. Lazy column add so deploying
 *  before database/phase38.sql cannot break login. locked_at null = not
 *  locked; a timestamp = locked since then, in that school only. */
let phase38Ready: Promise<void> | undefined;
async function ensurePhase38(): Promise<void> {
  phase38Ready ??= (async () => {
    await db().query(
      `alter table public.school_memberships add column if not exists locked_at timestamptz`,
    );
  })();
  try {
    await phase38Ready;
  } catch (e) {
    phase38Ready = undefined;
    throw e;
  }
}

/** Phase 19 activity log: one school_audit_log row. Never blocks the real
 *  operation — a missing audit table must not stop login/save/etc. */
async function writeAuditLog(
  schoolId: string | null,
  actorUserId: string | null,
  action: string,
  entityType: string,
  entityId: string | null = null,
  details: Record<string, unknown> = {},
): Promise<void> {
  if (!schoolId) return;
  try {
    await withSchool(schoolId, (client) =>
      client.query(
        `insert into school_audit_log (school_id, actor_user_id, action, entity_type, entity_id, details)
         values ($1, $2, $3, $4, $5, $6::jsonb)`,
        [schoolId, actorUserId, action, entityType, entityId, JSON.stringify(details)],
      ),
    );
  } catch {
    // Audit is best-effort (see admin password reset precedent).
  }
}

async function assertSubscriptionAllowsProvisioning(client: PoolClient, schoolId: string) {
  const result = await client.query(
    "select status, ends_at from school_subscriptions where school_id=$1",
    [schoolId],
  );
  const subscription = result.rows[0] as { status: string; ends_at: Date | null } | undefined;
  if (!subscription) return;
  assertProvisioningStatus(subscription.status, subscription.ends_at);
}

async function passwordHash(password: string) {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
}

async function passwordMatches(password: string, stored: string) {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  const expected = Buffer.from(hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

let dummyHash: Promise<string> | undefined;
/** Verifying against a throwaway hash makes "unknown email" take as long as "wrong password". */
async function burnPasswordTime(password: string) {
  dummyHash ??= passwordHash(randomBytes(8).toString("hex"));
  await passwordMatches(password, await dummyHash);
}

function createHash(value: string) {
  return nodeCreateHash("sha256").update(value).digest("hex");
}

/** Phase 7 (item 14a): username for a new account — the email local-part,
 *  cleaned to safe characters. */
function usernameFromEmail(email: string): string {
  return (email.split("@")[0] ?? "").toLowerCase().replace(/[^a-z0-9._-]/g, "") || "user";
}

/* ---------------- Phase 28: username-only accounts, 4-char passwords ------- */
/** Minimum password length everywhere a password is SET (never at login). */
export const PASSWORD_MIN_LENGTH = 4;
export const PASSWORD_MIN_MESSAGE = "Password must contain at least 4 characters.";
export const NEW_PASSWORD_MIN_MESSAGE = "New password must contain at least 4 characters.";
export const USERNAME_TAKEN_MESSAGE = "This username is already taken. Choose another username.";
export const USERNAME_RULES_MESSAGE =
  "Username must be 3–30 characters: lowercase letters, numbers, dot, underscore or hyphen, starting and ending with a letter or number.";

/** Internal storage address for username-only accounts. app_users.email is
 *  NOT NULL UNIQUE and many code paths assume a string, so new accounts
 *  store `<username>@users.maamultech.local`. It is never displayed as a
 *  real email and never used for sending mail. */
export const SYNTHETIC_EMAIL_DOMAIN = "users.maamultech.local";
export function syntheticEmailForUsername(username: string): string {
  return `${username}@${SYNTHETIC_EMAIL_DOMAIN}`;
}
export function isSyntheticEmail(email: string | null | undefined): boolean {
  return (email ?? "").trim().toLowerCase().endsWith(`@${SYNTHETIC_EMAIL_DOMAIN}`);
}
/** Email safe to show in the UI: synthetic addresses become "". */
export function displayEmail(email: string | null | undefined): string {
  return isSyntheticEmail(email) ? "" : (email ?? "");
}
/** Unique placeholder stored in invitation email columns (NOT NULL) for
 *  Phase 28 link-only invitations. Unique per invite, so several pending
 *  invitations for the same role/school never collide. */
function invitePlaceholderEmail(): string {
  return `invite-${randomBytes(12).toString("hex")}@${SYNTHETIC_EMAIL_DOMAIN}`;
}

export function normalizeUsername(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase();
}
/** DB-free username validation. Returns an error message, or null if valid. */
export function validateUsername(value: string | null | undefined): string | null {
  const username = normalizeUsername(value);
  if (!/^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/.test(username)) return USERNAME_RULES_MESSAGE;
  return null;
}
/** The person chose their username themselves — never append suffixes.
 *  Throws a clear "already taken" error instead. */
async function assertUsernameAvailable(
  query: (sql: string, params: unknown[]) => Promise<{ rowCount: number | null }>,
  username: string,
): Promise<void> {
  const r = await query("select 1 from app_users where lower(username) = $1", [username]);
  if (r.rowCount) throw new Error(USERNAME_TAKEN_MESSAGE);
}

/** First free username: base, base-2, base-3… (usernames are unique). */
async function findFreeUsername(base: string): Promise<string> {
  let candidate = base;
  let n = 2;
  for (;;) {
    const r = await db().query("select 1 from app_users where lower(username) = $1", [candidate]);
    if (!r.rowCount) return candidate;
    candidate = `${base}-${n++}`;
  }
}

/* ------------------------------ file uploads ------------------------------ */
/** Phase 7 (item 6): real files live on the server disk (UPLOADS_DIR, default
 *  ./uploads). Local disk is fine on localhost; a hosted deploy needs object
 *  storage (Cloudinary/S3) instead — see the Phase 7 report. */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
function uploadsDir(): string {
  return process.env["UPLOADS_DIR"] || path.join(process.cwd(), "uploads");
}
function storedFileName(originalName: string): string {
  const ext = path
    .extname(originalName)
    .slice(0, 10)
    .replace(/[^a-zA-Z0-9.]/g, "");
  return `${randomBytes(16).toString("hex")}${ext}`;
}
function hashToken(token: string) {
  // SHA-256 is used only to store opaque random session tokens, not passwords.
  return createHash(token);
}

async function issueAuthToken(userId: string, purpose: "verify_email" | "reset_password") {
  const token = randomBytes(32).toString("hex");
  await db().query(
    "update auth_tokens set used_at = now() where user_id = $1 and purpose = $2 and used_at is null",
    [userId, purpose],
  );
  await db().query(
    "insert into auth_tokens (user_id, purpose, token_hash, expires_at) values ($1, $2, $3, now() + $4::interval)",
    [userId, purpose, hashToken(token), purpose === "verify_email" ? "24 hours" : "1 hour"],
  );
  return token;
}

async function sendEmail(to: string, subject: string, html: string) {
  const apiKey = process.env["RESEND_API_KEY"];
  if (!apiKey) return { sent: false, reason: "Email is not configured yet." };
  const from = process.env["EMAIL_FROM"] ?? "MaamulTech School Hub <onboarding@resend.dev>";
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error("Resend email delivery failed:", response.status, detail.slice(0, 500));
      return {
        sent: false,
        reason: "Email delivery failed. Check your Resend sender configuration.",
      };
    }
    return { sent: true };
  } catch (error) {
    console.error("Resend request failed:", error);
    return {
      sent: false,
      reason: "Email service could not be reached. Check the server connection.",
    };
  }
}

function appUrl(path: string) {
  const base = (process.env["APP_URL"] ?? "http://localhost:5173").replace(/\/$/, "");
  return `${base}${path}`;
}

function emailButton(url: string, label: string) {
  return `<p><a href="${url}" style="display:inline-block;padding:12px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px">${label}</a></p><p>If the button does not work, copy this link:</p><p>${url}</p>`;
}

/* ------------------------------ rate limiting ------------------------------ */

function clientIp(): string {
  try {
    return getRequestIP({ xForwardedFor: true }) ?? "unknown";
  } catch {
    return "unknown";
  }
}

async function attemptsIn(kind: string, key: string, minutes: number): Promise<number> {
  const r = await db().query(
    `select count(*)::int as n from auth_attempts
      where kind = $1 and key = $2 and created_at > now() - make_interval(mins => $3)`,
    [kind, key, minutes],
  );
  return (r.rows[0] as { n: number }).n;
}
async function recordAttempt(kind: string, key: string) {
  await db().query("insert into auth_attempts (kind, key) values ($1, $2)", [kind, key]);
}
function tooManyError(minutes: number) {
  return new Error(`Too many attempts. Please wait ${minutes} minutes and try again.`);
}

/* --------------------------------- sessions -------------------------------- */

interface SessionUser {
  id: string;
  email: string;
  username: string | null;
  full_name: string;
  platform_role: string;
  school_id: string | null;
  role: string | null;
  school_name: string | null;
  school_type: string | null;
}

/** The signed-in person, with their active school if they have one.
 *  Phase 38: a locked membership (locked_at set) never resolves to a
 *  school here, so every server request re-checks the lock — an existing
 *  session loses that school at once, while another school's membership
 *  still resolves normally. Sessions themselves are not deleted. */
async function sessionUser(): Promise<SessionUser & { token_hash: string }> {
  const token = getCookie(COOKIE_NAME);
  if (!token) throw new Error(ERR_NO_SESSION);
  await ensurePhase33();
  await ensurePhase38();
  const tokenHash = hashToken(token);
  const result = await db().query(
    `select u.id, u.email, u.username, u.full_name, u.platform_role, sm.school_id, sm.role, sc.name as school_name, sc.type as school_type
       from app_sessions s
       join app_users u on u.id = s.user_id
       left join lateral (
         select m.school_id, m.role from school_memberships m
           join schools c on c.id = m.school_id
          where m.user_id = u.id and m.status = 'active' and c.status = 'active'
            and m.locked_at is null
            and not coalesce(c.is_locked, false)
          order by m.is_primary desc, m.created_at asc limit 1
       ) sm on true
       left join schools sc on sc.id = sm.school_id
      where s.token_hash = $1 and s.expires_at > now()`,
    [tokenHash],
  );
  if (!result.rowCount) throw new Error(ERR_SESSION_EXPIRED);
  const user = { ...(result.rows[0] as SessionUser), token_hash: tokenHash };
  // Phase 7 (item 9): a super admin who "entered" a school works inside that
  // school (as school_admin) until they exit. Locked schools stay enterable
  // for the platform admin — the lock blocks the school's own users, not us.
  if (user.platform_role === "super_admin") {
    const overrideId = getCookie(ADMIN_SCHOOL_COOKIE);
    if (overrideId) {
      const school = await db().query("select id, name, type from schools where id = $1", [
        overrideId,
      ]);
      const found = school.rows[0] as { id: string; name: string; type: string } | undefined;
      if (found) {
        return {
          ...user,
          school_id: found.id,
          role: "school_admin",
          school_name: found.name,
          school_type: found.type,
        };
      }
    }
  }
  return user;
}

/** Phase 38: true when the person has a membership that would be usable
 *  (active membership, active unlocked school) except that it is locked.
 *  Only checked when sessionUser resolved no school, to tell "locked"
 *  apart from "awaiting approval". */
async function isLockedOut(userId: string): Promise<boolean> {
  const r = await db().query(
    `select 1 from school_memberships m join schools c on c.id = m.school_id
      where m.user_id = $1 and m.status = 'active' and c.status = 'active'
        and m.locked_at is not null and not coalesce(c.is_locked, false)
      limit 1`,
    [userId],
  );
  return !!r.rowCount;
}

/** A signed-in person who belongs to an approved school. */
async function currentUser() {
  const user = await sessionUser();
  if (!user.school_id || !user.role) {
    if (user.platform_role !== "super_admin" && (await isLockedOut(user.id)))
      throw new Error(ERR_USER_LOCKED);
    throw new Error(ERR_AWAITING_APPROVAL);
  }
  return { ...user, school_id: user.school_id, role: user.role };
}

const READABLE_KEYS: Record<string, readonly string[]> = {
  school_admin: [...LIST_KEYS, ...VALUE_KEYS, "counters"],
  teacher: [
    "classes",
    "subjects",
    "students",
    "attendance",
    "exams",
    "examDeadlines",
    "attendanceSettings",
    "timetable",
    "messages",
    "school",
    "academicYear",
    "counters",
    "employees",
    "staffAttendance",
    "assignments",
    "assignmentSubmissions",
    "quranLessonMarks",
    "subcis",
    "subcisMarks",
    "xifdiRecords",
    "smsProvider",
    "textbeeDeviceId",
  ],
  cashier: [
    "classes",
    "students",
    "serviceCategories",
    "services",
    "invoices",
    "payments",
    "bankAccounts",
    "bankTxns",
    "chartAccounts",
    "journalEntries",
    "depreciationRecords",
    "closingPeriods",
    "extraPayments",
    "supplierPayments",
    "payrollRecords",
    "suppliers",
    "purchaseOrders",
    "stockItems",
    "assets",
    "documents",
    "messages",
    "school",
    "academicYear",
    "counters",
    "smsProvider",
    "textbeeDeviceId",
  ],
};

function projectWorkspaceForRole(
  state: AppState,
  role: string,
  linkedStudentIds: string[] = [],
  linkedClassIds: string[] = [],
  /** Phase 8: the signed-in user's email — links a teacher account to its
   *  employee record so the teacher sees their own attendance/assignments. */
  userEmail = "",
): AppState {
  if (role === "school_admin") return state;
  if (role === "student") return projectStudentWorkspace(state, linkedStudentIds);
  if (role === "teacher") {
    const classIds = new Set(linkedClassIds);
    const students = (state.students ?? []).filter((student) => classIds.has(student.classId));
    const studentIds = new Set(students.map((student) => student.id));
    const classes = (state.classes ?? []).filter((item) => classIds.has(item.id));
    const attendance = (state.attendance ?? []).flatMap((record) => {
      if (!classIds.has(record.classId)) return [];
      const entries = Object.fromEntries(
        Object.entries(record.entries ?? {}).filter(([id]) => studentIds.has(id)),
      );
      return [{ ...record, entries }];
    });
    const exams = (state.exams ?? []).flatMap((exam) => {
      if (!classIds.has(exam.classId)) return [];
      const marks = Object.fromEntries(
        Object.entries(exam.marks ?? {}).filter(([id]) => studentIds.has(id)),
      );
      return [{ ...exam, marks }];
    });
    // Phase 8: the teacher sees fellow teachers of their classes (for the
    // Teachers roster) plus their own record, their own staff attendance,
    // and assignments for their classes / created by them.
    const ownEmployee = (state.employees ?? []).find(
      (e) =>
        isTeacherEmployee(e) &&
        typeof e.email === "string" &&
        userEmail &&
        e.email.toLowerCase() === userEmail.toLowerCase(),
    );
    const ownEmployeeId = ownEmployee?.id ?? "";
    const teachers = (state.employees ?? []).filter(
      (e) =>
        isTeacherEmployee(e) &&
        (e.id === ownEmployeeId || (e.classIds ?? []).some((c) => classIds.has(c))),
    );
    const teacherIds = new Set(teachers.map((e) => e.id));
    const teacherStaffAttendance = (state.staffAttendance ?? []).filter((r) =>
      teacherIds.has(r.employeeId),
    );
    const teacherAssignments = (state.assignments ?? []).filter(
      (a) => classIds.has(a.classId) || a.createdBy === ownEmployeeId,
    );
    const teacherAssignmentIds = new Set(teacherAssignments.map((a) => a.id));
    const teacherSubmissions = (state.assignmentSubmissions ?? []).filter((s) =>
      teacherAssignmentIds.has(s.assignmentId),
    );
    return {
      ...createEmptyState(),
      school: state.school,
      academicYear: state.academicYear,
      classes,
      students,
      attendance,
      exams,
      examDeadlines: (state.examDeadlines ?? []).filter((d) => classIds.has(d.classId)),
      attendanceSettings: state.attendanceSettings,
      timetable: (state.timetable ?? []).filter((e) => classIds.has(e.classId)),
      subjects: state.subjects ?? [],
      messages: state.messages ?? [],
      counters: state.counters ?? {},
      employees: teachers,
      staffAttendance: teacherStaffAttendance,
      assignments: teacherAssignments,
      assignmentSubmissions: teacherSubmissions,
      quranLessonMarks: (state.quranLessonMarks ?? []).filter((m) => classIds.has(m.classId)),
      subcis: (state.subcis ?? []).filter((x) => classIds.has(x.classId)),
      subcisMarks: (state.subcisMarks ?? []).filter((m) => studentIds.has(m.studentId)),
      xifdiRecords: (state.xifdiRecords ?? []).filter((r) => studentIds.has(r.studentId)),
    };
  }
  if (role === "parent") {
    const ids = new Set(linkedStudentIds);
    const students = (state.students ?? []).filter((student) => ids.has(student.id));
    const linkedClasses = new Set(students.map((student) => student.classId));
    const classes = (state.classes ?? []).filter((item) => linkedClasses.has(item.id));
    const attendance = (state.attendance ?? []).flatMap((record) => {
      const entries = Object.fromEntries(
        Object.entries(record.entries ?? {}).filter(([id]) => ids.has(id)),
      );
      return Object.keys(entries).length ? [{ ...record, entries }] : [];
    });
    const exams = (state.exams ?? []).flatMap((exam) => {
      const marks = Object.fromEntries(
        Object.entries(exam.marks ?? {}).filter(([id]) => ids.has(id)),
      );
      return Object.keys(marks).length ? [{ ...exam, marks }] : [];
    });
    const subjectIds = new Set(exams.map((exam) => exam.subjectId));
    const invoices = (state.invoices ?? []).filter((invoice) => ids.has(invoice.studentId));
    const invoiceIds = new Set(invoices.map((invoice) => invoice.id));
    const payments = (state.payments ?? []).filter((payment) => invoiceIds.has(payment.invoiceId));
    // Phase 8: assignments due for the child's class, and the child's own
    // submission marks (tick = submitted, cross = not submitted).
    const parentAssignments = (state.assignments ?? []).filter((a) => linkedClasses.has(a.classId));
    for (const a of parentAssignments) subjectIds.add(a.subjectId);
    const parentSubmissions = (state.assignmentSubmissions ?? []).filter((s) =>
      ids.has(s.studentId),
    );
    return {
      ...createEmptyState(),
      school: state.school,
      academicYear: state.academicYear,
      students,
      classes,
      subjects: (state.subjects ?? []).filter((subject) => subjectIds.has(subject.id)),
      attendance,
      exams,
      invoices,
      payments,
      assignments: parentAssignments,
      assignmentSubmissions: parentSubmissions,
      quranLessonMarks: (state.quranLessonMarks ?? []).filter((m) => ids.has(m.studentId)),
      subcis: (state.subcis ?? []).filter((x) => linkedClasses.has(x.classId)),
      subcisMarks: (state.subcisMarks ?? []).filter((m) => ids.has(m.studentId)),
      xifdiRecords: (state.xifdiRecords ?? []).filter((r) => ids.has(r.studentId)),
      extraPayments: (state.extraPayments ?? []).filter(
        (p) => p.kind === "Customer Advance" && p.studentId !== null && ids.has(p.studentId),
      ),
    };
  }
  const empty = createEmptyState();
  const allowed = READABLE_KEYS[role] ?? [];
  const projected = { ...state } as unknown as Record<string, unknown>;
  for (const key of LIST_KEYS) if (!allowed.includes(key)) projected[key] = [];
  for (const key of VALUE_KEYS)
    if (!allowed.includes(key)) projected[key] = (empty as unknown as Record<string, unknown>)[key];
  if (!allowed.includes("counters")) projected["counters"] = {};
  return projected as unknown as AppState;
}

function preserveRestrictedWorkspace(
  previous: AppState,
  submitted: AppState,
  role: string,
  linkedClassIds: string[] = [],
  /** Phase 8: the teacher's own employee id (matched by account email), so a
   *  teacher can only change their own attendance, assignments and
   *  submissions. Null = no employee record linked: those keys stay as-is. */
  ownEmployeeId: string | null = null,
): AppState {
  if (role === "school_admin") return submitted;
  const merged = { ...previous } as unknown as Record<string, unknown>;
  const allowed = WRITABLE_KEYS[role as keyof typeof WRITABLE_KEYS] ?? [];
  for (const key of allowed) {
    if (
      role === "teacher" &&
      (key === "attendance" ||
        key === "exams" ||
        key === "staffAttendance" ||
        key === "assignments" ||
        key === "assignmentSubmissions" ||
        key === "quranLessonMarks" ||
        key === "subcis" ||
        key === "subcisMarks" ||
        key === "xifdiRecords")
    )
      continue;
    merged[key] = (submitted as unknown as Record<string, unknown>)[key];
  }
  if (role === "teacher") {
    const classIds = new Set(linkedClassIds);
    const assignedStudentIds = new Set(
      (previous.students ?? [])
        .filter((student) => classIds.has(student.classId))
        .map((student) => student.id),
    );
    const oldAttendance = (previous.attendance ?? []).filter(
      (record) => !classIds.has(record.classId),
    );
    const newAttendance = (submitted.attendance ?? [])
      .filter((record) => classIds.has(record.classId))
      .map((record) => ({
        ...record,
        entries: Object.fromEntries(
          Object.entries(record.entries ?? {}).filter(([studentId]) =>
            assignedStudentIds.has(studentId),
          ),
        ),
      }));
    merged["attendance"] = [...oldAttendance, ...newAttendance];
    const oldExams = (previous.exams ?? []).filter((exam) => !classIds.has(exam.classId));
    const newExams = (submitted.exams ?? [])
      .filter((exam) => classIds.has(exam.classId))
      .map((exam) => ({
        ...exam,
        marks: Object.fromEntries(
          Object.entries(exam.marks ?? {}).filter(([studentId]) =>
            assignedStudentIds.has(studentId),
          ),
        ),
      }));
    merged["exams"] = [...oldExams, ...newExams];
    // Phase 8: a teacher may only change their own staff-attendance rows,
    // assignments they created, and submissions for their own assignments.
    // Colleagues' rows and other teachers' assignments stay exactly as they
    // were. With no linked employee record, nothing in these keys changes.
    if (ownEmployeeId) {
      const prevStaff = previous.staffAttendance ?? [];
      const nextStaff = (submitted.staffAttendance ?? []).filter(
        (r) => r.employeeId === ownEmployeeId,
      );
      merged["staffAttendance"] = [
        ...prevStaff.filter((r) => r.employeeId !== ownEmployeeId),
        ...nextStaff,
      ];
      const prevOwnAssignments = (previous.assignments ?? []).filter(
        (a) => a.createdBy === ownEmployeeId,
      );
      const nextOwnAssignments = (submitted.assignments ?? []).filter(
        (a) => a.createdBy === ownEmployeeId,
      );
      merged["assignments"] = [
        ...(previous.assignments ?? []).filter((a) => a.createdBy !== ownEmployeeId),
        ...nextOwnAssignments,
      ];
      const prevOwnIds = new Set(prevOwnAssignments.map((a) => a.id));
      const nextOwnIds = new Set(nextOwnAssignments.map((a) => a.id));
      merged["assignmentSubmissions"] = [
        // Submissions for assignments this teacher never owned stay as-is;
        // submissions for assignments they deleted go away with them.
        ...(previous.assignmentSubmissions ?? []).filter((s) => !prevOwnIds.has(s.assignmentId)),
        ...(submitted.assignmentSubmissions ?? []).filter((s) => nextOwnIds.has(s.assignmentId)),
      ];
    }
    // Phase 33: teacher marks Qur'aan/subcis only for assigned classes.
    merged["quranLessonMarks"] = [
      ...(previous.quranLessonMarks ?? []).filter((m) => !classIds.has(m.classId)),
      ...(submitted.quranLessonMarks ?? []).filter(
        (m) => classIds.has(m.classId) && assignedStudentIds.has(m.studentId),
      ),
    ];
    merged["subcis"] = [
      ...(previous.subcis ?? []).filter((x) => !classIds.has(x.classId)),
      ...(submitted.subcis ?? []).filter((x) => classIds.has(x.classId)),
    ];
    merged["subcisMarks"] = [
      ...(previous.subcisMarks ?? []).filter((m) => !assignedStudentIds.has(m.studentId)),
      ...(submitted.subcisMarks ?? []).filter((m) => assignedStudentIds.has(m.studentId)),
    ];
    // Phase 35: teacher updates xifdi only for assigned-class students.
    merged["xifdiRecords"] = [
      ...(previous.xifdiRecords ?? []).filter((r) => !assignedStudentIds.has(r.studentId)),
      ...(submitted.xifdiRecords ?? []).filter((r) => assignedStudentIds.has(r.studentId)),
    ];
  }
  return merged as unknown as AppState;
}

async function requireSuperAdmin() {
  const user = await sessionUser();
  if (user.platform_role !== "super_admin")
    throw new Error(`${ERR_FORBIDDEN_PREFIX} for platform administration.`);
  return user;
}

/* ---------------------------------- auth ----------------------------------- */

/**
 * Phase 18: public self-service signup is CLOSED by default — anybody could
 * create a free school account from the public link without paying.
 * Set SIGNUP_ENABLED=true (or 1/yes/on) only to re-open registration, e.g.
 * for a launch window. Admin-created accounts (scripts/admin.mjs
 * create-school) bypass this flag: they are made by the platform admin,
 * not by the public.
 */
export function isSignupEnabled(): boolean {
  return ["true", "1", "yes", "on"].includes(
    (process.env["SIGNUP_ENABLED"] ?? "").trim().toLowerCase(),
  );
}

/** Server errors stay English, as elsewhere in this file. */
export const SIGNUP_CLOSED_MESSAGE =
  "Registration is closed. New school accounts are created by the MaamulTech administrator — contact them to get an account.";

export const postgresSignUp = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      username?: string;
      email?: string;
      password: string;
      fullName: string;
      schoolName: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    // Phase 18: reject before any rate-limit or database work — no account
    // can be created while public signup is closed.
    if (!isSignupEnabled()) throw new Error(SIGNUP_CLOSED_MESSAGE);
    const ip = clientIp();
    if ((await attemptsIn("signup", ip, 60)) >= 5) throw tooManyError(60);
    await recordAttempt("signup", ip);

    const fullName = data.fullName.trim();
    const schoolName = data.schoolName.trim();
    // Phase 28: no email is asked. The person chooses their own username.
    // A legacy cached client may still send an email; only then is the old
    // derived-username behaviour kept so that client does not break.
    const legacyEmail = (data.email ?? "").trim().toLowerCase();
    const chosenUsername = normalizeUsername(data.username);
    let username: string;
    let email: string;
    if (chosenUsername) {
      const usernameError = validateUsername(chosenUsername);
      if (usernameError) throw new Error(usernameError);
      username = chosenUsername;
      email = syntheticEmailForUsername(username);
    } else if (legacyEmail && legacyEmail.includes("@") && legacyEmail.length <= 200) {
      email = legacyEmail;
      username = await findFreeUsername(usernameFromEmail(email));
    } else {
      throw new Error(USERNAME_RULES_MESSAGE);
    }
    if (data.password.length < PASSWORD_MIN_LENGTH) throw new Error(PASSWORD_MIN_MESSAGE);
    if (!fullName || !schoolName || fullName.length > 120 || schoolName.length > 160) {
      throw new Error("Enter your name and school name.");
    }
    const password_hash = await passwordHash(data.password);
    const client = await db().connect();
    try {
      await client.query("begin");
      if (chosenUsername)
        await assertUsernameAvailable((sql, params) => client.query(sql, params), username);
      const inserted = await client.query(
        // Email verification was removed (2026-11-22): Resend test mode never
        // delivers the verification email, so it blocked every new school.
        // New accounts are usable immediately.
        "insert into app_users (email, username, full_name, password_hash, email_verified_at) values ($1, $2, $3, $4, now()) returning id",
        [email, username, fullName, password_hash],
      );
      const userId = (inserted.rows[0] as { id: string }).id;
      const slugBase =
        schoolName
          .toLowerCase()
          .normalize("NFKD")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .slice(0, 42) || "school";
      const slug = `${slugBase}-${randomBytes(3).toString("hex")}`;
      // Auto-approve (2026-11-22, user decision): a newly registered
      // school is active immediately — no manual approval is needed to
      // sign in. The login pending-school check stays as a safety net
      // for old pending records and locked schools, and the owner can
      // still reject/lock a school later from /admin.
      const school = await client.query(
        "insert into schools (name, slug, email, status, type) values ($1, $2, $3, 'active', 'school') returning id",
        [schoolName, slug, displayEmail(email)],
      );
      const schoolId = (school.rows[0] as { id: string }).id;
      await client.query(
        "insert into school_memberships (school_id, user_id, role, status, is_primary) values ($1, $2, 'school_admin', 'active', true)",
        [schoolId, userId],
      );
      // The application row is still recorded (default status 'pending'):
      // /admin keeps listing new schools, and an admin can still reject
      // one later — that only affects the record and the reject path,
      // the school itself is already active.
      await client.query(
        "insert into school_applications (school_id, requested_by) values ($1, $2)",
        [schoolId, userId],
      );
      await client.query(
        "insert into school_subscriptions (school_id, plan, billing_cycle, status) values ($1, 'trial', 'free', 'trial')",
        [schoolId],
      );
      await client.query("commit");
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      if ((error as { code?: string }).code === "23505")
        throw new Error(
          chosenUsername ? USERNAME_TAKEN_MESSAGE : "An account with this email already exists.",
        );
      throw error;
    } finally {
      client.release();
    }
    // No verification email is sent any more (see the insert above), and
    // no approval wait either (auto-approve, 2026-11-22): a new account
    // can sign in immediately after signup.
    return {
      needsApproval: false,
      email: displayEmail(email),
      username,
    };
  });

/**
 * Phase 18: lets the login page know whether public signup is open, so it
 * can hide the "Create account" link while registration is closed. Public
 * (no session needed) — it only reveals the flag, never any account data.
 */
export const postgresSignupStatus = createServerFn({ method: "GET" }).handler(async () => ({
  enabled: isSignupEnabled(),
}));

/** One membership as sign-in sees it (Phase 38 adds locked_at). */
export interface SignInMembership {
  school_id: string;
  role: string;
  school_name: string;
  school_status: string;
  school_type: string;
  membership_status: string;
  school_locked: boolean;
  locked_at: Date | string | null;
}

export type SignInChoice =
  | { kind: "usable"; member: SignInMembership }
  | { kind: "user_locked" }
  | { kind: "school_locked" }
  | { kind: "pending" };

/**
 * Phase 38: which membership sign-in lands in. Memberships arrive ordered
 * primary-first. A usable one (active membership, active school, school
 * not locked, user not locked in it) wins — so a lock in one school never
 * blocks another school. With none usable, the refusal names the real
 * reason: user lock first, then school lock, else pending approval.
 */
export function chooseSignInMembership(memberships: SignInMembership[]): SignInChoice {
  const active = memberships.filter(
    (m) => m.membership_status === "active" && m.school_status === "active",
  );
  const usable = active.find((m) => !m.school_locked && !m.locked_at);
  if (usable) return { kind: "usable", member: usable };
  if (active.some((m) => !m.school_locked && m.locked_at)) return { kind: "user_locked" };
  if (active.some((m) => m.school_locked)) return { kind: "school_locked" };
  return { kind: "pending" };
}

export const postgresSignIn = createServerFn({ method: "POST" })
  .inputValidator((data: { username?: string; email?: string; password: string }) => data)
  .handler(async ({ data }) => {
    // Phase 7 (item 14a): sign-in is username + password only. `email` is
    // accepted only as a legacy alias for the same field while old clients
    // are still cached — it is looked up as a username, never as an email.
    await ensurePhase33();
    await ensurePhase38();
    const login = (data.username ?? data.email ?? "").trim().toLowerCase();
    const ip = clientIp();
    const loginKey = `username:${login}`;
    const ipKey = `ip:${ip}`;
    if (
      (await attemptsIn("login", loginKey, 15)) >= 8 ||
      (await attemptsIn("login", ipKey, 15)) >= 30
    ) {
      throw tooManyError(15);
    }

    const result = await db().query(
      `select id, email, username, full_name, password_hash, platform_role from app_users where lower(username) = $1`,
      [login],
    );
    const user = result.rows[0] as
      | {
          id: string;
          email: string;
          username: string;
          full_name: string;
          password_hash: string;
          platform_role: string;
        }
      | undefined;
    if (!user) await burnPasswordTime(data.password);
    if (!user || !(await passwordMatches(data.password, user.password_hash))) {
      await recordAttempt("login", loginKey);
      await recordAttempt("login", ipKey);
      throw new Error("Incorrect username or password.");
    }
    // Email verification was removed (2026-11-22): login is username +
    // password only. The school-approval gate below still applies.

    // Phase 38: look at every membership — a lock in one school must not
    // block signing in to another (chooseSignInMembership decides).
    const membership = await db().query(
      `select sm.school_id, sm.role, sm.status as membership_status, sm.locked_at,
              sc.name as school_name, sc.status as school_status, sc.type as school_type,
              coalesce(sc.is_locked, false) as school_locked
         from school_memberships sm join schools sc on sc.id = sm.school_id
        where sm.user_id = $1
        order by sm.is_primary desc, sm.created_at asc`,
      [user.id],
    );
    const choice = chooseSignInMembership(membership.rows as SignInMembership[]);
    const member = choice.kind === "usable" ? choice.member : undefined;
    const isPlatformAdmin = user.platform_role === "super_admin";
    if (!member && !isPlatformAdmin) {
      // Phase 38: locked in their only usable school by its admin.
      if (choice.kind === "user_locked") throw new Error(ERR_USER_LOCKED);
      // Phase 7 (item 14b): a locked school's users cannot sign in at all.
      if (choice.kind === "school_locked") {
        throw new Error(
          "This school is locked by MaamulTech. Contact the administrator to unlock it.",
        );
      }
      throw new Error(
        "Your school registration is pending approval. You can sign in after MaamulTech approves the school.",
      );
    }

    const token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
    await db().query("delete from app_sessions where expires_at < now()");
    await db().query("delete from auth_attempts where kind = 'login' and key = $1", [loginKey]);
    await db().query(
      "insert into app_sessions (user_id, token_hash, expires_at) values ($1, $2, $3)",
      [user.id, hashToken(token), expiresAt],
    );
    setCookie(COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env["NODE_ENV"] === "production",
      sameSite: "lax",
      path: "/",
      expires: expiresAt,
    });
    if (member)
      await writeAuditLog(member.school_id, user.id, "auth.login", "session", null, {
        role: member.role,
      });
    return {
      user: {
        id: user.id,
        email: user.email,
        user_metadata: {
          username: user.username,
          full_name: user.full_name,
          school_id: member ? member.school_id : "",
          school_name: member ? member.school_name : "",
          school_type: member ? normalizeOrgType(member.school_type) : "school",
          role: member ? member.role : "",
          platform_role: user.platform_role,
        },
      },
    };
  });

export const postgresSignOut = createServerFn({ method: "POST" }).handler(async () => {
  // Activity log first (needs the session); failure must not block sign-out.
  try {
    const user = await sessionUser();
    await writeAuditLog(user.school_id, user.id, "auth.logout", "session", null, {
      role: user.role,
    });
  } catch {
    // Already signed out / session expired.
  }
  const token = getCookie(COOKIE_NAME);
  if (token) await db().query("delete from app_sessions where token_hash = $1", [hashToken(token)]);
  deleteCookie(COOKIE_NAME, { path: "/" });
  return { success: true };
});

/**
 * Phase 29: server truth for the signed-in person. The browser's
 * localStorage session can be stale (previous admin on the same browser,
 * role changed after sign-in); the layout refreshes from here on load and
 * overwrites the local copy, so UI role checks match the cookie session.
 * A super admin viewing a school gets role school_admin + that school
 * (sessionUser override), exactly as every other server function sees them.
 */
export const postgresCurrentSession = createServerFn({ method: "GET" }).handler(async () => {
  const user = await sessionUser();
  // Phase 38: locked out of their only usable school — an auth error, so
  // the layout forgets the local session and clears the cached workspace
  // instead of painting the school from stale localStorage.
  if (!user.school_id && user.platform_role !== "super_admin" && (await isLockedOut(user.id)))
    throw new Error(ERR_USER_LOCKED);
  return {
    user: {
      id: user.id,
      email: displayEmail(user.email),
      user_metadata: {
        username: user.username ?? "",
        full_name: user.full_name,
        school_id: user.school_id ?? "",
        school_name: user.school_name ?? "",
        school_type: normalizeOrgType(user.school_type),
        role: user.role ?? "",
        platform_role: user.platform_role,
      },
    },
  };
});

export const postgresChangePassword = createServerFn({ method: "POST" })
  .inputValidator((data: { currentPassword: string; newPassword: string }) => data)
  .handler(async ({ data }) => {
    const user = await sessionUser();
    if (data.newPassword.length < PASSWORD_MIN_LENGTH) throw new Error(NEW_PASSWORD_MIN_MESSAGE);
    const row = await db().query("select password_hash from app_users where id = $1", [user.id]);
    const stored = (row.rows[0] as { password_hash: string } | undefined)?.password_hash ?? "";
    if (!(await passwordMatches(data.currentPassword, stored)))
      throw new Error("Your current password is not correct.");
    await db().query("update app_users set password_hash = $1 where id = $2", [
      await passwordHash(data.newPassword),
      user.id,
    ]);
    // Sign out every other device.
    await db().query("delete from app_sessions where user_id = $1 and token_hash <> $2", [
      user.id,
      user.token_hash,
    ]);
    return { success: true };
  });

/* -------------------------- email and invitations -------------------------- */

export const postgresVerifyEmail = createServerFn({ method: "POST" })
  .inputValidator((data: { token: string }) => data)
  .handler(async ({ data }) => {
    if (!data.token || data.token.length > 200) throw new Error("Invalid verification link.");
    const client = await db().connect();
    try {
      await client.query("begin");
      const r = await client.query(
        `update auth_tokens set used_at = now()
          where token_hash = $1 and purpose = 'verify_email' and used_at is null and expires_at > now()
          returning user_id`,
        [hashToken(data.token)],
      );
      if (!r.rowCount) throw new Error("This verification link is invalid or has expired.");
      await client.query("update app_users set email_verified_at = now() where id = $1", [
        (r.rows[0] as { user_id: string }).user_id,
      ]);
      await client.query("commit");
      return { success: true };
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

export const postgresResendVerification = createServerFn({ method: "POST" })
  .inputValidator((data: { email: string }) => data)
  .handler(async ({ data }) => {
    const email = data.email.trim().toLowerCase();
    if (!email || !email.includes("@") || email.length > 200)
      throw new Error("Enter a valid email address.");
    if ((await attemptsIn("verify_email", `email:${email}`, 15)) >= 4) throw tooManyError(15);
    await recordAttempt("verify_email", `email:${email}`);
    const found = await db().query(
      "select id,full_name,email_verified_at from app_users where email=$1",
      [email],
    );
    if (
      found.rowCount &&
      !isSyntheticEmail(email) &&
      !(found.rows[0] as { email_verified_at: Date | null }).email_verified_at
    ) {
      const row = found.rows[0] as { id: string; full_name: string };
      const token = await issueAuthToken(row.id, "verify_email");
      const url = appUrl(`/verify-email?token=${encodeURIComponent(token)}`);
      await sendEmail(
        email,
        "Verify your MaamulTech School Hub email",
        `<h2>Email verification</h2><p>Hello ${row.full_name.replace(/[&<>"']/g, "")}, verify your email address to activate your account.</p>${emailButton(url, "Verify email address")}<p>This link expires in 24 hours.</p>`,
      );
    }
    return {
      success: true,
      message: "If this account needs verification, a new verification email has been sent.",
    };
  });

export const postgresRequestPasswordReset = createServerFn({ method: "POST" })
  .inputValidator((data: { email: string }) => data)
  .handler(async ({ data }) => {
    const email = data.email.trim().toLowerCase();
    if (!email || !email.includes("@") || email.length > 200)
      throw new Error("Enter a valid email address.");
    if ((await attemptsIn("password_reset", `email:${email}`, 15)) >= 5) throw tooManyError(15);
    await recordAttempt("password_reset", `email:${email}`);
    const found = await db().query("select id from app_users where email = $1", [email]);
    // Always return the same message to avoid exposing registered email
    // addresses. Phase 28 username-only accounts have no real email, so no
    // reset mail is ever sent to a synthetic address — the school admin
    // resets their password from Users instead.
    if (found.rowCount && !isSyntheticEmail(email)) {
      const userId = (found.rows[0] as { id: string }).id;
      const token = await issueAuthToken(userId, "reset_password");
      const url = appUrl(`/reset-password?token=${encodeURIComponent(token)}`);
      await sendEmail(
        email,
        "Reset your MaamulTech password",
        `<h2>Password reset</h2><p>Use the secure link below to choose a new password.</p>${emailButton(url, "Reset password")}<p>This link expires in one hour. If you did not request this, ignore this email.</p>`,
      );
    }
    return {
      success: true,
      message:
        "If the email is registered, a password reset link has been sent. If your account has no email, ask your school administrator to reset your password.",
    };
  });

export const postgresResetPassword = createServerFn({ method: "POST" })
  .inputValidator((data: { token: string; newPassword: string }) => data)
  .handler(async ({ data }) => {
    if (!data.token || data.token.length > 200) throw new Error("Invalid reset link.");
    if (data.newPassword.length < PASSWORD_MIN_LENGTH) throw new Error(PASSWORD_MIN_MESSAGE);
    const client = await db().connect();
    try {
      await client.query("begin");
      const r = await client.query(
        `update auth_tokens set used_at = now()
          where token_hash = $1 and purpose = 'reset_password' and used_at is null and expires_at > now()
          returning user_id`,
        [hashToken(data.token)],
      );
      if (!r.rowCount) throw new Error("This password reset link is invalid or has expired.");
      const userId = (r.rows[0] as { user_id: string }).user_id;
      await client.query("update app_users set password_hash = $1 where id = $2", [
        await passwordHash(data.newPassword),
        userId,
      ]);
      await client.query("delete from app_sessions where user_id = $1", [userId]);
      await client.query("commit");
      return { success: true };
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

export interface InvitationRow {
  id: string;
  email: string;
  role: string;
  expires_at: string;
  created_at: string;
  accepted_at: string | null;
}

export const postgresListInvitations = createServerFn({ method: "GET" }).handler(
  async (): Promise<InvitationRow[]> => {
    const user = await currentUser();
    if (user.role !== "school_admin")
      throw new Error(`${ERR_FORBIDDEN_PREFIX} to manage invitations.`);
    const r = await withSchool(user.school_id, (client) =>
      client.query(
        `select id,email,role,expires_at,created_at,accepted_at from school_invitations
      where school_id=$1 and revoked_at is null order by created_at desc limit 100`,
        [user.school_id],
      ),
    );
    return (
      r.rows as (Omit<InvitationRow, "expires_at" | "created_at" | "accepted_at"> & {
        expires_at: Date;
        created_at: Date;
        accepted_at: Date | null;
      })[]
    ).map((x) => ({
      ...x,
      email: displayEmail(x.email),
      expires_at: x.expires_at.toISOString(),
      created_at: x.created_at.toISOString(),
      accepted_at: x.accepted_at?.toISOString() ?? null,
    }));
  },
);

export const postgresCreateInvitation = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      role: "teacher" | "cashier" | "parent" | "student" | "school_admin";
      studentIds?: string[];
      classIds?: string[];
    }) => data,
  )
  .handler(async ({ data }) => {
    const user = await currentUser();
    if (user.role !== "school_admin")
      throw new Error(`${ERR_FORBIDDEN_PREFIX} to invite staff, parents or students.`);
    // Phase 28: no email is entered for an invitation. The admin only
    // copies the link; the placeholder below satisfies the NOT NULL column.
    const email = invitePlaceholderEmail();
    if (!["teacher", "cashier", "parent", "student", "school_admin"].includes(data.role))
      throw new Error("Invalid invitation role.");
    const studentIds = [
      ...new Set(
        (data.studentIds ?? []).filter((id) => typeof id === "string" && id.length <= 100),
      ),
    ];
    const classIds = [
      ...new Set((data.classIds ?? []).filter((id) => typeof id === "string" && id.length <= 100)),
    ];
    if (data.role === "parent" && studentIds.length === 0)
      throw new Error("Select at least one child for this parent account.");
    if (data.role === "student" && studentIds.length !== 1)
      throw new Error("Select exactly one student for this student account.");
    if (data.role === "teacher" && classIds.length === 0)
      throw new Error("Select at least one class for this teacher.");
    const inviteToken = randomBytes(32).toString("hex");
    const inviteId = await withSchool(user.school_id, async (client) => {
      if (data.role === "teacher" || data.role === "cashier" || data.role === "student") {
        // Serialize account provisioning with subscription changes and concurrent invitations.
        await client.query("select id from schools where id=$1 for update", [user.school_id]);
        await assertSubscriptionAllowsProvisioning(client, user.school_id);
      }
      if (data.role === "teacher" || data.role === "cashier") {
        const [subscription, members] = await Promise.all([
          client.query("select staff_limit from school_subscriptions where school_id=$1", [
            user.school_id,
          ]),
          client.query(
            `select
            (select count(*)::int from school_memberships where school_id=$1 and status='active' and role in ('teacher','cashier')) +
            (select count(*)::int from school_invitations where school_id=$1 and role in ('teacher','cashier') and accepted_at is null and revoked_at is null and expires_at>now()) as n`,
            [user.school_id],
          ),
        ]);
        const limit =
          (subscription.rows[0] as { staff_limit: number } | undefined)?.staff_limit ?? 50;
        const count = (members.rows[0] as { n: number }).n;
        assertStaffLimit(count, limit);
      }
      if (data.role === "parent" || data.role === "teacher" || data.role === "student") {
        const workspace = await client.query(
          "select app_state->'students' as students, app_state->'classes' as classes from school_workspace_data where school_id=$1",
          [user.school_id],
        );
        const dataRow = workspace.rows[0] as
          { students?: { id: string }[]; classes?: { id: string }[] } | undefined;
        if (data.role === "parent" || data.role === "student") {
          const available = new Set((dataRow?.students ?? []).map((student) => student.id));
          if (studentIds.some((id) => !available.has(id)))
            throw new Error("One or more selected students do not belong to this school.");
          if (data.role === "student") {
            const existing = await client.query(
              `select 1 from school_student_accounts where school_id=$1 and student_id=$2
               union all
               select 1 from school_invitations where school_id=$1 and role='student' and student_ids @> $3::jsonb
                 and accepted_at is null and revoked_at is null and expires_at>now() limit 1`,
              [user.school_id, studentIds[0], JSON.stringify([studentIds[0]])],
            );
            if (existing.rowCount)
              throw new Error(
                "This student already has an account or a pending student invitation.",
              );
          }
        }
        if (data.role === "teacher") {
          const available = new Set((dataRow?.classes ?? []).map((item) => item.id));
          if (classIds.some((id) => !available.has(id)))
            throw new Error("One or more selected classes do not belong to this school.");
        }
      }
      const r = await client.query(
        `insert into school_invitations(school_id,email,role,token_hash,invited_by,expires_at,student_ids,class_ids)
         values($1,$2,$3,$4,$5,now()+interval '7 days',$6::jsonb,$7::jsonb) returning id`,
        [
          user.school_id,
          email,
          data.role,
          hashToken(inviteToken),
          user.id,
          JSON.stringify(data.role === "parent" || data.role === "student" ? studentIds : []),
          JSON.stringify(data.role === "teacher" ? classIds : []),
        ],
      );
      return (r.rows[0] as { id: string }).id;
    });
    const link = appUrl(`/accept-invitation?token=${inviteToken}`);
    // Phase 28: link-only invitation — no email is sent. The admin copies
    // the link and shares it (e.g. WhatsApp).
    return {
      success: true,
      id: inviteId,
      emailSent: false,
      emailMessage: null as string | null,
      invitationUrl: link,
    };
  });

export interface InvitationPreview {
  email: string;
  role: string;
  schoolName: string;
  expiresAt: string;
}

/** Public invitation details, so the accept page can show what is being accepted. */
export const postgresInvitationPreview = createServerFn({ method: "GET" })
  .inputValidator((data: { token: string }) => data)
  .handler(async ({ data }): Promise<InvitationPreview> => {
    if (!data.token || data.token.length > 200) throw new Error("This invitation link is invalid.");
    const r = await db().query(
      `select i.email, i.role, i.expires_at, s.name as school_name
         from school_invitations i join schools s on s.id = i.school_id
        where i.token_hash=$1 and i.accepted_at is null and i.revoked_at is null and i.expires_at>now()`,
      [hashToken(data.token)],
    );
    if (!r.rowCount)
      throw new Error(
        "This invitation link has expired or was already used. Ask the school administrator to send a new invitation.",
      );
    const preview = r.rows[0] as {
      email: string;
      role: string;
      expires_at: Date;
      school_name: string;
    };
    return {
      email: displayEmail(preview.email),
      role: preview.role,
      schoolName: preview.school_name,
      expiresAt: preview.expires_at.toISOString(),
    };
  });

export const postgresAcceptInvitation = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { token: string; username?: string; fullName?: string; password?: string }) => data,
  )
  .handler(async ({ data }) => {
    if (!data.token || data.token.length > 200) throw new Error("Invalid invitation link.");
    const invite = await db().query(
      `select id,school_id,email,role,student_ids,class_ids from school_invitations
        where token_hash=$1 and accepted_at is null and revoked_at is null and expires_at>now()`,
      [hashToken(data.token)],
    );
    if (!invite.rowCount) throw new Error("This invitation is invalid, expired, or already used.");
    const row = invite.rows[0] as {
      id: string;
      school_id: string;
      email: string;
      role: string;
      student_ids: string[];
      class_ids: string[];
    };
    const school = await db().query("select status from schools where id=$1", [row.school_id]);
    if ((school.rows[0] as { status: string } | undefined)?.status !== "active")
      throw new Error("This school is not active. Ask the school administrator for help.");
    let userId: string | null = null;
    let createNewAccount = false;
    let newFullName = "";
    let newPassword = "";
    let newUsername = "";
    let alreadySignedIn = false;
    // Phase 28 link-only invitations carry a synthetic placeholder email:
    // anyone signed in may accept with their existing account, and a new
    // person chooses their own username + password. Legacy invitations
    // with a real email keep the old email-matched behaviour.
    const linkOnly = isSyntheticEmail(row.email);
    try {
      const user = await sessionUser();
      if (!linkOnly && user.email.toLowerCase() !== row.email.toLowerCase())
        throw new Error(`Sign in using ${row.email} to accept this invitation.`);
      userId = user.id;
      alreadySignedIn = true;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Sign in using ")) throw error;
      if (
        !(error instanceof Error) ||
        ![ERR_NO_SESSION, ERR_SESSION_EXPIRED].includes(error.message)
      )
        throw error;
      newPassword = data.password ?? "";
      if (linkOnly) {
        newFullName = (data.fullName ?? "").trim();
        if (!newFullName || newFullName.length > 120)
          throw new Error("Enter your full name to create your MaamulTech account.");
        newUsername = normalizeUsername(data.username);
        const usernameError = validateUsername(newUsername);
        if (usernameError) throw new Error(usernameError);
        if (newPassword.length < PASSWORD_MIN_LENGTH) throw new Error(PASSWORD_MIN_MESSAGE);
        await assertUsernameAvailable((sql, params) => db().query(sql, params), newUsername);
        createNewAccount = true;
      } else {
        const existing = await db().query("select id,password_hash from app_users where email=$1", [
          row.email.toLowerCase(),
        ]);
        if (existing.rowCount) {
          const account = existing.rows[0] as { id: string; password_hash: string };
          if (!(await passwordMatches(newPassword, account.password_hash)))
            throw new Error(
              `An account already exists for ${row.email}. Enter its current password, or sign in first and reopen this invitation.`,
            );
          userId = account.id;
        } else {
          newFullName = (data.fullName ?? "").trim();
          if (!newFullName || newFullName.length > 120)
            throw new Error("Enter your full name to create your MaamulTech account.");
          if (newPassword.length < PASSWORD_MIN_LENGTH) throw new Error(PASSWORD_MIN_MESSAGE);
          createNewAccount = true;
        }
      }
    }
    await withSchool(row.school_id, async (client) => {
      const locked = await client.query(
        "select id from school_invitations where id=$1 and accepted_at is null and revoked_at is null and expires_at>now() for update",
        [row.id],
      );
      if (!locked.rowCount)
        throw new Error("This invitation has already been accepted or has expired.");
      if (createNewAccount) {
        if (linkOnly)
          await assertUsernameAvailable((sql, params) => client.query(sql, params), newUsername);
        const created = await client.query(
          "insert into app_users(email,username,full_name,password_hash,email_verified_at) values($1,$2,$3,$4,now()) returning id",
          [
            linkOnly ? syntheticEmailForUsername(newUsername) : row.email.toLowerCase(),
            linkOnly
              ? newUsername
              : await findFreeUsername(usernameFromEmail(row.email.toLowerCase())),
            newFullName,
            await passwordHash(newPassword),
          ],
        );
        userId = (created.rows[0] as { id: string }).id;
      }
      if (!userId) throw new Error("Could not identify the invited account.");
      await client.query("update school_memberships set is_primary=false where user_id=$1", [
        userId,
      ]);
      await client.query(
        `insert into school_memberships(school_id,user_id,role,status,is_primary)
         values($1,$2,$3,'active',true)
         on conflict(school_id,user_id) do update set role=excluded.role,status='active',is_primary=true`,
        [row.school_id, userId, row.role],
      );
      await client.query(
        "update app_users set email_verified_at=coalesce(email_verified_at,now()) where id=$1",
        [userId],
      );
      if (row.role === "parent" || row.role === "student") {
        const ids = Array.isArray(row.student_ids) ? row.student_ids : [];
        const workspace = await client.query(
          "select app_state->'students' as students from school_workspace_data where school_id=$1",
          [row.school_id],
        );
        const available = new Set(
          ((workspace.rows[0] as { students?: { id: string }[] } | undefined)?.students ?? []).map(
            (student) => student.id,
          ),
        );
        if (!ids.length || ids.some((id) => !available.has(id)))
          throw new Error(
            "A linked student record no longer exists. Ask the school to send a new invitation.",
          );
        if (row.role === "student") {
          await client.query(
            "insert into school_student_accounts(school_id,user_id,student_id) values($1,$2,$3) on conflict (school_id,user_id) do update set student_id=excluded.student_id",
            [row.school_id, userId, ids[0]],
          );
        } else {
          for (const studentId of ids)
            await client.query(
              "insert into school_parent_students(school_id,parent_user_id,student_id) values($1,$2,$3) on conflict do nothing",
              [row.school_id, userId, studentId],
            );
        }
      }
      if (row.role === "teacher") {
        const ids = Array.isArray(row.class_ids) ? row.class_ids : [];
        const workspace = await client.query(
          "select app_state->'classes' as classes from school_workspace_data where school_id=$1",
          [row.school_id],
        );
        const available = new Set(
          ((workspace.rows[0] as { classes?: { id: string }[] } | undefined)?.classes ?? []).map(
            (item) => item.id,
          ),
        );
        if (!ids.length || ids.some((id) => !available.has(id)))
          throw new Error(
            "An assigned class no longer exists. Ask the school to send a new invitation.",
          );
        for (const classId of ids)
          await client.query(
            "insert into school_teacher_classes(school_id,teacher_user_id,class_id) values($1,$2,$3) on conflict do nothing",
            [row.school_id, userId, classId],
          );
      }
      await client.query(
        "update school_invitations set accepted_at=now(),accepted_by=$2 where id=$1",
        [row.id, userId],
      );
      await client.query(
        "insert into school_audit_log(school_id,actor_user_id,action,entity_type,entity_id) values($1,$2,'invitation.accepted','membership',$3)",
        [row.school_id, userId, row.id],
      );
    });
    if (!userId) throw new Error("Could not identify the invited account.");
    if (!alreadySignedIn) {
      // The acceptor just proved who they are with a password (new account or
      // existing account), so sign them in: they land on the invited school
      // dashboard instead of having to sign in again.
      const token = randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
      await db().query("delete from app_sessions where expires_at < now()");
      await db().query(
        "insert into app_sessions (user_id, token_hash, expires_at) values ($1, $2, $3)",
        [userId, hashToken(token), expiresAt],
      );
      setCookie(COOKIE_NAME, token, {
        httpOnly: true,
        secure: process.env["NODE_ENV"] === "production",
        sameSite: "lax",
        path: "/",
        expires: expiresAt,
      });
    }
    return { success: true, signedIn: !alreadySignedIn };
  });

/** Cancel a pending invitation (school administrator only). */
export const postgresRevokeInvitation = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }) => {
    const user = await currentUser();
    if (user.role !== "school_admin")
      throw new Error(`${ERR_FORBIDDEN_PREFIX} to manage invitations.`);
    const r = await db().query(
      "update school_invitations set revoked_at=now() where id=$1 and school_id=$2 and accepted_at is null and revoked_at is null returning id",
      [data.id, user.school_id],
    );
    if (!r.rowCount)
      throw new Error("This invitation cannot be cancelled (already accepted or cancelled).");
    return { success: true };
  });

/**
 * Renew a pending invitation link. The link gets a fresh token and a fresh
 * 7-day expiry, so an old forwarded link stops working. Phase 28: no email
 * is sent for link-only invitations; the admin copies the new link.
 */
export const postgresResendInvitation = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }) => {
    const user = await currentUser();
    if (user.role !== "school_admin")
      throw new Error(`${ERR_FORBIDDEN_PREFIX} to manage invitations.`);
    const r = await db().query(
      `select id,email,role from school_invitations
        where id=$1 and school_id=$2 and accepted_at is null and revoked_at is null`,
      [data.id, user.school_id],
    );
    if (!r.rowCount)
      throw new Error("This invitation cannot be resent (already accepted or cancelled).");
    const row = r.rows[0] as { id: string; email: string; role: string };
    const inviteToken = randomBytes(32).toString("hex");
    await db().query(
      "update school_invitations set token_hash=$1, expires_at=now()+interval '7 days' where id=$2",
      [hashToken(inviteToken), row.id],
    );
    const link = appUrl(`/accept-invitation?token=${inviteToken}`);
    // Phase 28: link-only invitations are never emailed — the admin copies
    // the renewed link. Legacy invitations with a real email still get mail.
    const delivery = isSyntheticEmail(row.email)
      ? { sent: false, reason: null as string | null }
      : await sendEmail(
          row.email,
          `Invitation to join ${user.school_name ?? "a school"} on MaamulTech`,
          `<h2>You are invited to MaamulTech School Hub</h2><p>You have been invited as <strong>${row.role}</strong>.</p>${emailButton(link, "Accept invitation")}<p>This invitation expires in 7 days.</p>`,
        );
    return {
      success: true,
      emailSent: delivery.sent,
      emailMessage: delivery.reason,
      invitationUrl: link,
    };
  });

/**
 * Invite a school administrator (maamule) to one school. Only the platform
 * super admin can do this, from the platform admin page. The invited admin sees
 * and manages only that school's data.
 */
export const postgresCreateSchoolAdminInvitation = createServerFn({ method: "POST" })
  .inputValidator((data: { schoolId: string }) => data)
  .handler(async ({ data }) => {
    const admin = await requireSuperAdmin();
    // Phase 28: link-only — no email is entered or sent.
    const email = invitePlaceholderEmail();
    const school = await db().query("select id,name,status from schools where id=$1", [
      data.schoolId,
    ]);
    if (!school.rowCount) throw new Error("School not found.");
    const schoolRow = school.rows[0] as { id: string; name: string; status: string };
    if (schoolRow.status !== "active")
      throw new Error("Only an active school can receive a school admin invitation.");
    const inviteToken = randomBytes(32).toString("hex");
    const inviteId = await withSchool(data.schoolId, async (client) => {
      const r = await client.query(
        `insert into school_invitations(school_id,email,role,token_hash,invited_by,expires_at,student_ids,class_ids)
         values($1,$2,'school_admin',$3,$4,now()+interval '7 days','[]'::jsonb,'[]'::jsonb) returning id`,
        [data.schoolId, email, hashToken(inviteToken), admin.id],
      );
      return (r.rows[0] as { id: string }).id;
    });
    const link = appUrl(`/accept-invitation?token=${inviteToken}`);
    return {
      success: true,
      id: inviteId,
      emailSent: false,
      emailMessage: null as string | null,
      invitationUrl: link,
    };
  });

/* --------------------------- Phase 18 invitations -------------------------- */
/**
 * Phase 18 (2026-11-27): invitation-only onboarding. Public signup is
 * closed, so new schools and staff join through a single-use link that the
 * administrator shares manually (e.g. WhatsApp). No email is sent: Resend
 * test mode only delivers to one address.
 * - A platform super-admin invites a NEW SCHOOL admin: the invite carries
 *   the new school's name; accepting it creates the school (active) +
 *   admin user + membership, exactly like signup (Phase 9 auto-approve).
 * - A school admin invites STAFF (teacher / cashier) into their own school.
 * Only the SHA-256 hash of the token is stored. Links expire after 7 days
 * and work exactly once.
 */

export type InviteRole = "school_admin" | "teacher" | "cashier";

export interface InviteRow {
  id: string;
  email: string;
  role: string;
  schoolId: string | null;
  schoolName: string | null;
  schoolType?: string;
  expires_at: string;
  created_at: string;
}

export interface InvitePreview {
  email: string;
  role: string;
  schoolName: string | null;
  isNewSchool: boolean;
  expiresAt: string;
}

/** Create an invitation and return the one-time link (shown, never emailed). */
export const postgresCreateInvite = createServerFn({ method: "POST" })
  .inputValidator((data: { role: InviteRole; schoolName?: string; schoolType?: string }) => data)
  .handler(async ({ data }) => {
    // Phase 28: link-only — the admin enters no email, only copies the link.
    const email = invitePlaceholderEmail();
    if (!["school_admin", "teacher", "cashier"].includes(data.role))
      throw new Error("Invalid invitation role.");
    const token = randomBytes(32).toString("hex");
    let inviteId: string;
    if (data.role === "school_admin") {
      // New-school invite: only the platform super-admin may create one.
      const schoolName = (data.schoolName ?? "").trim();
      if (!schoolName || schoolName.length > 160) throw new Error("Enter the new school's name.");
      const admin = await requireSuperAdmin();
      await ensurePhase33();
      const r = await db().query(
        `insert into invitations(token_hash,email,role,school_id,school_name,school_type,invited_by,expires_at)
         values($1,$2,'school_admin',null,$3,$4,$5,now()+interval '7 days') returning id`,
        [hashToken(token), email, schoolName, normalizeOrgType(data.schoolType), admin.id],
      );
      inviteId = (r.rows[0] as { id: string }).id;
    } else {
      const user = await currentUser();
      if (user.role !== "school_admin") throw new Error(`${ERR_FORBIDDEN_PREFIX} to invite staff.`);
      const schoolId = user.school_id;
      inviteId = await withSchool(schoolId, async (client) => {
        // Same staff-limit rule as the existing invitation flow: active
        // teacher/cashier members + pending invites (both invitation
        // tables) must stay within the school's staff limit.
        await client.query("select id from schools where id=$1 for update", [schoolId]);
        await assertSubscriptionAllowsProvisioning(client, schoolId);
        const [subscription, members] = await Promise.all([
          client.query("select staff_limit from school_subscriptions where school_id=$1", [
            schoolId,
          ]),
          client.query(
            `select
            (select count(*)::int from school_memberships where school_id=$1 and status='active' and role in ('teacher','cashier')) +
            (select count(*)::int from school_invitations where school_id=$1 and role in ('teacher','cashier') and accepted_at is null and revoked_at is null and expires_at>now()) +
            (select count(*)::int from invitations where school_id=$1 and role in ('teacher','cashier') and used_at is null and expires_at>now()) as n`,
            [schoolId],
          ),
        ]);
        const limit =
          (subscription.rows[0] as { staff_limit: number } | undefined)?.staff_limit ?? 50;
        const count = (members.rows[0] as { n: number }).n;
        assertStaffLimit(count, limit);
        const r = await client.query(
          `insert into invitations(token_hash,email,role,school_id,school_name,invited_by,expires_at)
           values($1,$2,$3,$4,null,$5,now()+interval '7 days') returning id`,
          [hashToken(token), email, data.role, schoolId, user.id],
        );
        return (r.rows[0] as { id: string }).id;
      });
    }
    return { success: true, id: inviteId, invitationUrl: appUrl(`/invite/${token}`) };
  });

/** Pending invitations the caller may manage (super-admin: new-school ones). */
export const postgresListInvites = createServerFn({ method: "GET" }).handler(
  async (): Promise<InviteRow[]> => {
    const user = await sessionUser();
    let r;
    if (user.platform_role === "super_admin" && !user.school_id) {
      r = await db().query(
        `select id,email,role,school_id,school_name,school_type,expires_at,created_at from invitations
          where school_id is null and used_at is null and expires_at>now()
          order by created_at desc limit 100`,
      );
    } else {
      if (!user.school_id || user.role !== "school_admin")
        throw new Error(`${ERR_FORBIDDEN_PREFIX} to manage invitations.`);
      r = await db().query(
        `select id,email,role,school_id,school_name,school_type,expires_at,created_at from invitations
          where school_id=$1 and used_at is null and expires_at>now()
          order by created_at desc limit 100`,
        [user.school_id],
      );
    }
    return (
      r.rows as (Omit<InviteRow, "expires_at" | "created_at" | "schoolId" | "schoolName"> & {
        school_id: string | null;
        school_name: string | null;
        school_type: string | null;
        expires_at: Date;
        created_at: Date;
      })[]
    ).map((x) => ({
      id: x.id,
      email: displayEmail(x.email),
      role: x.role,
      schoolId: x.school_id,
      schoolName: x.school_name,
      schoolType: normalizeOrgType(x.school_type),
      expires_at: x.expires_at.toISOString(),
      created_at: x.created_at.toISOString(),
    }));
  },
);

/** Public invitation details, so the accept page can show what is being accepted. */
export const postgresInvitePreview = createServerFn({ method: "GET" })
  .inputValidator((data: { token: string }) => data)
  .handler(async ({ data }): Promise<InvitePreview> => {
    if (!data.token || data.token.length > 200) throw new Error("This invitation link is invalid.");
    const r = await db().query(
      `select i.email, i.role, i.school_id, i.school_name, i.expires_at, s.name as existing_school_name
         from invitations i left join schools s on s.id = i.school_id
        where i.token_hash=$1 and i.used_at is null and i.expires_at>now()`,
      [hashToken(data.token)],
    );
    if (!r.rowCount)
      throw new Error(
        "This invitation link has expired or was already used. Ask the administrator to send a new invitation.",
      );
    const row = r.rows[0] as {
      email: string;
      role: string;
      school_id: string | null;
      school_name: string | null;
      expires_at: Date;
      existing_school_name: string | null;
    };
    return {
      email: displayEmail(row.email),
      role: row.role,
      schoolName: row.school_name ?? row.existing_school_name ?? null,
      isNewSchool: row.school_id === null,
      expiresAt: row.expires_at.toISOString(),
    };
  });

/**
 * Accept an invitation: creates the account (or attaches the invited role
 * to an existing account after a password check), creates the school for a
 * new-school invite, marks the token used — all in one transaction, so a
 * link can never be accepted twice. The acceptor then signs in on the
 * login page with the returned username.
 */
export const postgresAcceptInvite = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { token: string; username?: string; fullName?: string; password?: string }) => data,
  )
  .handler(async ({ data }) => {
    if (!data.token || data.token.length > 200) throw new Error("Invalid invitation link.");
    const password = data.password ?? "";
    const client = await db().connect();
    try {
      await client.query("begin");
      const found = await client.query(
        `select id,email,role,school_id,school_name,school_type from invitations
          where token_hash=$1 and used_at is null and expires_at>now() for update`,
        [hashToken(data.token)],
      );
      if (!found.rowCount) throw new Error("This invitation is invalid, expired, or already used.");
      const invite = found.rows[0] as {
        id: string;
        email: string;
        role: string;
        school_id: string | null;
        school_name: string | null;
        school_type: string | null;
      };
      const email = invite.email.toLowerCase();
      if (invite.school_id) {
        const school = await client.query("select status from schools where id=$1", [
          invite.school_id,
        ]);
        if ((school.rows[0] as { status: string } | undefined)?.status !== "active")
          throw new Error("This school is not active. Ask the school administrator for help.");
      }
      // Resolve the account. Phase 28 link-only invitations (synthetic
      // placeholder email): a signed-in user accepts with their existing
      // account; a new person chooses their own username + password.
      // Legacy invitations with a real email keep the old behaviour.
      const linkOnly = isSyntheticEmail(email);
      let userId: string | null = null;
      let createNewAccount = false;
      let chosenUsername = "";
      try {
        const user = await sessionUser();
        if (!linkOnly && user.email.toLowerCase() !== email)
          throw new Error(`Sign in using ${email} to accept this invitation.`);
        userId = user.id;
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("Sign in using ")) throw error;
        if (
          !(error instanceof Error) ||
          ![ERR_NO_SESSION, ERR_SESSION_EXPIRED].includes(error.message)
        )
          throw error;
        if (linkOnly) {
          if (password.length < PASSWORD_MIN_LENGTH) throw new Error(PASSWORD_MIN_MESSAGE);
          const fullName = (data.fullName ?? "").trim();
          if (!fullName || fullName.length > 120)
            throw new Error("Enter your full name to create your MaamulTech account.");
          chosenUsername = normalizeUsername(data.username);
          const usernameError = validateUsername(chosenUsername);
          if (usernameError) throw new Error(usernameError);
          await assertUsernameAvailable((sql, params) => client.query(sql, params), chosenUsername);
          createNewAccount = true;
        } else {
          const existing = await client.query(
            "select id,password_hash from app_users where email=$1",
            [email],
          );
          if (existing.rowCount) {
            if (password.length < PASSWORD_MIN_LENGTH)
              throw new Error("Enter your current password to accept this invitation.");
            const account = existing.rows[0] as { id: string; password_hash: string };
            if (!(await passwordMatches(password, account.password_hash)))
              throw new Error(
                `An account already exists for ${email}. Enter its current password, or sign in first and reopen this invitation.`,
              );
            userId = account.id;
          } else {
            if (password.length < PASSWORD_MIN_LENGTH) throw new Error(PASSWORD_MIN_MESSAGE);
            const fullName = (data.fullName ?? "").trim();
            if (!fullName || fullName.length > 120)
              throw new Error("Enter your full name to create your MaamulTech account.");
            createNewAccount = true;
          }
        }
      }
      let username = "";
      if (createNewAccount) {
        username = linkOnly ? chosenUsername : await findFreeUsername(usernameFromEmail(email));
        const created = await client.query(
          "insert into app_users(email,username,full_name,password_hash,email_verified_at) values($1,$2,$3,$4,now()) returning id",
          [
            linkOnly ? syntheticEmailForUsername(username) : email,
            username,
            (data.fullName ?? "").trim(),
            await passwordHash(password),
          ],
        );
        userId = (created.rows[0] as { id: string }).id;
      }
      if (!userId) throw new Error("Could not identify the invited account.");
      let schoolId = invite.school_id;
      if (!schoolId) {
        // New-school invite: create the school exactly like signup —
        // active immediately (Phase 9 auto-approve), trial subscription.
        const schoolName = (invite.school_name ?? "").trim();
        const slugBase =
          schoolName
            .toLowerCase()
            .normalize("NFKD")
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
            .slice(0, 42) || "school";
        const slug = `${slugBase}-${randomBytes(3).toString("hex")}`;
        const school = await client.query(
          "insert into schools (name, slug, email, status, type) values ($1, $2, $3, 'active', $4) returning id",
          [schoolName, slug, displayEmail(email), normalizeOrgType(invite.school_type)],
        );
        schoolId = (school.rows[0] as { id: string }).id;
        await client.query(
          "insert into school_applications (school_id, requested_by) values ($1, $2)",
          [schoolId, userId],
        );
        await client.query(
          "insert into school_subscriptions (school_id, plan, billing_cycle, status) values ($1, 'trial', 'free', 'trial')",
          [schoolId],
        );
      }
      await client.query("select set_config('app.school_id', $1, true)", [schoolId]);
      await client.query("update school_memberships set is_primary=false where user_id=$1", [
        userId,
      ]);
      await client.query(
        `insert into school_memberships(school_id,user_id,role,status,is_primary)
         values($1,$2,$3,'active',true)
         on conflict(school_id,user_id) do update set role=excluded.role,status='active',is_primary=true`,
        [schoolId, userId, invite.role],
      );
      await client.query(
        "update app_users set email_verified_at=coalesce(email_verified_at,now()) where id=$1",
        [userId],
      );
      await client.query("update invitations set used_at=now() where id=$1", [invite.id]);
      await client.query("commit");
      if (!username) {
        const row = await db().query("select username from app_users where id=$1", [userId]);
        username = (row.rows[0] as { username: string } | undefined)?.username ?? "";
      }
      return { success: true, username, schoolId, role: invite.role };
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      if ((error as { code?: string }).code === "23505") throw new Error(USERNAME_TAKEN_MESSAGE);
      throw error;
    } finally {
      client.release();
    }
  });

/** Cancel a pending invitation. Only its hash is stored, so a lost link
 *  cannot be shown again — cancelling lets the administrator create a
 *  fresh one. */
export const postgresRevokeInvite = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }) => {
    const user = await sessionUser();
    let r;
    if (user.platform_role === "super_admin" && !user.school_id) {
      r = await db().query(
        "delete from invitations where id=$1 and school_id is null and used_at is null returning id",
        [data.id],
      );
    } else {
      if (!user.school_id || user.role !== "school_admin")
        throw new Error(`${ERR_FORBIDDEN_PREFIX} to manage invitations.`);
      r = await db().query(
        "delete from invitations where id=$1 and school_id=$2 and used_at is null returning id",
        [data.id, user.school_id],
      );
    }
    if (!r.rowCount)
      throw new Error("This invitation cannot be cancelled (already accepted or cancelled).");
    return { success: true };
  });

/* ------------------------------ school workspace ----------------------------- */

export interface LoadResult {
  state: AppState | null;
  version: number;
}
export type SaveResult =
  | { ok: true; version: number }
  | { ok: false; conflict: true; state: AppState | null; version: number };

export const postgresLoadSchoolData = createServerFn({ method: "GET" }).handler(
  async (): Promise<LoadResult> => {
    const user = await currentUser();
    if (!canReadWorkspace(user.role))
      throw new Error(`${ERR_FORBIDDEN_PREFIX} to open the school workspace.`);
    return withSchool(user.school_id, async (client) => {
      const result = await client.query(
        "select app_state, version from school_workspace_data where school_id = $1",
        [user.school_id],
      );
      const row = result.rows[0] as { app_state: AppState; version: number } | undefined;
      let linkedStudentIds: string[] = [];
      let linkedClassIds: string[] = [];
      if (user.role === "student") {
        const links = await client.query(
          "select student_id from school_student_accounts where school_id=$1 and user_id=$2",
          [user.school_id, user.id],
        );
        linkedStudentIds = (links.rows as { student_id: string }[]).map((link) => link.student_id);
      } else if (user.role === "parent") {
        const links = await client.query(
          "select student_id from school_parent_students where school_id=$1 and parent_user_id=$2",
          [user.school_id, user.id],
        );
        linkedStudentIds = (links.rows as { student_id: string }[]).map((link) => link.student_id);
      } else if (user.role === "teacher") {
        const links = await client.query(
          "select class_id from school_teacher_classes where school_id=$1 and teacher_user_id=$2",
          [user.school_id, user.id],
        );
        linkedClassIds = (links.rows as { class_id: string }[]).map((link) => link.class_id);
      }
      return {
        state: row?.app_state
          ? projectWorkspaceForRole(
              // Workspace name starts empty; the official name from the
              // schools row (set at invite/creation) fills the gap so
              // invited staff always see the school name.
              withOfficialSchoolName(row.app_state, user.school_name),
              user.role,
              linkedStudentIds,
              linkedClassIds,
              user.email,
            )
          : null,
        version: row?.version ?? 0,
      };
    });
  },
);

function removedCounts(prev: AppState | null, next: AppState): Record<string, number> {
  const out: Record<string, number> = {};
  if (!prev) return out;
  for (const key of LIST_KEYS) {
    const before = ((prev as unknown as Record<string, unknown[]>)[key] ?? []).length;
    const after = ((next as unknown as Record<string, unknown[]>)[key] ?? []).length;
    if (after < before) out[key] = before - after;
  }
  return out;
}

async function syncFinancialRecords(client: PoolClient, schoolId: string, state: AppState) {
  // Replace the school's normalized financial snapshot inside the same save transaction.
  // The JSONB workspace remains the compatibility source for the existing UI.
  await client.query("delete from school_payments where school_id=$1", [schoolId]);
  await client.query("delete from school_invoices where school_id=$1", [schoolId]);
  for (const invoice of state.invoices ?? []) {
    const total = invoiceTotals(invoice).total;
    await client.query(
      `insert into school_invoices(school_id,id,invoice_number,student_id,invoice_date,total,payload)
       values($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [
        schoolId,
        invoice.id,
        invoice.number || invoice.id,
        invoice.studentId || "",
        invoice.date || null,
        total,
        JSON.stringify(invoice),
      ],
    );
  }
  for (const payment of state.payments ?? []) {
    await client.query(
      `insert into school_payments(school_id,id,payment_number,invoice_id,amount,payment_date,method,payload)
       values($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
      [
        schoolId,
        payment.id,
        payment.number || payment.id,
        payment.invoiceId,
        Number(payment.amount || 0),
        payment.date || null,
        payment.method || "Cash",
        JSON.stringify(payment),
      ],
    );
  }
}

/** Keep the official schools-row name in step with an admin rename in
 *  Settings, so invite previews and the admin list never show a stale
 *  name. Staff saves and blank names never touch it. */
async function syncOfficialSchoolName(
  client: PoolClient,
  user: { role: string; school_id: string; school_name: string | null },
  next: AppState,
) {
  const name = next.school?.name?.trim();
  if (user.role !== "school_admin" || !name || name === user.school_name) return;
  await client.query("update schools set name=$2, updated_at=now() where id=$1", [
    user.school_id,
    name,
  ]);
}

/** Today in Somalia (school timezone), YYYY-MM-DD — Phase 38 as-of date. */
function todayMogadishu(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Mogadishu",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export const postgresSaveSchoolData = createServerFn({ method: "POST" })
  .inputValidator((data: { state: AppState; baseVersion: number }) => data)
  .handler(async ({ data }): Promise<SaveResult> => {
    const user = await currentUser();
    const submitted = validateState(data.state);
    const baseVersion = Number.isInteger(data.baseVersion) ? data.baseVersion : -1;

    return withSchool(user.school_id, async (client) => {
      const current = await client.query(
        "select app_state, version from school_workspace_data where school_id = $1 for update",
        [user.school_id],
      );
      const row = current.rows[0] as { app_state: AppState; version: number } | undefined;
      let linkedClassIds: string[] = [];
      let linkedStudentIds: string[] = [];
      if (user.role === "teacher") {
        const links = await client.query(
          "select class_id from school_teacher_classes where school_id=$1 and teacher_user_id=$2",
          [user.school_id, user.id],
        );
        linkedClassIds = (links.rows as { class_id: string }[]).map((link) => link.class_id);
      } else if (user.role === "student") {
        const links = await client.query(
          "select student_id from school_student_accounts where school_id=$1 and user_id=$2",
          [user.school_id, user.id],
        );
        linkedStudentIds = (links.rows as { student_id: string }[]).map((link) => link.student_id);
      } else if (user.role === "parent") {
        const links = await client.query(
          "select student_id from school_parent_students where school_id=$1 and parent_user_id=$2",
          [user.school_id, user.id],
        );
        linkedStudentIds = (links.rows as { student_id: string }[]).map((link) => link.student_id);
      }
      // Phase 8: link the teacher account to its employee record (by email)
      // so a teacher can only change their own attendance, assignments and
      // submissions. Null when no employee record matches the account.
      const ownEmployeeId =
        user.role === "teacher"
          ? ((row?.app_state?.employees ?? []).find(
              (e) =>
                isTeacherEmployee(e) &&
                typeof e.email === "string" &&
                e.email.toLowerCase() === user.email.toLowerCase(),
            )?.id ?? null)
          : null;
      // Name/logo persist unless explicitly removed: a stale or empty
      // client copy (e.g. a newly invited staff member's first save, or a
      // Settings form opened before the logo was uploaded) must not wipe
      // the saved branding. Blank workspace name also inherits the
      // official schools-row name.
      let next = withOfficialSchoolName(
        row
          ? withPreservedBranding(
              row.app_state,
              preserveRestrictedWorkspace(
                row.app_state,
                submitted,
                user.role,
                linkedClassIds,
                ownEmployeeId,
              ),
            )
          : submitted,
        user.school_name,
      );
      if (!row) {
        if (user.role === "school_admin") {
          if ((next.students?.length ?? 0) > 0) {
            await client.query("select id from schools where id=$1 for update", [user.school_id]);
            await assertSubscriptionAllowsProvisioning(client, user.school_id);
          }
          const subscription = await client.query(
            "select student_limit from school_subscriptions where school_id=$1",
            [user.school_id],
          );
          const limit =
            (subscription.rows[0] as { student_limit: number } | undefined)?.student_limit ?? 500;
          assertStudentLimit(0, next.students?.length ?? 0, limit);
        }
        if (user.role !== "school_admin")
          throw new Error(`${ERR_FORBIDDEN_PREFIX} to create the school workspace.`);
        // Phase 38: 3 fully-absent weeks deactivate, even on first save.
        next = applyAutoDeactivation(next, user.school_type, todayMogadishu()).state;
        await client.query(
          "insert into school_workspace_data (school_id, app_state, version) values ($1, $2::jsonb, 1)",
          [user.school_id, JSON.stringify(next)],
        );
        await syncFinancialRecords(client, user.school_id, next);
        await syncOfficialSchoolName(client, user, next);
        await client.query(
          `insert into school_audit_log (school_id, actor_user_id, action, entity_type, details) values ($1, $2, 'workspace.create', 'workspace', $3::jsonb)`,
          [user.school_id, user.id, JSON.stringify({ role: user.role })],
        );
        return { ok: true, version: 1 };
      }

      // Someone else saved since this device last synced: do not overwrite, hand back the newer copy.
      if (baseVersion !== row.version)
        return {
          ok: false,
          conflict: true,
          state: projectWorkspaceForRole(
            row.app_state,
            user.role,
            linkedStudentIds,
            linkedClassIds,
            user.email,
          ),
          version: row.version,
        };

      const changed = assertWritable(user.role, row.app_state, next);
      // Phase 38: system deactivation runs AFTER the role check — a
      // teacher saving the register that completes 3 absent weeks must
      // not be refused for "changing students"; the system does it.
      const auto = applyAutoDeactivation(next, user.school_type, todayMogadishu());
      next = auto.state;
      if (changed.length === 0 && auto.deactivated.length === 0)
        return { ok: true, version: row.version };
      if (user.role === "school_admin" && changed.includes("students")) {
        const currentStudentCount = row.app_state?.students?.length ?? 0;
        const nextStudentCount = next.students?.length ?? 0;
        if (nextStudentCount > currentStudentCount) {
          await client.query("select id from schools where id=$1 for update", [user.school_id]);
          await assertSubscriptionAllowsProvisioning(client, user.school_id);
          const subscription = await client.query(
            "select student_limit from school_subscriptions where school_id=$1",
            [user.school_id],
          );
          const limit =
            (subscription.rows[0] as { student_limit: number } | undefined)?.student_limit ?? 500;
          assertStudentLimit(currentStudentCount, nextStudentCount, limit);
        }
      }

      const removed = removedCounts(row.app_state, next);
      const bigDrop = Object.entries(removed).some(([key, n]) => {
        const before = ((row.app_state as unknown as Record<string, unknown[]>)[key] ?? []).length;
        return before >= 5 && n / before >= 0.5;
      });
      const last = await client.query(
        "select max(created_at) as at from school_workspace_backups where school_id = $1",
        [user.school_id],
      );
      const lastAt = (last.rows[0] as { at: Date | null }).at;
      if (bigDrop || !lastAt || Date.now() - lastAt.getTime() > BACKUP_EVERY_MS) {
        await client.query(
          "insert into school_workspace_backups (school_id, version, app_state, reason) values ($1, $2, $3::jsonb, $4)",
          [
            user.school_id,
            row.version,
            JSON.stringify(row.app_state),
            bigDrop ? "before-large-deletion" : "periodic",
          ],
        );
        await client.query(
          `delete from school_workspace_backups where school_id = $1
             and id not in (select id from school_workspace_backups where school_id = $1 order by created_at desc limit ${BACKUPS_KEPT})`,
          [user.school_id],
        );
      }

      const version = row.version + 1;
      await client.query(
        "update school_workspace_data set app_state = $2::jsonb, version = $3, updated_at = now() where school_id = $1",
        [user.school_id, JSON.stringify(next), version],
      );
      await syncFinancialRecords(client, user.school_id, next);
      await syncOfficialSchoolName(client, user, next);
      await client.query(
        `insert into school_audit_log (school_id, actor_user_id, action, entity_type, entity_id, details)
         values ($1, $2, 'workspace.save', 'workspace', $3, $4::jsonb)`,
        [
          user.school_id,
          user.id,
          String(version),
          JSON.stringify({
            role: user.role,
            changed,
            ...(auto.deactivated.length
              ? { autoDeactivated: auto.deactivated.map((st) => st.id) }
              : {}),
            removed,
            ...diffWorkspace(row.app_state, next),
          }),
        ],
      );
      return { ok: true, version };
    });
  });

/* --------------------------- OCR result-sheet reading --------------------------- */

export type { ExtractedResultRow } from "./ocr/parse";

const OCR_ALLOWED_MIME = ["image/jpeg", "image/png", "application/pdf"];
const OCR_MAX_BYTES = 6 * 1024 * 1024;
const OCR_HOURLY_LIMIT = 20;

/**
 * Reads a result sheet (JPG, PNG or PDF) with the configured OCR provider (OCR_PROVIDER: openai,
 * gemini, azure or tesseract; see src/lib/ocr) and returns the rows it sees.
 * It saves nothing: the teacher reviews the rows in the browser and saves through the normal
 * workspace save, which keeps the usual role checks.
 */
export const postgresExtractResults = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { mime: string; data: string; subject: string; className: string; maxMarks: number }) =>
      data,
  )
  .handler(async ({ data }): Promise<{ rows: ExtractedResultRow[] }> => {
    const user = await currentUser();
    if (user.role !== "school_admin" && user.role !== "teacher")
      throw new Error(`${ERR_FORBIDDEN_PREFIX} to import results.`);

    if (!ocrConfigured())
      throw new Error(
        "Reading result sheets is not set up on this server (set OCR_PROVIDER and its API key). You can still type marks by hand.",
      );
    if (!OCR_ALLOWED_MIME.includes(data.mime)) throw new Error("Upload a JPG, PNG or PDF file.");
    const payload = String(data.data ?? "");
    if (!payload || !/^[A-Za-z0-9+/=]+$/.test(payload))
      throw new Error("The file could not be read.");
    if (Math.floor((payload.length * 3) / 4) > OCR_MAX_BYTES)
      throw new Error("The file is too large. Use a file under 6 MB.");

    if ((await attemptsIn("ai-results", `user:${user.id}`, 60)) >= OCR_HOURLY_LIMIT)
      throw tooManyError(60);
    await recordAttempt("ai-results", `user:${user.id}`);

    try {
      return {
        rows: await readResultSheet({
          mime: data.mime,
          data: payload,
          subject: data.subject,
          className: data.className,
          maxMarks: data.maxMarks,
        }),
      };
    } catch (error) {
      if (error instanceof OcrError) throw new Error(error.message);
      throw error;
    }
  });

/* ------------------------------ platform admin ------------------------------- */

/* ------------------------------ file uploads ------------------------------ */

export interface UploadedFileRow {
  id: string;
  schoolId: string;
  name: string;
  mime: string;
  size: number;
  category: string;
  studentId: string | null;
  uploadedBy: string;
  createdAt: string;
}

function uploadedFileRow(row: Record<string, unknown>): UploadedFileRow {
  return {
    id: String(row["id"]),
    schoolId: String(row["school_id"]),
    name: String(row["name"]),
    mime: String(row["mime"]),
    size: Number(row["size"] ?? 0),
    category: String(row["category"]),
    studentId: (row["student_id"] as string | null) ?? null,
    uploadedBy: String(row["uploaded_by"] ?? ""),
    createdAt: (row["created_at"] as Date).toISOString(),
  };
}

/** Phase 7 (item 6): upload a real file. The bytes go to disk under
 *  UPLOADS_DIR/<schoolId>/; only metadata is stored in `uploaded_files`. */
export const postgresUploadFile = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      name: string;
      mime: string;
      data: string;
      category: string;
      studentId?: string | null;
    }) => data,
  )
  .handler(async ({ data }): Promise<UploadedFileRow> => {
    const user = await currentUser();
    // Phase 29: uploads are staff work (admin documents/logo, teacher photo).
    assertRoleIn(user, ["school_admin", "teacher"], "to upload files");
    const name = (data.name ?? "").trim().slice(0, 200);
    if (!name) throw new Error("Enter a file name.");
    if (typeof data.data !== "string" || !data.data) throw new Error("No file data received.");
    const bytes = Buffer.from(data.data, "base64");
    if (bytes.length === 0 || bytes.length > MAX_UPLOAD_BYTES)
      throw new Error("File must be between 1 byte and 10 MB.");
    const mime = (data.mime || "application/octet-stream").slice(0, 100);
    const category = (data.category || "Documents").trim().slice(0, 60);
    const studentId = data.studentId || null;
    const stored = storedFileName(name);
    const dir = path.join(uploadsDir(), user.school_id);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, stored), bytes);
    try {
      const inserted = await db().query(
        `insert into uploaded_files(school_id,name,mime,size,category,student_id,uploaded_by,stored_name)
         values($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
        [user.school_id, name, mime, bytes.length, category, studentId, user.full_name, stored],
      );
      return uploadedFileRow(inserted.rows[0] as Record<string, unknown>);
    } catch (error) {
      await unlink(path.join(dir, stored)).catch(() => undefined);
      throw error;
    }
  });

/** List this school's uploaded files, newest first. */
export const postgresListFiles = createServerFn({ method: "GET" }).handler(
  async (): Promise<UploadedFileRow[]> => {
    const user = await currentUser();
    assertSchoolAdmin(user, "to list school files");
    const r = await db().query(
      "select * from uploaded_files where school_id=$1 order by created_at desc limit 500",
      [user.school_id],
    );
    return (r.rows as Record<string, unknown>[]).map(uploadedFileRow);
  },
);

/** Download one file (base64). The browser turns it into a download / image. */
export const postgresDownloadFile = createServerFn({ method: "GET" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }): Promise<{ name: string; mime: string; data: string }> => {
    const user = await currentUser();
    const r = await db().query("select * from uploaded_files where id=$1 and school_id=$2", [
      data.id,
      user.school_id,
    ]);
    const row = r.rows[0] as Record<string, unknown> | undefined;
    if (!row) throw new Error("File not found.");
    const bytes = await readFile(
      path.join(uploadsDir(), user.school_id, String(row["stored_name"])),
    ).catch(() => {
      throw new Error("The file is missing from the server disk.");
    });
    return {
      name: String(row["name"]),
      mime: String(row["mime"]),
      data: bytes.toString("base64"),
    };
  });

/** Delete a file's metadata row and its bytes from disk. */
export const postgresDeleteFile = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }) => {
    const user = await currentUser();
    if (user.role !== "school_admin")
      throw new Error("Only the school administrator can delete uploaded files.");
    const r = await db().query(
      "delete from uploaded_files where id=$1 and school_id=$2 returning stored_name",
      [data.id, user.school_id],
    );
    const row = r.rows[0] as { stored_name: string } | undefined;
    if (!row) throw new Error("File not found.");
    await unlink(path.join(uploadsDir(), user.school_id, row.stored_name)).catch(() => undefined);
    return { success: true };
  });

/* --------------------------- Phase 14: Backup & Restore --------------------------- */

export type { BackupRow } from "./backup";

/** Backups are the school administrator's job (a super admin who entered a
 *  school acts as that school's admin — see sessionUser). */
function requireBackupAdmin(user: { role: string }): void {
  if (user.role !== "school_admin")
    throw new Error("Only the school administrator can use backups.");
}

function backupRow(row: Record<string, unknown>): BackupRow {
  const createdAt = row["created_at"];
  return {
    id: String(row["id"]),
    version: Number(row["version"]),
    reason: String(row["reason"]),
    createdAt: createdAt instanceof Date ? createdAt.toISOString() : String(createdAt ?? ""),
    sizeBytes: Number(row["size_bytes"] ?? 0),
  };
}

/** Insert one backup row for this school (same shape the save path writes). */
async function insertBackupRow(
  client: PoolClient,
  schoolId: string,
  version: number,
  appState: AppState,
  reason: string,
): Promise<void> {
  await client.query(
    "insert into school_workspace_backups (school_id, version, app_state, reason) values ($1, $2, $3::jsonb, $4)",
    [schoolId, version, JSON.stringify(appState), reason],
  );
}

/** Keep only the newest BACKUPS_KEPT rows for this school. */
async function pruneBackups(client: PoolClient, schoolId: string): Promise<void> {
  await client.query(
    `delete from school_workspace_backups where school_id = $1
       and id not in (select id from school_workspace_backups where school_id = $1 order by created_at desc limit ${BACKUPS_KEPT})`,
    [schoolId],
  );
}

/**
 * Replace the school's live workspace with `state`. The caller must have
 * validated `state` already. Runs inside one transaction: a safety backup of
 * the current data (reason "before-restore") is written FIRST, so a restore
 * can always be undone; only then is the workspace overwritten. On any
 * failure the transaction rolls back and live data is untouched.
 */
async function restoreWorkspace(
  client: PoolClient,
  user: { id: string; school_id: string },
  state: AppState,
  backupMeta: { backupId: string; reason: string; createdAt: string },
): Promise<number> {
  const current = await client.query(
    "select app_state, version from school_workspace_data where school_id = $1 for update",
    [user.school_id],
  );
  const row = current.rows[0] as { app_state: AppState; version: number } | undefined;
  if (!row) throw new Error("No school data to restore over yet.");
  // Safety net first: the current data becomes a backup of its own.
  await insertBackupRow(client, user.school_id, row.version, row.app_state, "before-restore");
  const version = row.version + 1;
  await client.query(
    "update school_workspace_data set app_state = $2::jsonb, version = $3, updated_at = now() where school_id = $1",
    [user.school_id, JSON.stringify(state), version],
  );
  await syncFinancialRecords(client, user.school_id, state);
  await pruneBackups(client, user.school_id);
  await client.query(
    `insert into school_audit_log (school_id, actor_user_id, action, entity_type, entity_id, details)
     values ($1, $2, 'workspace.restore', 'workspace', $3, $4::jsonb)`,
    [
      user.school_id,
      user.id,
      backupMeta.backupId,
      JSON.stringify({
        backupReason: backupMeta.reason,
        backupCreatedAt: backupMeta.createdAt,
        restoredVersion: version,
      }),
    ],
  );
  return version;
}

/** List this school's automatic backups, newest first (no workspace data). */
export const postgresListBackups = createServerFn({ method: "GET" }).handler(
  async (): Promise<BackupRow[]> => {
    const user = await currentUser();
    requireBackupAdmin(user);
    // Phase 18.1: the query MUST run inside withSchool. The backups table
    // has forced row-level security (school_id = current_school_id()), so
    // a bare pool query sees no rows at all — the live Backup list was
    // always empty. postgresCreateBackup already did this correctly.
    return withSchool(user.school_id, async (client) => {
      const r = await client.query(
        `select id, version, reason, created_at, octet_length(app_state::text)::int as size_bytes
         from school_workspace_backups where school_id = $1 order by created_at desc limit 100`,
        [user.school_id],
      );
      return (r.rows as Record<string, unknown>[]).map(backupRow);
    });
  },
);

/** Take a backup of the current workspace right now. */
export const postgresCreateBackup = createServerFn({ method: "POST" }).handler(
  async (): Promise<BackupRow> => {
    const user = await currentUser();
    requireBackupAdmin(user);
    return withSchool(user.school_id, async (client) => {
      const current = await client.query(
        "select app_state, version from school_workspace_data where school_id = $1",
        [user.school_id],
      );
      const row = current.rows[0] as { app_state: AppState; version: number } | undefined;
      if (!row) throw new Error("No school data to back up yet.");
      await insertBackupRow(client, user.school_id, row.version, row.app_state, "manual");
      await pruneBackups(client, user.school_id);
      const created = await client.query(
        `select id, version, reason, created_at, octet_length(app_state::text)::int as size_bytes
           from school_workspace_backups where school_id = $1 and reason = 'manual'
          order by id desc limit 1`,
        [user.school_id],
      );
      return backupRow(created.rows[0] as Record<string, unknown>);
    });
  },
);

/** Download one backup as a JSON file (base64). The browser turns it into a file. */
export const postgresDownloadBackup = createServerFn({ method: "GET" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }): Promise<{ name: string; mime: string; data: string }> => {
    const user = await currentUser();
    requireBackupAdmin(user);
    // Phase 18.1: same forced-RLS trap as the list above — without the
    // school context this query saw no rows and every download failed
    // with "Backup not found".
    const row = await withSchool(user.school_id, async (client) => {
      const r = await client.query(
        "select * from school_workspace_backups where id = $1 and school_id = $2",
        [data.id, user.school_id],
      );
      return r.rows[0] as Record<string, unknown> | undefined;
    });
    if (!row) throw new Error("Backup not found.");
    const createdAt = row["created_at"];
    const file = buildBackupFile({
      id: String(row["id"]),
      schoolId: user.school_id,
      version: Number(row["version"]),
      reason: String(row["reason"]),
      createdAt: createdAt instanceof Date ? createdAt.toISOString() : String(createdAt ?? ""),
      appState: validateBackupAppState(row["app_state"]),
    });
    return {
      name: backupFileName({ createdAt: file.createdAt }),
      mime: "application/json",
      data: Buffer.from(JSON.stringify(file)).toString("base64"),
    };
  });

/** Restore the workspace from one of this school's listed backups. */
export const postgresRestoreBackup = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }): Promise<{ ok: true; version: number }> => {
    const user = await currentUser();
    requireBackupAdmin(user);
    return withSchool(user.school_id, async (client) => {
      const r = await client.query(
        "select * from school_workspace_backups where id = $1 and school_id = $2",
        [data.id, user.school_id],
      );
      const row = r.rows[0] as Record<string, unknown> | undefined;
      if (!row) throw new Error("Backup not found.");
      // Validate BEFORE anything is written: a corrupt stored backup must
      // never touch live data.
      const state = validateBackupAppState(row["app_state"]);
      const createdAt = row["created_at"];
      const version = await restoreWorkspace(client, user, state, {
        backupId: String(row["id"]),
        reason: String(row["reason"]),
        createdAt: createdAt instanceof Date ? createdAt.toISOString() : String(createdAt ?? ""),
      });
      return { ok: true as const, version };
    });
  });

/** Restore the workspace from a downloaded backup file (JSON text). */
export const postgresRestoreBackupFile = createServerFn({ method: "POST" })
  .inputValidator((data: { file: string }) => data)
  .handler(async ({ data }): Promise<{ ok: true; version: number }> => {
    const user = await currentUser();
    requireBackupAdmin(user);
    if (typeof data.file !== "string" || !data.file || data.file.length > 12 * 1024 * 1024)
      throw new Error("The backup file is not valid.");
    let parsed: unknown;
    try {
      parsed = JSON.parse(data.file) as unknown;
    } catch {
      throw new Error("The backup file is not valid.");
    }
    // Validates the envelope, the school match and the workspace shape.
    // Throws before any write, so a wrong or corrupt file changes nothing.
    const state = parseBackupFile(parsed, user.school_id);
    const file = parsed as Record<string, unknown>;
    return withSchool(user.school_id, async (client) => {
      const version = await restoreWorkspace(client, user, state, {
        backupId: typeof file["backupId"] === "string" ? file["backupId"] : "file",
        reason: typeof file["reason"] === "string" ? file["reason"] : "file",
        createdAt: typeof file["createdAt"] === "string" ? file["createdAt"] : "",
      });
      return { ok: true as const, version };
    });
  });

export interface PlatformSchoolRow {
  id: string;
  name: string;
  email: string;
  status: string;
  type: string;
  /** Phase 7 (item 14b): true when the super admin locked the school. */
  is_locked: boolean;
  created_at: string;
  member_count: number;
  /** Phase 7 (item 9): all users of the school (any membership status). */
  user_count: number;
  student_count: number;
  plan: "trial" | "basic" | "standard" | "premium" | "custom";
  billing_cycle: "monthly" | "yearly" | "free";
  subscription_status: "trial" | "active" | "past_due" | "cancelled" | "suspended";
  subscription_ends_at: string | null;
  amount: number;
  currency: string;
  student_limit: number;
  staff_limit: number;
  subscription_notes: string;
}

export const postgresAdminListSchools = createServerFn({ method: "GET" }).handler(
  async (): Promise<PlatformSchoolRow[]> => {
    await requireSuperAdmin();
    const r = await db().query(
      `select s.id,s.name,s.email,s.status,s.type,coalesce(s.is_locked,false) as is_locked,s.created_at,
        (select count(*)::int from school_memberships m where m.school_id=s.id and m.status='active') as member_count,
        (select count(*)::int from school_memberships m where m.school_id=s.id) as user_count,
        coalesce(ss.plan,'trial') as plan, coalesce(ss.billing_cycle,'free') as billing_cycle,
        coalesce(ss.status,'trial') as subscription_status, ss.ends_at as subscription_ends_at,
        coalesce(ss.amount,0)::float8 as amount, coalesce(ss.currency,'USD') as currency,
        coalesce(ss.student_limit,500) as student_limit, coalesce(ss.staff_limit,50) as staff_limit,
        coalesce(ss.notes,'') as subscription_notes
       from schools s left join school_subscriptions ss on ss.school_id=s.id
       order by s.created_at desc limit 500`,
    );
    const rows = await Promise.all(
      (
        r.rows as (Omit<
          PlatformSchoolRow,
          "created_at" | "student_count" | "subscription_ends_at"
        > & { created_at: Date; subscription_ends_at: Date | null })[]
      ).map(async (x) => {
        const studentCount = await withSchool(x.id, async (client) => {
          const count = await client.query(
            "select coalesce(jsonb_array_length(app_state->'students'),0)::int as n from school_workspace_data where school_id=$1",
            [x.id],
          );
          return (count.rows[0] as { n: number } | undefined)?.n ?? 0;
        });
        return {
          ...x,
          email: displayEmail(x.email),
          created_at: x.created_at.toISOString(),
          subscription_ends_at: x.subscription_ends_at?.toISOString() ?? null,
          student_count: studentCount,
        };
      }),
    );
    return rows;
  },
);

export const postgresAdminSetSchoolStatus = createServerFn({ method: "POST" })
  .inputValidator((data: { schoolId: string; status: "active" | "suspended" }) => data)
  .handler(async ({ data }) => {
    const admin = await requireSuperAdmin();
    if (!["active", "suspended"].includes(data.status)) throw new Error("Invalid school status.");
    await withSchool(data.schoolId, async (client) => {
      const r = await client.query(
        "update schools set status=$2,updated_at=now() where id=$1 returning id",
        [data.schoolId, data.status],
      );
      if (!r.rowCount) throw new Error("School not found.");
      if (data.status === "active") {
        await client.query(
          "update school_memberships set status='active' where school_id=$1 and role='school_admin' and status='suspended'",
          [data.schoolId],
        );
      }
      await client.query(
        "insert into school_audit_log(school_id,actor_user_id,action,entity_type,entity_id) values($1,$2,$3,'school',$1)",
        [
          data.schoolId,
          admin.id,
          data.status === "active" ? "school.reactivated" : "school.suspended",
        ],
      );
    });
    return { success: true };
  });

/** Phase 33: platform admin sets organisation type (school|madrasa). */
export const postgresAdminSetSchoolType = createServerFn({ method: "POST" })
  .inputValidator((data: { schoolId: string; type: string }) => data)
  .handler(async ({ data }) => {
    const admin = await requireSuperAdmin();
    await ensurePhase33();
    const type = normalizeOrgType(data.type);
    await withSchool(data.schoolId, async (client) => {
      const r = await client.query(
        "update schools set type=$2,updated_at=now() where id=$1 returning id",
        [data.schoolId, type],
      );
      if (!r.rowCount) throw new Error("School not found.");
      await client.query(
        "insert into school_audit_log(school_id,actor_user_id,action,entity_type,entity_id,details) values($1,$2,'school.type_changed','school',$1,$3::jsonb)",
        [data.schoolId, admin.id, JSON.stringify({ type })],
      );
    });
    return { success: true, type };
  });

/** Phase 7 (item 14b): lock or unlock a school. Locked schools' users cannot
 *  sign in (and active sessions stop loading the school) until unlocked. */
export const postgresAdminSetSchoolLock = createServerFn({ method: "POST" })
  .inputValidator((data: { schoolId: string; locked: boolean }) => data)
  .handler(async ({ data }) => {
    const admin = await requireSuperAdmin();
    await withSchool(data.schoolId, async (client) => {
      const r = await client.query(
        "update schools set is_locked=$2,updated_at=now() where id=$1 returning id",
        [data.schoolId, data.locked],
      );
      if (!r.rowCount) throw new Error("School not found.");
      await client.query(
        "insert into school_audit_log(school_id,actor_user_id,action,entity_type,entity_id) values($1,$2,$3,'school',$1)",
        [data.schoolId, admin.id, data.locked ? "school.locked" : "school.unlocked"],
      );
    });
    return { success: true };
  });

/** Phase 27: permanently delete a school (super admin only).
 *  The caller must type the school's exact name; the server re-checks it
 *  against the stored name inside the transaction, so a stale directory
 *  row can never delete a different school than the one named. Deleting
 *  the schools row cascades to memberships, workspace data, applications,
 *  subscriptions, invitations, announcements, mobile-money
 *  rows and SMS devices (all `on delete cascade`); the audit row survives
 *  with school_id set null and the deleted name in its details. User
 *  accounts themselves are kept — only their membership of this school
 *  goes. Uploaded-file bytes for the school are removed from disk after
 *  the transaction commits. This cannot be undone. */
export const postgresAdminDeleteSchool = createServerFn({ method: "POST" })
  .inputValidator((data: { schoolId: string; confirmName: string }) => data)
  .handler(async ({ data }) => {
    const admin = await requireSuperAdmin();
    const schoolId = (data.schoolId ?? "").trim();
    const confirmName = (data.confirmName ?? "").trim();
    if (!schoolId) throw new Error("School not found.");
    const deleted = await withSchool(schoolId, async (client) => {
      const found = await client.query(
        "select id, name, email from schools where id = $1 for update",
        [schoolId],
      );
      const school = found.rows[0] as { id: string; name: string; email: string } | undefined;
      if (!school) throw new Error("School not found.");
      if (confirmName !== school.name)
        throw new Error("Type the school name exactly to delete it. Nothing was deleted.");
      const count = await client.query(
        `select coalesce(case when jsonb_typeof(app_state->'students') = 'array'
           then jsonb_array_length(app_state->'students') else 0 end, 0)::int as n
         from school_workspace_data where school_id = $1`,
        [school.id],
      );
      const studentCount = (count.rows[0] as { n: number } | undefined)?.n ?? 0;
      await client.query(
        `insert into school_audit_log (school_id, actor_user_id, action, entity_type, entity_id, details)
         values ($1, $2, 'school.deleted', 'school', $3, $4::jsonb)`,
        [
          school.id,
          admin.id,
          school.id,
          JSON.stringify({ name: school.name, email: school.email, studentCount }),
        ],
      );
      const removed = await client.query("delete from schools where id = $1 returning id", [
        school.id,
      ]);
      if (!removed.rowCount) throw new Error("School not found.");
      return { id: school.id, name: school.name, studentCount };
    });
    // Uploaded bytes live under UPLOADS_DIR/<schoolId>/ (see postgresUploadFile).
    // The id came from the database row just deleted, never from the caller.
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(deleted.id)) {
      await rm(path.join(uploadsDir(), deleted.id), { recursive: true, force: true }).catch(
        () => undefined,
      );
    }
    if (getCookie(ADMIN_SCHOOL_COOKIE) === deleted.id)
      deleteCookie(ADMIN_SCHOOL_COOKIE, { path: "/" });
    return { success: true, deletedName: deleted.name, studentCount: deleted.studentCount };
  });

/** Phase 7 (item 9): super admin enters a school — later requests run inside
 *  that school (as school_admin) until postgresAdminExitSchool is called.
 *  The browser also keeps the entered school id in localStorage for the
 *  banner and navigation; the server cookie is what actually authorises it. */
export const postgresAdminEnterSchool = createServerFn({ method: "POST" })
  .inputValidator((data: { schoolId: string }) => data)
  .handler(async ({ data }) => {
    await requireSuperAdmin();
    const school = await db().query("select id, name from schools where id = $1", [data.schoolId]);
    if (!school.rowCount) throw new Error("School not found.");
    setCookie(ADMIN_SCHOOL_COOKIE, data.schoolId, {
      httpOnly: true,
      secure: process.env["NODE_ENV"] === "production",
      sameSite: "lax",
      path: "/",
      expires: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000),
    });
    return { success: true, schoolName: (school.rows[0] as { name: string }).name };
  });

export const postgresAdminExitSchool = createServerFn({ method: "POST" }).handler(async () => {
  await requireSuperAdmin();
  deleteCookie(ADMIN_SCHOOL_COOKIE, { path: "/" });
  return { success: true };
});

/** Phase 7 (item 9): how many users belong to the caller's own school. */
export const postgresMySchoolUserCount = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ active: number; total: number }> => {
    const user = await currentUser();
    assertSchoolAdmin(user, "to view school user counts");
    const r = await db().query(
      `select count(*)::int filter (where status='active') as active,
              count(*)::int as total
         from school_memberships where school_id=$1`,
      [user.school_id],
    );
    return (r.rows[0] as { active: number; total: number }) ?? { active: 0, total: 0 };
  },
);

/* ------------------------- Phase 8: Users page ------------------------- */
/** Phase 8 (feature 5): school users, like the Sanabil Users table.
 *  Passwords are hashed with scrypt and can NEVER be read back — no
 *  password column exists anywhere in the UI or in these rows. An admin
 *  can only set a NEW temporary password (postgresAdminResetPassword),
 *  which is shown once and then cleared. */

export interface SchoolUserRow {
  id: string;
  username: string;
  fullName: string;
  email: string;
  role: string;
  status: string;
  schoolId: string;
  schoolName: string;
  createdAt: string;
  /** Phase 38: locked in this school (membership locked_at set). */
  locked: boolean;
  lockedAt: string | null;
}

type SchoolUserDbRow = {
  id: string;
  username: string | null;
  full_name: string;
  email: string;
  role: string;
  status: string;
  school_id: string;
  school_name: string | null;
  created_at: Date | string;
  locked_at?: Date | string | null;
};

/** Maps a snake_case DB row to the camelCase SchoolUserRow the UI uses. */
export function toSchoolUserRow(row: SchoolUserDbRow): SchoolUserRow {
  return {
    id: row.id,
    username: row.username ?? "",
    fullName: row.full_name,
    // Phase 28: synthetic username-only addresses are never shown.
    email: displayEmail(row.email),
    role: row.role,
    status: row.status,
    schoolId: row.school_id,
    schoolName: row.school_name ?? "",
    createdAt:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    locked: !!row.locked_at,
    lockedAt: row.locked_at
      ? row.locked_at instanceof Date
        ? row.locked_at.toISOString()
        : String(row.locked_at)
      : null,
  };
}

/** DB-free validation for an admin password reset. Returns an error
 *  message, or null when the input is valid. */
export function validateResetPasswordInput(userId: string, newPassword: string): string | null {
  if (!userId || !userId.trim()) return "Select a user first.";
  if (!newPassword || newPassword.length < PASSWORD_MIN_LENGTH) return NEW_PASSWORD_MIN_MESSAGE;
  return null;
}

const SCHOOL_USER_SELECT = `select u.id, coalesce(u.username,'') as username, u.full_name, u.email,
       m.role, m.status, m.school_id, s.name as school_name, u.created_at, m.locked_at
  from app_users u
  join school_memberships m on m.user_id = u.id
  join schools s on s.id = m.school_id`;

/** Phase 8 (feature 5): list users. A super admin sees every user who has
 *  a membership in any school; a school admin sees only their own school's
 *  users. password_hash is never selected. */
export const postgresListSchoolUsers = createServerFn({ method: "GET" }).handler(
  async (): Promise<SchoolUserRow[]> => {
    const caller = await sessionUser();
    let r;
    if (caller.platform_role === "super_admin") {
      r = await db().query(`${SCHOOL_USER_SELECT} order by u.full_name asc limit 500`);
    } else {
      const user = await currentUser();
      // Phase 29: teacher/cashier/parent/student must not list school users.
      assertSchoolAdmin(user, "to view school users");
      r = await db().query(
        `${SCHOOL_USER_SELECT} where m.school_id = $1 order by u.full_name asc limit 500`,
        [user.school_id],
      );
    }
    return (r.rows as SchoolUserDbRow[]).map(toSchoolUserRow);
  },
);

/** Phase 8 (feature 5): an admin sets a NEW temporary password for a user.
 *  The password is hashed with scrypt and never returned. The target is
 *  signed out everywhere, and the reset is recorded in
 *  admin_password_resets — but a missing audit table (migration not run
 *  yet) never blocks the reset itself. A school admin may reset only users
 *  of their own school, and nobody but a super admin may reset a
 *  super admin's password. */
export const postgresAdminResetPassword = createServerFn({ method: "POST" })
  .inputValidator((data: { userId: string; newPassword: string }) => data)
  .handler(async ({ data }) => {
    const inputError = validateResetPasswordInput(data.userId, data.newPassword);
    if (inputError) throw new Error(inputError);
    const caller = await sessionUser();
    const isSuperAdmin = caller.platform_role === "super_admin";
    let callerSchoolId: string | null = null;
    if (!isSuperAdmin) {
      const user = await currentUser();
      // Phase 29: only a school admin may reset another member's password —
      // a teacher/cashier must never reset the school admin's password.
      assertSchoolAdmin(user, "to reset another user's password");
      callerSchoolId = user.school_id;
    }
    const target = await db().query("select id, platform_role from app_users where id = $1", [
      data.userId,
    ]);
    if (!target.rowCount) throw new Error("User not found.");
    const targetRole = (target.rows[0] as { platform_role: string }).platform_role;
    if (targetRole === "super_admin" && !isSuperAdmin)
      throw new Error(`${ERR_FORBIDDEN_PREFIX} to reset this user's password.`);
    let auditSchoolId: string | null = null;
    if (isSuperAdmin) {
      const membership = await db().query(
        "select school_id from school_memberships where user_id = $1 order by is_primary desc, created_at asc limit 1",
        [data.userId],
      );
      auditSchoolId = (membership.rows[0] as { school_id: string } | undefined)?.school_id ?? null;
    } else {
      const membership = await db().query(
        "select school_id from school_memberships where user_id = $1 and school_id = $2 limit 1",
        [data.userId, callerSchoolId],
      );
      if (!membership.rowCount)
        throw new Error(`${ERR_FORBIDDEN_PREFIX} to reset this user's password.`);
      auditSchoolId = callerSchoolId;
    }
    await db().query("update app_users set password_hash = $1 where id = $2", [
      await passwordHash(data.newPassword),
      data.userId,
    ]);
    // Sign the user out everywhere — the old password stops working at once.
    await db().query("delete from app_sessions where user_id = $1", [data.userId]);
    if (auditSchoolId) {
      try {
        await db().query(
          "insert into admin_password_resets (school_id, admin_user_id, target_user_id) values ($1, $2, $3)",
          [auditSchoolId, caller.id, data.userId],
        );
      } catch {
        // The phase8.sql migration has not run yet — the reset already
        // succeeded, so a missing audit table must not block it.
      }
    }
    return { success: true };
  });

/**
 * Phase 29: remove a user from a school. Deletes only the membership (and
 * the teacher/parent/student links for that school) — the account itself is
 * kept, so the person can be re-invited later. Their sessions are deleted so
 * they are signed out at once. Guards: school_admin/super_admin only, never
 * yourself, never the last school_admin, a school admin cannot remove a
 * super admin. Audit-logged as user.removed.
 */
export const postgresRemoveSchoolUser = createServerFn({ method: "POST" })
  .inputValidator((data: { userId: string; schoolId?: string | undefined }) => data)
  .handler(async ({ data }) => {
    const caller = await sessionUser();
    const isSuperAdmin = caller.platform_role === "super_admin";
    let schoolId: string;
    if (isSuperAdmin) {
      // Viewing a school (override) or removing from a named school in the
      // platform-wide users list.
      schoolId = (data.schoolId ?? caller.school_id ?? "").trim();
      if (!schoolId) throw new Error("Select a school first.");
    } else {
      const user = await currentUser();
      assertSchoolAdmin(user, "to remove users");
      schoolId = user.school_id;
    }
    if (!data.userId?.trim()) throw new Error("Select a user first.");

    const removed = await withSchool(schoolId, async (client) => {
      const target = await client.query(
        `select u.id, u.full_name, u.username, u.platform_role, m.role
           from app_users u
           join school_memberships m on m.user_id = u.id and m.school_id = $2
          where u.id = $1 for update of m`,
        [data.userId, schoolId],
      );
      if (!target.rowCount) throw new Error("User not found in this school.");
      const row = target.rows[0] as {
        id: string;
        full_name: string;
        username: string | null;
        platform_role: string;
        role: string;
      };
      const admins = await client.query(
        `select count(*)::int as n from school_memberships
          where school_id = $1 and role = 'school_admin' and status = 'active'`,
        [schoolId],
      );
      const guardError = validateRemoveUser({
        callerId: caller.id,
        callerRole: caller.role,
        callerPlatformRole: caller.platform_role,
        targetId: row.id,
        targetRole: row.role,
        targetPlatformRole: row.platform_role,
        schoolAdminCount: (admins.rows[0] as { n: number }).n,
      });
      if (guardError) throw new Error(guardError);

      await client.query(
        "delete from school_teacher_classes where school_id = $1 and teacher_user_id = $2",
        [schoolId, row.id],
      );
      await client.query(
        "delete from school_parent_students where school_id = $1 and parent_user_id = $2",
        [schoolId, row.id],
      );
      await client.query(
        "delete from school_student_accounts where school_id = $1 and user_id = $2",
        [schoolId, row.id],
      );
      await client.query("delete from school_memberships where school_id = $1 and user_id = $2", [
        schoolId,
        row.id,
      ]);
      // Force sign-out everywhere: the membership is gone, so the session
      // must not keep working against this school.
      await client.query("delete from app_sessions where user_id = $1", [row.id]);
      return row;
    });

    await writeAuditLog(schoolId, caller.id, "user.removed", "user", removed.id, {
      username: removed.username ?? "",
      fullName: removed.full_name,
      role: removed.role,
    });
    return { success: true };
  });

/**
 * Phase 38: lock or unlock a user in one school/madrasa. Membership-level
 * only: sets/clears locked_at on that school's membership row — the
 * account, its data, and memberships of other schools are untouched, and
 * sessions are not deleted (sessionUser re-checks locked_at on every
 * request, so access to this school ends at once and another school keeps
 * working). Guards (validateLockUser, re-checked in the transaction):
 * school_admin/super_admin only — teacher/cashier cannot; never yourself,
 * never the platform super admin, never the last usable school_admin.
 * Audit-logged as user.locked / user.unlocked. Idempotent: locking an
 * already-locked user keeps the original locked_at.
 */
export const postgresSetSchoolUserLock = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { userId: string; schoolId?: string | undefined; locked: boolean }) => data,
  )
  .handler(async ({ data }) => {
    const caller = await sessionUser();
    const isSuperAdmin = caller.platform_role === "super_admin";
    let schoolId: string;
    if (isSuperAdmin) {
      schoolId = (data.schoolId ?? caller.school_id ?? "").trim();
      if (!schoolId) throw new Error("Select a school first.");
    } else {
      const user = await currentUser();
      assertSchoolAdmin(user, data.locked ? "to lock users" : "to unlock users");
      schoolId = user.school_id;
    }
    if (!data.userId?.trim()) throw new Error("Select a user first.");
    const locked = data.locked === true;

    const target = await withSchool(schoolId, async (client) => {
      const found = await client.query(
        `select u.id, u.full_name, u.username, u.platform_role, m.role, m.locked_at
           from app_users u
           join school_memberships m on m.user_id = u.id and m.school_id = $2
          where u.id = $1 for update of m`,
        [data.userId, schoolId],
      );
      if (!found.rowCount) throw new Error("User not found in this school.");
      const row = found.rows[0] as {
        id: string;
        full_name: string;
        username: string | null;
        platform_role: string;
        role: string;
        locked_at: Date | string | null;
      };
      const admins = await client.query(
        `select count(*)::int as n from school_memberships
          where school_id = $1 and role = 'school_admin' and status = 'active'
            and locked_at is null`,
        [schoolId],
      );
      const guardError = validateLockUser({
        callerId: caller.id,
        callerRole: caller.role,
        callerPlatformRole: caller.platform_role,
        targetId: row.id,
        targetRole: row.role,
        targetPlatformRole: row.platform_role,
        locked,
        usableSchoolAdminCount: (admins.rows[0] as { n: number }).n,
      });
      if (guardError) throw new Error(guardError);
      const updated = await client.query(
        `update school_memberships
            set locked_at = case when $3 then coalesce(locked_at, now()) else null end
          where school_id = $1 and user_id = $2
          returning locked_at`,
        [schoolId, row.id, locked],
      );
      return { ...row, locked_at: (updated.rows[0] as { locked_at: Date | null }).locked_at };
    });

    await writeAuditLog(
      schoolId,
      caller.id,
      locked ? "user.locked" : "user.unlocked",
      "user",
      target.id,
      {
        username: target.username ?? "",
        fullName: target.full_name,
        role: target.role,
      },
    );
    return {
      success: true,
      locked: !!target.locked_at,
      lockedAt: target.locked_at ? new Date(target.locked_at).toISOString() : null,
    };
  });

export const postgresAdminUpdateSubscription = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      schoolId: string;
      plan: "trial" | "basic" | "standard" | "premium" | "custom";
      billingCycle: "monthly" | "yearly" | "free";
      status: "trial" | "active" | "past_due" | "cancelled" | "suspended";
      endsAt: string | null;
      amount: number;
      currency: string;
      studentLimit: number;
      staffLimit: number;
      notes?: string;
    }) => data,
  )
  .handler(async ({ data }) => {
    const admin = await requireSuperAdmin();
    const plans = ["trial", "basic", "standard", "premium", "custom"];
    const cycles = ["monthly", "yearly", "free"];
    const statuses = ["trial", "active", "past_due", "cancelled", "suspended"];
    if (
      !data.schoolId ||
      !plans.includes(data.plan) ||
      !cycles.includes(data.billingCycle) ||
      !statuses.includes(data.status)
    )
      throw new Error("Invalid subscription details.");
    if (!Number.isFinite(data.amount) || data.amount < 0 || data.amount > 100000000)
      throw new Error("Subscription amount must be a valid non-negative number.");
    if (
      !Number.isInteger(data.studentLimit) ||
      data.studentLimit < 1 ||
      data.studentLimit > 10000000 ||
      !Number.isInteger(data.staffLimit) ||
      data.staffLimit < 1 ||
      data.staffLimit > 1000000
    )
      throw new Error("Student and staff limits must be positive whole numbers.");
    const currency = data.currency.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency))
      throw new Error("Currency must be a three-letter code, such as USD.");
    const endsAt = data.endsAt ? new Date(data.endsAt) : null;
    if (data.endsAt && (!endsAt || Number.isNaN(endsAt.getTime())))
      throw new Error("Enter a valid subscription end date.");
    const notes = (data.notes ?? "").trim().slice(0, 1000);
    const client = await db().connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.school_id',$1,true)", [data.schoolId]);
      const school = await client.query("select id from schools where id=$1 for update", [
        data.schoolId,
      ]);
      if (!school.rowCount) throw new Error("School not found.");
      const old = await client.query(
        `select plan,billing_cycle,status,ends_at,amount,currency,student_limit,staff_limit,notes
           from school_subscriptions where school_id=$1 for update`,
        [data.schoolId],
      );
      const previous = old.rows[0] ?? {};
      const saved = await client.query(
        `insert into school_subscriptions(school_id,plan,billing_cycle,status,ends_at,amount,currency,student_limit,staff_limit,notes,updated_at,updated_by)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now(),$11)
         on conflict(school_id) do update set plan=excluded.plan,billing_cycle=excluded.billing_cycle,status=excluded.status,
           ends_at=excluded.ends_at,amount=excluded.amount,currency=excluded.currency,student_limit=excluded.student_limit,
           staff_limit=excluded.staff_limit,notes=excluded.notes,updated_at=now(),updated_by=excluded.updated_by
         returning id`,
        [
          data.schoolId,
          data.plan,
          data.billingCycle,
          data.status,
          endsAt,
          data.amount,
          currency,
          data.studentLimit,
          data.staffLimit,
          notes,
          admin.id,
        ],
      );
      const next = {
        plan: data.plan,
        billing_cycle: data.billingCycle,
        status: data.status,
        ends_at: endsAt?.toISOString() ?? null,
        amount: data.amount,
        currency,
        student_limit: data.studentLimit,
        staff_limit: data.staffLimit,
        notes,
      };
      await client.query(
        "insert into school_subscription_events(school_id,actor_user_id,previous_values,new_values) values($1,$2,$3::jsonb,$4::jsonb)",
        [data.schoolId, admin.id, JSON.stringify(previous), JSON.stringify(next)],
      );
      await client.query(
        "insert into school_audit_log(school_id,actor_user_id,action,entity_type,entity_id,details) values($1,$2,'subscription.updated','subscription',$1,$3::jsonb)",
        [
          data.schoolId,
          admin.id,
          JSON.stringify({ plan: data.plan, status: data.status, billingCycle: data.billingCycle }),
        ],
      );
      await client.query("commit");
      return { success: true, id: (saved.rows[0] as { id: string }).id };
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

export interface ApplicationRow {
  application_id: string;
  status: string;
  created_at: string;
  school_id: string;
  school_name: string;
  school_email: string;
  applicant_name: string;
  applicant_email: string;
  review_note: string | null;
}

export const postgresAdminListApplications = createServerFn({ method: "GET" }).handler(
  async (): Promise<ApplicationRow[]> => {
    await requireSuperAdmin();
    const r = await db().query(
      `select a.id as application_id, a.status, a.created_at, a.review_note,
            s.id as school_id, s.name as school_name, s.email as school_email,
            u.full_name as applicant_name, u.email as applicant_email
       from school_applications a
       join schools s on s.id = a.school_id
       join app_users u on u.id = a.requested_by
      order by (a.status = 'pending') desc, a.created_at desc
      limit 200`,
    );
    return (r.rows as (Omit<ApplicationRow, "created_at"> & { created_at: Date })[]).map((x) => ({
      ...x,
      school_email: displayEmail(x.school_email),
      applicant_email: displayEmail(x.applicant_email),
      created_at: x.created_at.toISOString(),
    }));
  },
);

export const postgresAdminReviewApplication = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { schoolId: string; decision: "approve" | "reject"; note?: string }) => data,
  )
  .handler(async ({ data }) => {
    const admin = await requireSuperAdmin();
    if (data.decision !== "approve" && data.decision !== "reject")
      throw new Error("Unknown decision.");
    const note = (data.note ?? "").slice(0, 500);
    const approve = data.decision === "approve";
    if (approve) {
      // Email verification was removed (2026-11-22): approval no longer
      // depends on it — the admin's decision is the gate. Just confirm
      // the application exists.
      const owner = await db().query(`select 1 from school_applications a where a.school_id = $1`, [
        data.schoolId,
      ]);
      if (!owner.rowCount) throw new Error("School application not found.");
    }
    await withSchool(data.schoolId, async (client) => {
      const school = await client.query(
        "update schools set status = $2, updated_at = now() where id = $1 returning id",
        [data.schoolId, approve ? "active" : "rejected"],
      );
      if (!school.rowCount) throw new Error("School not found.");
      await client.query(
        "update school_memberships set status = $2 where school_id = $1 and role = 'school_admin'",
        [data.schoolId, approve ? "active" : "suspended"],
      );
      await client.query(
        `update school_applications set status = $2, reviewed_by = $3, reviewed_at = now(), review_note = $4 where school_id = $1`,
        [data.schoolId, approve ? "approved" : "rejected", admin.id, note || null],
      );
      await client.query(
        `insert into school_audit_log (school_id, actor_user_id, action, entity_type, entity_id, details) values ($1, $2, $3, 'school', $4, $5::jsonb)`,
        [
          data.schoolId,
          admin.id,
          approve ? "school.approved" : "school.rejected",
          data.schoolId,
          JSON.stringify({ note }),
        ],
      );
    });
    return { success: true };
  });

/* ---------------------------------------------------------------------------
 * Phase 13 — automatic SMS (textbee gateway).
 *
 * The outbox is the `message_queue` table (database/phase13.sql). Triggers
 * only ever PLAN messages and insert them with ON CONFLICT DO NOTHING on
 * (school_id, dedupe_key), so re-saving attendance, re-sending exam
 * results or re-running the monthly job can never double-send. The worker
 * below drains the queue; nothing sends synchronously inside a user action.
 *
 * Provider "manual" means the existing wa.me queue: the triggers insert
 * nothing and the manual WhatsApp flow works exactly as before.
 * The textbee API key is PER SCHOOL (Settings → Automatic SMS), with the
 * server .env TEXTBEE_API_KEY only as a fallback; it is never logged,
 * never returned to the browser and never in the ZIP. Phase 13.1: the
 * worker enforces the free-plan caps per school (50/day, 300/month) —
 * rows wait for the next UTC day / 1st of next month when a cap is hit;
 * nothing is dropped and nothing is sent over the cap.
 * ------------------------------------------------------------------------ */

/** The caller's school workspace, or null when it has no saved state yet. */
async function loadSchoolAppState(schoolId: string): Promise<AppState | null> {
  const r = await db().query("select app_state from school_workspace_data where school_id = $1", [
    schoolId,
  ]);
  const row = r.rows[0] as { app_state: AppState } | undefined;
  return row?.app_state ?? null;
}

/** This school's textbee key: its own key in Settings, else server .env. */
function schoolTextbeeApiKey(state: AppState | null): string | undefined {
  if (!state) return process.env["TEXTBEE_API_KEY"]?.trim() || undefined;
  return resolveTextbeeApiKey(withSmsDefaults(state), process.env["TEXTBEE_API_KEY"]);
}

/**
 * How many textbee SMS this school has sent in the current UTC day / month
 * (WhatsApp template sends are billed by Meta, not by textbee, so they
 * never count against these caps).
 * (textbee's free-plan caps run on UTC days/months; Neon runs UTC).
 * Only rows the gateway accepted count — pending/failed rows do not.
 */
async function smsSentCounts(schoolId: string): Promise<{
  sentToday: number;
  sentThisMonth: number;
}> {
  const r = await db().query(
    `select
       count(*) filter (where sent_at >= date_trunc('day', now()))::int as today,
       count(*) filter (where sent_at >= date_trunc('month', now()))::int as month
     from message_queue where school_id = $1 and status = 'sent' and provider = 'textbee'`,
    [schoolId],
  );
  const row = r.rows[0] as { today: number; month: number } | undefined;
  return { sentToday: row?.today ?? 0, sentThisMonth: row?.month ?? 0 };
}

/** Quota for one school, from its sent rows (see smsQuotaStatus). */
async function smsQuotaForSchool(schoolId: string): Promise<SmsQuota> {
  const counts = await smsSentCounts(schoolId);
  return smsQuotaStatus(counts.sentToday, counts.sentThisMonth);
}

async function insertSmsCandidates(
  schoolId: string,
  kind: "absence" | "exam_result" | "invoice_reminder" | "homework" | "quran_lesson",
  candidates: SmsCandidate[],
  deviceId: string | null,
): Promise<number> {
  let queued = 0;
  for (const c of candidates) {
    const r = await db().query(messageQueueInsertSql(kind), [
      schoolId,
      kind,
      c.to,
      c.body,
      deviceId,
      c.dedupeKey,
      c.studentId,
      c.invoiceId,
      c.month,
      c.provider ?? "textbee",
    ]);
    queued += r.rowCount ?? 0;
  }
  return queued;
}

/**
 * Queue invoice reminders for one school + month. Shared by the manual
 * server function and the worker's monthly check — the dedupe keys make
 * both idempotent, so calling it twice in one month queues nothing new.
 */
async function queueInvoiceRemindersForSchool(
  schoolId: string,
  state: AppState,
  month: string,
  orgType?: string,
): Promise<{ queued: number; skippedAlreadyQueued: number; skippedNoPhone: number }> {
  const existing = await db().query(
    "select dedupe_key from message_queue where school_id = $1 and kind = 'invoice_reminder' and month = $2",
    [schoolId, month],
  );
  const existingKeys = new Set(
    (existing.rows as { dedupe_key: string }[]).map((r) => r.dedupe_key),
  );
  const s = withSmsDefaults(state);
  const plan =
    s.smsProvider === "whatsapp"
      ? planInvoiceWhatsApp(s, month, undefined, existingKeys)
      : planInvoiceReminders(state, month, existingKeys, orgType);
  const queued = await insertSmsCandidates(
    schoolId,
    "invoice_reminder",
    plan.candidates,
    s.smsProvider === "whatsapp" ? null : s.textbeeDeviceId || null,
  );
  return {
    queued,
    skippedAlreadyQueued: plan.skippedAlreadyQueued,
    skippedNoPhone: plan.skippedNoPhone,
  };
}

/** Only a school admin (or a super admin) may touch SMS settings / test sends. */
function requireSmsAdmin(user: { role: string; platform_role?: string }): void {
  if (user.role !== "school_admin" && user.platform_role !== "super_admin")
    throw new Error(`${ERR_FORBIDDEN_PREFIX} to use automatic SMS.`);
}

/**
 * Refuse early instead of queueing rows that would only fail: the
 * WhatsApp provider needs the server env token + phone-number id,
 * textbee needs the school's (or server fallback) API key.
 */
function assertMessageProviderConfigured(s: AppState): void {
  if (s.smsProvider === "whatsapp") {
    if (!whatsappTemplateConfigured(process.env))
      throw new Error(
        "WhatsApp is not configured on the server. Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in the server .env file and restart.",
      );
  } else if (!schoolTextbeeApiKey(s)) {
    throw new Error(
      "No textbee API key for this school. Add it in Settings \u2192 Automatic SMS, or set TEXTBEE_API_KEY in the server .env file and restart.",
    );
  }
}

export const postgresQueueAbsenceSms = createServerFn({ method: "POST" })
  .inputValidator((data: { date: string; classId: string; studentIds: string[] }) => data)
  .handler(async ({ data }) => {
    const user = await currentUser();
    assertRoleIn(user, ["school_admin", "teacher"], "to send absence messages");
    const state = await loadSchoolAppState(user.school_id);
    if (!state) return { queued: 0, provider: "manual" as const, skippedNoPhone: 0 };
    const s = withSmsDefaults(state);
    if (!s.smsTriggers.absence || s.smsProvider === "manual")
      return { queued: 0, provider: "manual" as const, skippedNoPhone: 0 };
    // Refuse early instead of queueing rows that would only fail;
    // failed absence rows revive on re-save once config is fixed.
    if (s.smsProvider === "whatsapp") {
      if (!whatsappTemplateConfigured(process.env))
        throw new Error(
          "WhatsApp is not configured on the server. Set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID in the server .env file and restart.",
        );
    } else if (!schoolTextbeeApiKey(s)) {
      throw new Error(
        "No textbee API key for this school. Add it in Settings → Automatic SMS, or set TEXTBEE_API_KEY in the server .env file and restart.",
      );
    }
    const plan =
      s.smsProvider === "whatsapp"
        ? planAbsenceWhatsApp(s, data.date, data.classId, data.studentIds)
        : planAbsenceSms(
            s,
            data.date,
            data.classId,
            data.studentIds,
            normalizeOrgType(user.school_type),
          );
    // A correction after saving must not leave a stale SMS behind: drop
    // pending absence rows for this class + date whose student is no
    // longer absent. Sent rows are untouched — they already left.
    const classStudents = s.students.filter((st) => st.classId === data.classId).map((st) => st.id);
    if (classStudents.length > 0) {
      await db().query(
        `delete from message_queue
          where school_id = $1 and kind = 'absence' and status = 'pending'
            and student_id = any($2) and not (student_id = any($3))
            and dedupe_key like $4`,
        [user.school_id, classStudents, data.studentIds, `absence:%:${data.date}`],
      );
    }
    const queued = await insertSmsCandidates(
      user.school_id,
      "absence",
      plan.candidates,
      s.smsProvider === "whatsapp" ? null : s.textbeeDeviceId || null,
    );
    return {
      queued,
      provider: s.smsProvider,
      skippedNoPhone: plan.skippedNoPhone,
    };
  });

export const postgresQueueExamSms = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { examKey: string; items: { studentId: string; body: string; detail?: string }[] }) =>
      data,
  )
  .handler(async ({ data }) => {
    const user = await currentUser();
    assertRoleIn(user, ["school_admin", "teacher"], "to send exam messages");
    const state = await loadSchoolAppState(user.school_id);
    if (!state) return { queued: 0, provider: "manual" as const, skippedNoPhone: 0 };
    const s = withSmsDefaults(state);
    if (s.smsProvider === "manual" || !s.smsTriggers.exam_result)
      return { queued: 0, provider: "manual" as const, skippedNoPhone: 0 };
    assertMessageProviderConfigured(s);
    const clean = data.items
      .filter(
        (i) =>
          typeof i.studentId === "string" && typeof i.body === "string" && i.body.trim().length > 0,
      )
      .slice(0, 500)
      .map((i) => ({
        studentId: i.studentId,
        body: i.body,
        detail: typeof i.detail === "string" ? i.detail.slice(0, 200) : undefined,
      }));
    // WhatsApp sends the approved imtixaan_arday template (guardian,
    // student, marks summary); textbee sends the composed text as shown.
    // Same dedupe key either way — one result notice per student + exam.
    const plan =
      s.smsProvider === "whatsapp"
        ? planExamWhatsApp(s, data.examKey, clean)
        : planExamSms(s, data.examKey, clean);
    const queued = await insertSmsCandidates(
      user.school_id,
      "exam_result",
      plan.candidates,
      s.smsProvider === "whatsapp" ? null : s.textbeeDeviceId || null,
    );
    return { queued, provider: s.smsProvider, skippedNoPhone: plan.skippedNoPhone };
  });

export const postgresQueueInvoiceReminders = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { month: string; items?: { studentId: string; body: string; detail?: string }[] }) =>
      data,
  )
  .handler(async ({ data }) => {
    const user = await currentUser();
    assertRoleIn(user, ["school_admin", "cashier"], "to send invoice reminders");
    if (!/^\d{4}-\d{2}$/.test(data.month)) throw new Error("Invalid month.");
    const state = await loadSchoolAppState(user.school_id);
    if (!state)
      return {
        queued: 0,
        provider: "manual" as const,
        skippedAlreadyQueued: 0,
        skippedNoPhone: 0,
      };
    const s = withSmsDefaults(state);
    if (s.smsProvider === "manual" || !s.smsTriggers.invoice_reminder)
      return {
        queued: 0,
        provider: "manual" as const,
        skippedAlreadyQueued: 0,
        skippedNoPhone: 0,
      };
    assertMessageProviderConfigured(s);
    // From the Messages page: the user may have edited the texts, so
    // textbee uses them as shown; WhatsApp sends the approved
    // qaansheeg_lacag template with the balance as {{3}}. From the
    // monthly job (no items): recompute from outstanding balances.
    // Same dedupe key either way — one reminder per student + month.
    if (data.items && data.items.length > 0) {
      const clean = data.items
        .filter(
          (i) =>
            typeof i.studentId === "string" &&
            typeof i.body === "string" &&
            i.body.trim().length > 0,
        )
        .slice(0, 500)
        .map((i) => ({
          studentId: i.studentId,
          body: i.body,
          detail: typeof i.detail === "string" ? i.detail.slice(0, 50) : undefined,
        }));
      const plan =
        s.smsProvider === "whatsapp"
          ? planInvoiceWhatsApp(s, data.month, clean)
          : { ...planInvoiceSms(s, data.month, clean), skippedAlreadyQueued: 0 };
      const queued = await insertSmsCandidates(
        user.school_id,
        "invoice_reminder",
        plan.candidates,
        s.smsProvider === "whatsapp" ? null : s.textbeeDeviceId || null,
      );
      return {
        queued,
        provider: s.smsProvider,
        skippedAlreadyQueued: plan.skippedAlreadyQueued,
        skippedNoPhone: plan.skippedNoPhone,
      };
    }
    const result = await queueInvoiceRemindersForSchool(
      user.school_id,
      s,
      data.month,
      normalizeOrgType(user.school_type),
    );
    return { ...result, provider: s.smsProvider };
  });

/**
 * Homework notice: students marked not-submitted on one assignment.
 * WhatsApp sends the approved hawl_guri template; textbee sends the
 * same words as SMS. Dedupe homework:<student>:<assignmentId> — one
 * notice per student per assignment across channels and re-marks.
 */
export const postgresQueueHomeworkMessages = createServerFn({ method: "POST" })
  .inputValidator((data: { assignmentId: string; studentIds: string[] }) => data)
  .handler(async ({ data }) => {
    const user = await currentUser();
    assertRoleIn(user, ["school_admin", "teacher"], "to send homework messages");
    const state = await loadSchoolAppState(user.school_id);
    if (!state) return { queued: 0, provider: "manual" as const, skippedNoPhone: 0 };
    const s = withSmsDefaults(state);
    if (s.smsProvider === "manual" || !s.smsTriggers.homework)
      return { queued: 0, provider: "manual" as const, skippedNoPhone: 0 };
    assertMessageProviderConfigured(s);
    const studentIds = data.studentIds
      .filter((id) => typeof id === "string" && id.length > 0)
      .slice(0, 500);
    const plan =
      s.smsProvider === "whatsapp"
        ? planHomeworkWhatsApp(s, data.assignmentId, studentIds)
        : planHomeworkSms(s, data.assignmentId, studentIds);
    const queued = await insertSmsCandidates(
      user.school_id,
      "homework",
      plan.candidates,
      s.smsProvider === "whatsapp" ? null : s.textbeeDeviceId || null,
    );
    return { queued, provider: s.smsProvider, skippedNoPhone: plan.skippedNoPhone };
  });

/**
 * Phase 33 madrasa Qur'aan lesson notice: student did not know today's
 * lesson. There is NO approved WhatsApp template for this text, so it
 * only queues via textbee (exact Somali wording); manual/WhatsApp
 * providers queue nothing and say why. Dedupe quran_lesson:<student>:<date>.
 */
export const postgresQueueQuranLessonMessages = createServerFn({ method: "POST" })
  .inputValidator((data: { date: string; studentIds: string[] }) => data)
  .handler(async ({ data }) => {
    const user = await currentUser();
    assertRoleIn(user, ["school_admin", "teacher"], "to send Qur'aan lesson messages");
    const state = await loadSchoolAppState(user.school_id);
    if (!state) return { queued: 0, provider: "manual" as const, skippedNoPhone: 0, note: "" };
    const s = withSmsDefaults(state);
    if (!s.smsTriggers.quran_lesson)
      return { queued: 0, provider: s.smsProvider, skippedNoPhone: 0, note: "trigger-off" };
    if (s.smsProvider !== "textbee")
      return {
        queued: 0,
        provider: s.smsProvider,
        skippedNoPhone: 0,
        note: "no-whatsapp-template",
      };
    assertMessageProviderConfigured(s);
    const wanted = new Set(
      data.studentIds.filter((id) => typeof id === "string" && id.length > 0).slice(0, 500),
    );
    let skippedNoPhone = 0;
    const candidates = [];
    for (const student of s.students) {
      if (!wanted.has(student.id)) continue;
      const to = toE164(student.phone);
      if (!to) {
        skippedNoPhone++;
        continue;
      }
      candidates.push({
        to,
        body: QURAN_NOT_KNOWN_MESSAGE,
        dedupeKey: `quran_lesson:${student.id}:${data.date}`,
        studentId: student.id,
        invoiceId: null,
        month: null,
      });
    }
    const queued = await insertSmsCandidates(
      user.school_id,
      "quran_lesson",
      candidates,
      s.textbeeDeviceId || null,
    );
    return { queued, provider: s.smsProvider, skippedNoPhone, note: "" };
  });

export interface SmsQueueStats {
  /** True when this school has a textbee key (its own in Settings, or the
   *  server .env fallback) — the key itself is never returned. */
  configured: boolean;
  /** True when server env can send WhatsApp templates (token + phone id). */
  whatsappConfigured: boolean;
  provider: "manual" | "textbee" | "whatsapp";
  deviceId: string;
  counts: { pending: number; sent: number; failed: number };
  /** Free-plan quota for this school (50/day, 300/month per school). */
  quota: {
    sentToday: number;
    sentThisMonth: number;
    dailyLimit: number;
    monthlyLimit: number;
    remaining: number;
    blockedBy: "daily" | "monthly" | null;
  };
  recentFailed: {
    recipient: string;
    kind: string;
    error: string;
    attempts: number;
    createdAt: string;
  }[];
}

export const postgresSmsQueueStats = createServerFn({ method: "GET" }).handler(
  async (): Promise<SmsQueueStats> => {
    const user = await currentUser();
    requireSmsAdmin(user);
    const state = await loadSchoolAppState(user.school_id);
    const s = state ? withSmsDefaults(state) : null;
    const counts = await db().query(
      "select status, count(*)::int as n from message_queue where school_id = $1 group by status",
      [user.school_id],
    );
    let pending = 0;
    let sent = 0;
    let failed = 0;
    for (const row of counts.rows as { status: string; n: number }[]) {
      if (row.status === "sent") sent += row.n;
      else if (row.status === "failed") failed += row.n;
      else pending += row.n; // "pending" and transient "sending" both wait to go out
    }
    const recent = await db().query(
      `select recipient_phone, kind, last_error, attempts, created_at
         from message_queue
        where school_id = $1 and status = 'failed'
        order by created_at desc limit 10`,
      [user.school_id],
    );
    const quota = await smsQuotaForSchool(user.school_id);
    return {
      configured: Boolean(schoolTextbeeApiKey(state)),
      whatsappConfigured: whatsappTemplateConfigured(process.env),
      provider: s?.smsProvider ?? "manual",
      deviceId: s?.textbeeDeviceId ?? "",
      counts: { pending, sent, failed },
      quota: {
        sentToday: quota.sentToday,
        sentThisMonth: quota.sentThisMonth,
        dailyLimit: quota.dailyLimit,
        monthlyLimit: quota.monthlyLimit,
        remaining: quota.remaining,
        blockedBy: quota.blockedBy,
      },
      recentFailed: (
        recent.rows as {
          recipient_phone: string;
          kind: string;
          last_error: string | null;
          attempts: number;
          created_at: Date;
        }[]
      ).map((r) => ({
        recipient: r.recipient_phone,
        kind: r.kind,
        error: r.last_error ?? "",
        attempts: r.attempts,
        createdAt: r.created_at.toISOString(),
      })),
    };
  },
);

export const postgresSendTestSms = createServerFn({ method: "POST" })
  .inputValidator((data: { phone: string; message: string }) => data)
  .handler(async ({ data }) => {
    const user = await currentUser();
    requireSmsAdmin(user);
    const state = await loadSchoolAppState(user.school_id);
    const s = state ? withSmsDefaults(state) : null;
    if (s?.smsProvider !== "textbee")
      throw new Error("Automatic SMS is off. Turn it on in Settings first.");
    const apiKey = schoolTextbeeApiKey(state);
    if (!apiKey)
      throw new Error("No textbee API key for this school. Add it in Settings → Automatic SMS.");
    const to = toE164(data.phone);
    if (!to) throw new Error("That phone number does not look valid.");
    const message = data.message.trim().slice(0, 1000);
    if (!message) throw new Error("Write a message first.");
    // A test send is a real send against the same free-plan caps — refuse
    // at the cap instead of pushing the school over it.
    const quota = await smsQuotaForSchool(user.school_id);
    if (quota.blockedBy === "daily")
      throw new Error("Daily textbee limit reached (50/day). Try again tomorrow.");
    if (quota.blockedBy === "monthly")
      throw new Error("Monthly textbee limit reached (300/month). Try again next month.");
    const result = await sendViaTextbee(to, message, {
      apiKey,
      baseUrl: process.env["TEXTBEE_API_URL"]?.trim() || undefined,
      deviceId: s.textbeeDeviceId || undefined,
    });
    if (!result.ok) throw new Error(result.error ?? "The test SMS could not be sent.");
    // Record it as sent, so the quota counts stay exact (a test is a send).
    await db().query(
      `insert into message_queue
         (school_id, kind, status, recipient_phone, message, provider, device_id,
          dedupe_key, student_id, invoice_id, month, sent_at)
       values ($1, 'test', 'sent', $2, $3, 'textbee', $4, $5, null, null, null, now())`,
      [
        user.school_id,
        to,
        message,
        s.textbeeDeviceId || null,
        `test:${to}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
      ],
    );
    return { ok: true, smsBatchId: result.smsBatchId ?? null };
  });

/* ------------------------------ the SMS worker ------------------------------ */

/**
 * Background worker: drains message_queue and runs the monthly invoice
 * reminders. It starts lazily on the first database use in a server
 * process (dev server, Render/Fly) and keeps running on its own interval
 * after that — it only runs while the server runs, so on localhost it
 * works while the user's PC and dev server are on. Never starts in tests
 * (VITEST/NODE_ENV=test) or when SMS_WORKER=off, and never starts twice
 * in one process (HMR reloads share the globalThis flag).
 */
let smsWorkerTimer: ReturnType<typeof setInterval> | undefined;
let smsWorkerRunning = false;
let smsWorkerLastMonthlyAt = 0;

function smsWorkerEnabled(): boolean {
  if (process.env["SMS_WORKER"] === "off") return false;
  if (
    process.env["VITEST_WORKER_ID"] ||
    process.env["VITEST"] ||
    process.env["NODE_ENV"] === "test"
  )
    return false;
  return true;
}

function ensureSmsWorkerStarted(): void {
  if (smsWorkerTimer || !smsWorkerEnabled()) return;
  const g = globalThis as { __maamultechSmsWorker?: boolean };
  if (g.__maamultechSmsWorker) return;
  g.__maamultechSmsWorker = true;
  smsWorkerTimer = setInterval(() => {
    void smsWorkerTick().catch((error) => console.error("[sms-worker] tick failed", error));
  }, SMS_WORKER_INTERVAL_MS);
  smsWorkerTimer.unref?.();
  const first = setTimeout(() => {
    void smsWorkerTick().catch((error) => console.error("[sms-worker] tick failed", error));
  }, 5000);
  first.unref?.();
}

async function smsWorkerTick(): Promise<void> {
  if (smsWorkerRunning) return;
  smsWorkerRunning = true;
  try {
    await smsMonthlyReminderCheck();
    await smsProcessQueueBatch();
  } catch (error) {
    console.error("[sms-worker] tick failed", error);
  } finally {
    smsWorkerRunning = false;
  }
}

/**
 * Phase 18.1 — automatic hourly backups.
 *
 * The "hourly" backup used to exist only inside the workspace save path:
 * a backup was written only when somebody saved data and the last backup
 * was over an hour old — an idle school got no backups at all. This worker
 * ticks once an hour in the server process (same lazy start as the SMS
 * worker: first database use, never in tests, never twice per process)
 * and writes a "periodic" backup of every school's current workspace
 * whose last backup is over an hour old (or that has none yet), keeping
 * the newest BACKUPS_KEPT (30) per school. The save path keeps its own
 * before-large-deletion backup. Set BACKUP_WORKER=off to stop it.
 */
const BACKUP_WORKER_INTERVAL_MS = 60 * 60 * 1000;
const BACKUP_WORKER_FIRST_TICK_MS = 60 * 1000;
let backupWorkerTimer: ReturnType<typeof setInterval> | undefined;
let backupWorkerRunning = false;

function backupWorkerEnabled(): boolean {
  if (process.env["BACKUP_WORKER"] === "off") return false;
  if (
    process.env["VITEST_WORKER_ID"] ||
    process.env["VITEST"] ||
    process.env["NODE_ENV"] === "test"
  )
    return false;
  return true;
}

export function ensureBackupWorkerStarted(): void {
  if (backupWorkerTimer || !backupWorkerEnabled()) return;
  const g = globalThis as { __maamultechBackupWorker?: boolean };
  if (g.__maamultechBackupWorker) return;
  g.__maamultechBackupWorker = true;
  console.log("[backup-worker] automatic hourly backups enabled");
  backupWorkerTimer = setInterval(() => {
    void backupWorkerTick().catch((error) => console.error("[backup-worker] tick failed", error));
  }, BACKUP_WORKER_INTERVAL_MS);
  backupWorkerTimer.unref?.();
  // First tick a minute after boot, so a fresh deploy shows its first
  // automatic backup soon. The "last backup over an hour old" check in
  // the tick means it writes nothing when a recent backup already exists.
  const first = setTimeout(() => {
    void backupWorkerTick().catch((error) => console.error("[backup-worker] tick failed", error));
  }, BACKUP_WORKER_FIRST_TICK_MS);
  first.unref?.();
}

/**
 * One hourly pass: a "periodic" backup for every school whose last backup
 * is over an hour old (or that has none). Exported so tests can invoke the
 * scheduled path directly; the timer itself never runs in tests.
 */
export async function backupWorkerTick(): Promise<void> {
  if (backupWorkerRunning) return;
  backupWorkerRunning = true;
  try {
    // The `schools` table has no row-level security, so it is the safe way
    // to list schools: school_workspace_data is RLS-forced, and a bare
    // query on it would return no rows (the same trap as the old list bug).
    const schools = await db().query("select id from schools order by id");
    for (const sRow of schools.rows as { id: string }[]) {
      try {
        await withSchool(sRow.id, async (client) => {
          const current = await client.query(
            "select app_state, version from school_workspace_data where school_id = $1",
            [sRow.id],
          );
          const row = current.rows[0] as { app_state: AppState; version: number } | undefined;
          if (!row) return; // School has no workspace yet — nothing to back up.
          const last = await client.query(
            "select max(created_at) as at from school_workspace_backups where school_id = $1",
            [sRow.id],
          );
          const lastAt = (last.rows[0] as { at: Date | null }).at;
          if (lastAt && Date.now() - lastAt.getTime() <= BACKUP_EVERY_MS) return;
          await insertBackupRow(client, sRow.id, row.version, row.app_state, "periodic");
          await pruneBackups(client, sRow.id);
        });
      } catch (error) {
        console.error("[backup-worker] backup failed for a school", error);
      }
    }
  } catch (error) {
    console.error("[backup-worker] tick failed", error);
  } finally {
    backupWorkerRunning = false;
  }
}

/**
 * Monthly invoice reminders, fully automatic: in the first week of the
 * month, queue reminders for every school whose provider is textbee or
 * WhatsApp and that has no reminders queued for this month yet. The
 * dedupe keys make it safe to run on every tick — a second run queues
 * nothing new.
 */
async function smsMonthlyReminderCheck(): Promise<void> {
  const now = Date.now();
  if (now - smsWorkerLastMonthlyAt < 60 * 60 * 1000) return;
  smsWorkerLastMonthlyAt = now;
  const today = new Date().toISOString().slice(0, 10);
  if (Number(today.slice(8, 10)) > 7) return;
  const month = today.slice(0, 7);
  const schools = await db().query(
    "select w.school_id, w.app_state, sc.type as school_type from school_workspace_data w left join schools sc on sc.id = w.school_id",
  );
  for (const row of schools.rows as {
    school_id: string;
    app_state: AppState;
    school_type: string | null;
  }[]) {
    const state = withSmsDefaults(row.app_state);
    if (state.smsProvider === "manual") continue;
    // Invoice reminders are off by default — only queue when the
    // admin turned them on (textbee free 300/month / Meta billing).
    if (!state.smsTriggers.invoice_reminder) continue;
    // Without provider config the worker would only queue rows that
    // fail — skip until it is configured.
    if (state.smsProvider === "whatsapp") {
      if (!whatsappTemplateConfigured(process.env)) continue;
    } else if (!schoolTextbeeApiKey(state)) continue;
    try {
      await queueInvoiceRemindersForSchool(
        row.school_id,
        state,
        month,
        normalizeOrgType(row.school_type),
      );
    } catch (error) {
      console.error("[sms-worker] monthly reminders failed for a school", error);
    }
  }
}

interface ClaimedSmsRow {
  id: string;
  kind: string;
  recipient_phone: string;
  message: string;
  provider: string;
  device_id: string | null;
  attempts: number;
}

/**
 * Phase 13.1 — the worker enforces the free-plan caps PER SCHOOL for
 * textbee rows: before claiming a school's SMS rows it counts what that
 * school already sent today / this month. At a cap, the school's due
 * SMS rows are pushed to the cap's reset time (next UTC midnight / 1st
 * of next month) and left pending — never sent over the cap, never
 * dropped. A school with no textbee key is skipped quietly for SMS
 * (its rows stay pending until a key is added).
 *
 * WhatsApp template rows (provider "whatsapp_template" — absence,
 * invoice, exam, homework) are drained separately: they need no
 * textbee key, do not count against the textbee caps, and are sent
 * through the Meta Cloud API with the server env token. If the env
 * is missing they stay pending. Meta rate-limit responses push the
 * row to the next UTC day, and the worker itself respects the
 * account's 250 business-initiated conversations / 24h limit across
 * all schools and kinds: at the cap, rows wait pending.
 */
const WHATSAPP_WORKER_BATCH_SIZE = 20;
/** Meta business-initiated conversation limit for this number (250/24h). */
const WHATSAPP_DAILY_LIMIT = 250;
const WHATSAPP_SEND_GAP_MS = 500;

interface QueueSendResult {
  ok: boolean;
  externalId?: string | undefined;
  error?: string | undefined;
  retryable: boolean;
  limitHit?: boolean | undefined;
}

/** Claim due pending rows for one school + provider, oldest first. */
async function claimQueueRows(
  schoolId: string,
  provider: string,
  limit: number,
): Promise<ClaimedSmsRow[]> {
  if (limit <= 0) return [];
  const claimed = await db().query(
    `update message_queue set status = 'sending', attempts = attempts + 1, updated_at = now()
      where id in (
        select id from message_queue
         where school_id = $1 and provider = $2 and status = 'pending'
           and (next_attempt_at is null or next_attempt_at <= now())
         order by created_at asc
         limit $3
         for update skip locked
      )
      returning id, kind, recipient_phone, message, provider, device_id, attempts`,
    [schoolId, provider, limit],
  );
  return claimed.rows as ClaimedSmsRow[];
}

/** Record one send outcome on its queue row (shared by both channels). */
async function recordQueueResult(row: ClaimedSmsRow, result: QueueSendResult): Promise<void> {
  if (result.ok) {
    await db().query(
      "update message_queue set status = 'sent', sent_at = now(), external_id = $2, last_error = null, updated_at = now() where id = $1",
      [row.id, result.externalId ?? null],
    );
  } else if (result.limitHit) {
    // Provider plan/rate limit — wait for the next UTC day; the quota /
    // limit checks gate further sends anyway.
    await db().query(
      `update message_queue set status = 'pending', last_error = $2,
         next_attempt_at = $3, updated_at = now()
       where id = $1`,
      [row.id, result.error ?? "Send failed.", smsQuotaRetryAt("daily").toISOString()],
    );
  } else if (row.attempts >= SMS_MAX_ATTEMPTS || !result.retryable) {
    await db().query(
      "update message_queue set status = 'failed', last_error = $2, updated_at = now() where id = $1",
      [row.id, result.error ?? "Send failed."],
    );
  } else {
    await db().query(
      `update message_queue set status = 'pending', last_error = $2,
         next_attempt_at = now() + ($3::int * interval '1 minute'), updated_at = now()
       where id = $1`,
      [row.id, result.error ?? "Send failed.", row.attempts * SMS_RETRY_DELAY_MINUTES],
    );
  }
}

async function smsProcessQueueBatch(): Promise<void> {
  const envApiKey = process.env["TEXTBEE_API_KEY"]?.trim() || undefined;
  const baseUrl = process.env["TEXTBEE_API_URL"]?.trim() || undefined;
  // Recover rows stuck in "sending" (the server restarted mid-send).
  await db().query(
    `update message_queue set status = 'pending', updated_at = now()
      where status = 'sending'
        and updated_at < now() - ($1::int * interval '1 minute')`,
    [SMS_STALE_SENDING_MINUTES],
  );
  const dueSchools = await db().query(
    `select distinct school_id from message_queue
      where status = 'pending'
        and (next_attempt_at is null or next_attempt_at <= now())
      order by school_id`,
  );
  let remainingSms = SMS_WORKER_BATCH_SIZE;
  let remainingWhatsApp = WHATSAPP_WORKER_BATCH_SIZE;
  // Account-wide Meta limit: count template sends in the last 24h
  // across every school/kind before claiming more.
  if (whatsappTemplateConfigured(process.env)) {
    const sent = await db().query(
      `select count(*)::int as n from message_queue
        where provider = $1 and status = 'sent' and sent_at >= now() - interval '24 hours'`,
      [WHATSAPP_TEMPLATE_PROVIDER],
    );
    const sentLast24h = (sent.rows[0] as { n: number } | undefined)?.n ?? 0;
    remainingWhatsApp = Math.max(
      0,
      Math.min(remainingWhatsApp, WHATSAPP_DAILY_LIMIT - sentLast24h),
    );
  }
  let sentSmsInTick = 0;
  let sentWhatsAppInTick = 0;
  for (const sRow of dueSchools.rows as { school_id: string }[]) {
    if (remainingSms <= 0 && remainingWhatsApp <= 0) break;
    const schoolId = sRow.school_id;

    /* ---- WhatsApp template rows (no textbee key/quota) ---- */
    if (remainingWhatsApp > 0 && whatsappTemplateConfigured(process.env)) {
      const rows = await claimQueueRows(schoolId, WHATSAPP_TEMPLATE_PROVIDER, remainingWhatsApp);
      remainingWhatsApp -= rows.length;
      for (const row of rows) {
        if (sentWhatsAppInTick > 0) {
          await new Promise((resolve) => setTimeout(resolve, WHATSAPP_SEND_GAP_MS));
        }
        sentWhatsAppInTick++;
        // Only an approved template matching the row kind may go out.
        const envelope = decodeWhatsAppTemplateMessage(row.message);
        if (!envelope || envelope.kind !== (row.kind as WhatsAppTemplateKind)) {
          await recordQueueResult(row, {
            ok: false,
            error: "Queued WhatsApp row is not a valid approved template message.",
            retryable: false,
          });
          continue;
        }
        const result = await sendWhatsAppTemplate(
          row.recipient_phone,
          envelope.kind,
          envelope.parameters,
          {
            accessToken: process.env["WHATSAPP_ACCESS_TOKEN"]!.trim(),
            phoneNumberId: process.env["WHATSAPP_PHONE_NUMBER_ID"]!.trim(),
            graphApiVersion: process.env["WHATSAPP_GRAPH_API_VERSION"],
          },
        );
        await recordQueueResult(row, result);
      }
    }

    /* ---- textbee SMS rows (per-school key + free-plan caps) ---- */
    if (remainingSms <= 0) continue;
    const state = await loadSchoolAppState(schoolId);
    const apiKey = state ? resolveTextbeeApiKey(withSmsDefaults(state), envApiKey) : envApiKey;
    // No key yet: leave the SMS rows pending — they will go out once
    // the admin adds the school's key in Settings.
    if (!apiKey) continue;
    const quota = await smsQuotaForSchool(schoolId);
    if (quota.blockedBy) {
      // Push this school's due SMS rows to the reset time so the worker
      // does not wake them on every tick until the cap lifts.
      await db().query(
        `update message_queue set next_attempt_at = $2, updated_at = now()
          where school_id = $1 and provider = 'textbee' and status = 'pending'
            and (next_attempt_at is null or next_attempt_at <= now())`,
        [schoolId, smsQuotaRetryAt(quota.blockedBy).toISOString()],
      );
      continue;
    }
    const limit = Math.min(remainingSms, quota.remaining);
    const rows = await claimQueueRows(schoolId, "textbee", limit);
    remainingSms -= rows.length;
    for (const row of rows) {
      // One message at a time, with a gap — the gateway phone sends serially.
      if (sentSmsInTick > 0) {
        await new Promise((resolve) => setTimeout(resolve, SMS_SEND_GAP_MS));
      }
      sentSmsInTick++;
      const result = await sendViaTextbee(row.recipient_phone, row.message, {
        apiKey,
        baseUrl,
        deviceId: row.device_id ?? undefined,
      });
      await recordQueueResult(row, {
        ok: result.ok,
        externalId: result.smsBatchId,
        error: result.error,
        retryable: result.retryable,
        limitHit: result.limitHit,
      });
    }
  }
}

/* ------------------- Phase 19: activity log, announcements ------------------- */

export interface ActivityLogRow {
  id: number;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string | null;
  /** JSON string (server-fn serialization); parse on the client. */
  details: string;
  createdAt: string;
}

/** Activity log (school admin only): who did what, newest first. */
export const postgresListActivityLog = createServerFn({ method: "GET" })
  .inputValidator((data: { search?: string; limit?: number }) => data)
  .handler(async ({ data }): Promise<ActivityLogRow[]> => {
    const user = await currentUser();
    if (user.role !== "school_admin")
      throw new Error(`${ERR_FORBIDDEN_PREFIX} to view the activity log.`);
    const limit = Math.min(Math.max(Math.floor(data.limit ?? 200) || 200, 1), 500);
    const search = (data.search ?? "").trim().slice(0, 100);
    const r = await withSchool(user.school_id, (client) =>
      client.query(
        `select a.id, coalesce(u.full_name, u.email, 'System') as actor_name,
                a.action, a.entity_type, a.entity_id, a.details, a.created_at
           from school_audit_log a
           left join app_users u on u.id = a.actor_user_id
          where a.school_id = $1
            and ($2 = '' or a.action ilike '%' || $2 || '%'
                 or a.entity_type ilike '%' || $2 || '%'
                 or coalesce(u.full_name, '') ilike '%' || $2 || '%')
          order by a.created_at desc, a.id desc limit $3`,
        [user.school_id, search, limit],
      ),
    );
    return (
      r.rows as {
        id: number;
        actor_name: string;
        action: string;
        entity_type: string;
        entity_id: string | null;
        details: Record<string, unknown>;
        created_at: Date;
      }[]
    ).map((row) => ({
      id: Number(row.id),
      actorName: row.actor_name,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      details: JSON.stringify(row.details ?? {}),
      createdAt: new Date(row.created_at).toISOString(),
    }));
  });

export interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  classId: string | null;
  className: string | null;
  priority: AnnouncementPriority;
  pinned: boolean;
  expiresAt: string | null;
  createdByName: string;
  createdAt: string;
}

interface AnnouncementDbRow {
  id: string;
  title: string;
  body: string;
  audience: string;
  class_id: string | null;
  class_name: string | null;
  priority: string;
  pinned: boolean;
  expires_at: Date | null;
  created_by_name?: string;
  created_at: Date;
}
function announcementRow(row: AnnouncementDbRow): AnnouncementRow {
  return {
    id: row.id as string,
    title: row.title as string,
    body: row.body as string,
    audience: row.audience as AnnouncementAudience,
    classId: (row.class_id as string | null) ?? null,
    className: (row.class_name as string | null) ?? null,
    priority: row.priority as AnnouncementPriority,
    pinned: !!row.pinned,
    expiresAt: row.expires_at ? new Date(row.expires_at as Date).toISOString() : null,
    createdByName: (row.created_by_name as string) ?? "",
    createdAt: new Date(row.created_at as Date).toISOString(),
  };
}

/** Classes this viewer belongs to, for class-targeted announcements. */
async function viewerClassIds(
  client: PoolClient,
  user: { id: string; school_id: string; role: string },
): Promise<string[]> {
  if (user.role === "teacher") {
    const r = await client.query(
      "select class_id from school_teacher_classes where school_id=$1 and teacher_user_id=$2",
      [user.school_id, user.id],
    );
    return (r.rows as { class_id: string }[]).map((x) => x.class_id);
  }
  if (user.role === "parent" || user.role === "student") {
    const links =
      user.role === "parent"
        ? await client.query(
            "select student_id from school_parent_students where school_id=$1 and parent_user_id=$2",
            [user.school_id, user.id],
          )
        : await client.query(
            "select student_id from school_student_accounts where school_id=$1 and user_id=$2",
            [user.school_id, user.id],
          );
    const studentIds = new Set((links.rows as { student_id: string }[]).map((x) => x.student_id));
    if (!studentIds.size) return [];
    const ws = await client.query(
      "select app_state->'students' as students from school_workspace_data where school_id=$1",
      [user.school_id],
    );
    const students = ((ws.rows[0] as { students?: { id: string; classId: string }[] } | undefined)
      ?.students ?? []) as { id: string; classId: string }[];
    return [...new Set(students.filter((s) => studentIds.has(s.id)).map((s) => s.classId))];
  }
  return [];
}

/** Announcements this user may see — targeting enforced here, not in React. */
export const postgresListAnnouncements = createServerFn({ method: "GET" }).handler(
  async (): Promise<AnnouncementRow[]> => {
    const user = await currentUser();
    await ensurePhase19Tables();
    const rows = await withSchool(user.school_id, async (client) => {
      const classIds = await viewerClassIds(client, user);
      const r = await client.query(
        `select a.*, coalesce(u.full_name, '') as created_by_name
           from school_announcements a
           left join app_users u on u.id = a.created_by
          where a.school_id = $1
          order by a.pinned desc, a.created_at desc limit 200`,
        [user.school_id],
      );
      return (r.rows as Record<string, unknown>[])
        .map((r) => announcementRow(r as unknown as AnnouncementDbRow))
        .filter((a) => announcementVisibleTo(a, { role: user.role, classIds }));
    });
    return sortAnnouncements(rows);
  },
);

export const postgresCreateAnnouncement = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      title: string;
      body: string;
      audience: string;
      classId?: string | null;
      priority?: string;
      pinned?: boolean;
      expiresAt?: string | null;
    }) => data,
  )
  .handler(async ({ data }): Promise<AnnouncementRow> => {
    const user = await currentUser();
    if (user.role !== "school_admin")
      throw new Error(`${ERR_FORBIDDEN_PREFIX} to publish announcements.`);
    const input = validateAnnouncementInput(data);
    await ensurePhase19Tables();
    const created = await withSchool(user.school_id, async (client) => {
      let className: string | null = null;
      if (input.audience === "class") {
        const ws = await client.query(
          "select app_state->'classes' as classes from school_workspace_data where school_id=$1",
          [user.school_id],
        );
        const classes = ((ws.rows[0] as { classes?: { id: string; name: string }[] } | undefined)
          ?.classes ?? []) as { id: string; name: string }[];
        const found = classes.find((c) => c.id === input.classId);
        if (!found) throw new Error("That class does not belong to this school.");
        className = found.name;
      }
      const r = await client.query(
        `insert into school_announcements
           (school_id, title, body, audience, class_id, class_name, priority, pinned, expires_at, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
        [
          user.school_id,
          input.title,
          input.body,
          input.audience,
          input.classId,
          className,
          input.priority,
          !!data.pinned,
          input.expiresAt,
          user.id,
        ],
      );
      return announcementRow({
        ...(r.rows[0] as AnnouncementDbRow),
        created_by_name: user.full_name,
      });
    });
    await writeAuditLog(
      user.school_id,
      user.id,
      "announcement.create",
      "announcement",
      created.id,
      {
        title: created.title,
        audience: created.audience,
        className: created.className,
      },
    );
    return created;
  });

export const postgresDeleteAnnouncement = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }) => {
    const user = await currentUser();
    if (user.role !== "school_admin")
      throw new Error(`${ERR_FORBIDDEN_PREFIX} to delete announcements.`);
    await ensurePhase19Tables();
    const deleted = await withSchool(user.school_id, async (client) => {
      const r = await client.query(
        "delete from school_announcements where school_id=$1 and id=$2 returning title",
        [user.school_id, data.id],
      );
      return r.rows[0] as { title: string } | undefined;
    });
    if (!deleted) throw new Error("Announcement not found.");
    await writeAuditLog(user.school_id, user.id, "announcement.delete", "announcement", data.id, {
      title: deleted.title,
    });
    return { success: true };
  });

/* ------------- Phase 20: mobile-money SMS reconciliation ------------- */

/**
 * The school's Zaad/eDahab/EVC number receives fees; the operator SMS for
 * each payment is pasted here. Parsing and matching run server-side
 * (mobile-money.ts); only an unambiguous exact match creates a payment by
 * itself — the rest wait in needs_confirm for the admin/cashier. Applying a
 * match appends a normal workspace Payment in the same transaction, so
 * invoices, reports and the activity log all see it like a hand-entered one.
 */
let phase20Ready: Promise<void> | undefined;
async function ensurePhase20Tables(): Promise<void> {
  phase20Ready ??= (async () => {
    await db().query(`
      create table if not exists public.school_mobile_money_txns (
        id uuid primary key default gen_random_uuid(),
        school_id uuid not null references public.schools(id) on delete cascade,
        provider text not null default 'unknown'
          check (provider in ('zaad','edahab','evc','unknown')),
        direction text not null default 'unknown'
          check (direction in ('in','out','unknown')),
        amount numeric, currency text not null default 'USD'
          check (currency in ('USD','SLSH')),
        balance_after numeric,
        counterparty_phone text, counterparty_name text not null default '',
        reference text not null default '', invoice_ref text not null default '',
        txn_date date, raw_text text not null, dedupe_key text not null,
        status text not null default 'unmatched'
          check (status in ('matched','needs_confirm','unmatched','ignored')),
        match_reason text not null default '',
        candidates jsonb not null default '[]'::jsonb,
        matched_invoice_id text, matched_student_id text, payment_id text,
        imported_by uuid references public.app_users(id) on delete set null,
        confirmed_by uuid references public.app_users(id) on delete set null,
        created_at timestamptz not null default now(),
        unique (school_id, dedupe_key)
      );
      create index if not exists school_mobile_money_school_idx
        on public.school_mobile_money_txns(school_id, status, created_at desc);
    `);
    await db().query(`
      alter table public.school_mobile_money_txns
        add column if not exists category text
          check (category in ('salary','rent','electricity','transport','other')),
        add column if not exists employee_id text,
        add column if not exists payroll_record_id text;
      create table if not exists public.school_mobile_money_settings (
        school_id uuid primary key references public.schools(id) on delete cascade,
        low_balance_threshold_usd numeric,
        updated_at timestamptz not null default now()
      );
      create table if not exists public.school_mobile_money_guardians (
        school_id uuid not null references public.schools(id) on delete cascade,
        phone text not null, student_id text not null,
        guardian_name text not null default '',
        times_seen integer not null default 1,
        last_seen_at timestamptz not null default now(),
        created_at timestamptz not null default now(),
        primary key (school_id, phone, student_id)
      );
      create table if not exists public.school_mobile_money_recipients (
        school_id uuid not null references public.schools(id) on delete cascade,
        phone text not null,
        category text not null
          check (category in ('salary','rent','electricity','transport','other')),
        employee_id text, recipient_name text not null default '',
        times_seen integer not null default 1,
        last_seen_at timestamptz not null default now(),
        created_at timestamptz not null default now(),
        primary key (school_id, phone)
      );
    `);
    // Phase 30: school vs personal scope, notifications, registered
    // payees, remembered numbers. Existing matched rows are school money;
    // everything else starts undecided and notifies for classification.
    await db().query(`
      alter table public.school_mobile_money_txns
        add column if not exists scope text not null default 'undecided'
          check (scope in ('school','personal','undecided'));
      update public.school_mobile_money_txns set scope='school'
        where status='matched' and scope='undecided';
      alter table public.school_mobile_money_txns
        drop constraint if exists school_mobile_money_txns_category_check;
      alter table public.school_mobile_money_txns
        add constraint school_mobile_money_txns_category_check
          check (category in ('salary','rent','electricity','water','internet','transport','other'));
      alter table public.school_mobile_money_recipients
        drop constraint if exists school_mobile_money_recipients_category_check;
      alter table public.school_mobile_money_recipients
        add constraint school_mobile_money_recipients_category_check
          check (category in ('salary','rent','electricity','water','internet','transport','other'));
      create table if not exists public.school_mobile_money_payees (
        id uuid primary key default gen_random_uuid(),
        school_id uuid not null references public.schools(id) on delete cascade,
        name text not null,
        phone text not null,
        category text not null
          check (category in ('salary','rent','electricity','water','internet','transport','other')),
        expected_amount numeric,
        day_of_month integer check (day_of_month between 1 and 31),
        created_by uuid references public.app_users(id) on delete set null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        unique (school_id, phone)
      );
      create table if not exists public.school_mobile_money_scope_rules (
        school_id uuid not null references public.schools(id) on delete cascade,
        phone text not null,
        scope text not null check (scope in ('school','personal')),
        person_name text not null default '',
        created_by uuid references public.app_users(id) on delete set null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        primary key (school_id, phone)
      );
      create table if not exists public.school_money_notifications (
        id uuid primary key default gen_random_uuid(),
        school_id uuid not null references public.schools(id) on delete cascade,
        txn_id uuid not null references public.school_mobile_money_txns(id) on delete cascade,
        phone text,
        person_name text not null default '',
        registered boolean not null default false,
        status text not null default 'pending'
          check (status in ('pending','read','dismissed','resolved')),
        resolved_scope text check (resolved_scope in ('school','personal')),
        resolved_by uuid references public.app_users(id) on delete set null,
        created_at timestamptz not null default now(),
        resolved_at timestamptz,
        unique (school_id, txn_id)
      );
      create index if not exists school_money_notifications_idx
        on public.school_money_notifications(school_id, status, created_at desc);
    `);
    await db()
      .query(
        `do $$ begin
           if exists (select 1 from pg_proc where proname = 'current_school_id') then
             execute 'alter table public.school_mobile_money_txns enable row level security';
             execute 'drop policy if exists school_mobile_money_isolation on public.school_mobile_money_txns';
             execute 'create policy school_mobile_money_isolation on public.school_mobile_money_txns using (school_id = public.current_school_id()) with check (school_id = public.current_school_id())';
             execute 'alter table public.school_mobile_money_guardians enable row level security';
             execute 'drop policy if exists school_mobile_money_guardians_isolation on public.school_mobile_money_guardians';
             execute 'create policy school_mobile_money_guardians_isolation on public.school_mobile_money_guardians using (school_id = public.current_school_id()) with check (school_id = public.current_school_id())';
             execute 'alter table public.school_mobile_money_recipients enable row level security';
             execute 'drop policy if exists school_mobile_money_recipients_isolation on public.school_mobile_money_recipients';
             execute 'create policy school_mobile_money_recipients_isolation on public.school_mobile_money_recipients using (school_id = public.current_school_id()) with check (school_id = public.current_school_id())';
             execute 'alter table public.school_mobile_money_payees enable row level security';
             execute 'drop policy if exists school_mobile_money_payees_isolation on public.school_mobile_money_payees';
             execute 'create policy school_mobile_money_payees_isolation on public.school_mobile_money_payees using (school_id = public.current_school_id()) with check (school_id = public.current_school_id())';
             execute 'alter table public.school_mobile_money_scope_rules enable row level security';
             execute 'drop policy if exists school_mobile_money_scope_rules_isolation on public.school_mobile_money_scope_rules';
             execute 'create policy school_mobile_money_scope_rules_isolation on public.school_mobile_money_scope_rules using (school_id = public.current_school_id()) with check (school_id = public.current_school_id())';
             execute 'alter table public.school_money_notifications enable row level security';
             execute 'drop policy if exists school_money_notifications_isolation on public.school_money_notifications';
             execute 'create policy school_money_notifications_isolation on public.school_money_notifications using (school_id = public.current_school_id()) with check (school_id = public.current_school_id())';
           end if;
         end $$`,
      )
      .catch(() => undefined);
  })();
  try {
    await phase20Ready;
  } catch (error) {
    phase20Ready = undefined;
    throw error;
  }
}

export type MobileMoneyStatus = "matched" | "needs_confirm" | "unmatched" | "ignored";

export interface MobileMoneyRow {
  id: string;
  provider: MobileMoneyProvider;
  direction: MobileMoneyDirection;
  amount: number | null;
  currency: MobileMoneyCurrency;
  balanceAfter: number | null;
  counterpartyPhone: string | null;
  counterpartyName: string;
  reference: string;
  invoiceRef: string;
  date: string | null;
  raw: string;
  status: MobileMoneyStatus;
  matchReason: string;
  candidates: MatchCandidate[];
  matchedInvoiceId: string | null;
  matchedStudentId: string | null;
  paymentId: string | null;
  category: ExpenseCategory | null;
  employeeId: string | null;
  payrollRecordId: string | null;
  /** Phase 30: school | personal | undecided. Only school counts. */
  scope: MoneyScope;
  createdAt: string;
}

interface MobileMoneyDbRow {
  id: string;
  provider: string;
  direction: string;
  amount: string | number | null;
  currency: string;
  balance_after: string | number | null;
  counterparty_phone: string | null;
  counterparty_name: string | null;
  reference: string | null;
  invoice_ref: string | null;
  txn_date: Date | string | null;
  raw_text: string;
  status: string;
  match_reason: string | null;
  candidates: MatchCandidate[] | null;
  matched_invoice_id: string | null;
  matched_student_id: string | null;
  payment_id: string | null;
  category: string | null;
  employee_id: string | null;
  payroll_record_id: string | null;
  scope: string | null;
  created_at: Date;
}

function mobileMoneyRow(row: MobileMoneyDbRow): MobileMoneyRow {
  const num = (v: string | number | null) => (v === null ? null : Number(v));
  return {
    id: row.id,
    provider: row.provider as MobileMoneyProvider,
    direction: row.direction as MobileMoneyDirection,
    amount: num(row.amount),
    currency: row.currency as MobileMoneyCurrency,
    balanceAfter: num(row.balance_after),
    counterpartyPhone: row.counterparty_phone,
    counterpartyName: row.counterparty_name ?? "",
    reference: row.reference ?? "",
    invoiceRef: row.invoice_ref ?? "",
    date: row.txn_date
      ? row.txn_date instanceof Date
        ? row.txn_date.toISOString().slice(0, 10)
        : String(row.txn_date).slice(0, 10)
      : null,
    raw: row.raw_text,
    status: row.status as MobileMoneyStatus,
    matchReason: row.match_reason ?? "",
    candidates: Array.isArray(row.candidates) ? row.candidates : [],
    matchedInvoiceId: row.matched_invoice_id,
    matchedStudentId: row.matched_student_id,
    paymentId: row.payment_id,
    category: (row.category as ExpenseCategory | null) ?? null,
    employeeId: row.employee_id ?? null,
    payrollRecordId: row.payroll_record_id ?? null,
    scope: (row.scope as MoneyScope | null) ?? "undecided",
    createdAt: new Date(row.created_at).toISOString(),
  };
}

function requireFinanceRole(role: string) {
  if (role !== "school_admin" && role !== "cashier")
    throw new Error(`${ERR_FORBIDDEN_PREFIX} to reconcile mobile-money payments.`);
}

/* Phase 22 learning: remember payer phone -> student (guardian) and
 * outgoing recipient phone -> category, so next time it is automatic. */
async function loadLearnedGuardians(
  client: PoolClient,
  schoolId: string,
): Promise<LearnedGuardian[]> {
  const r = await client.query(
    "select phone, student_id, guardian_name from school_mobile_money_guardians where school_id=$1",
    [schoolId],
  );
  return (r.rows as { phone: string; student_id: string; guardian_name: string }[]).map((row) => ({
    phone: row.phone,
    studentId: row.student_id,
    guardianName: row.guardian_name,
  }));
}

async function loadLearnedRecipients(
  client: PoolClient,
  schoolId: string,
): Promise<LearnedRecipient[]> {
  const r = await client.query(
    "select phone, category, employee_id from school_mobile_money_recipients where school_id=$1",
    [schoolId],
  );
  return (r.rows as { phone: string; category: ExpenseCategory; employee_id: string | null }[]).map(
    (row) => ({ phone: row.phone, category: row.category, employeeId: row.employee_id }),
  );
}

async function learnGuardian(
  client: PoolClient,
  schoolId: string,
  phone: string | null,
  studentId: string | null,
  guardianName: string,
): Promise<void> {
  const normalized = normalizePhone(phone);
  if (!normalized || !studentId) return;
  await client.query(
    `insert into school_mobile_money_guardians (school_id, phone, student_id, guardian_name)
     values ($1,$2,$3,$4)
     on conflict (school_id, phone, student_id) do update
       set times_seen = school_mobile_money_guardians.times_seen + 1,
           guardian_name = case when excluded.guardian_name <> '' then excluded.guardian_name
                                else school_mobile_money_guardians.guardian_name end,
           last_seen_at = now()`,
    [schoolId, normalized, studentId, guardianName ?? ""],
  );
}

async function learnRecipient(
  client: PoolClient,
  schoolId: string,
  phone: string | null,
  category: ExpenseCategory,
  employeeId: string | null,
  recipientName: string,
): Promise<void> {
  const normalized = normalizePhone(phone);
  if (!normalized) return;
  await client.query(
    `insert into school_mobile_money_recipients (school_id, phone, category, employee_id, recipient_name)
     values ($1,$2,$3,$4,$5)
     on conflict (school_id, phone) do update
       set category = excluded.category, employee_id = excluded.employee_id,
           recipient_name = case when excluded.recipient_name <> '' then excluded.recipient_name
                                 else school_mobile_money_recipients.recipient_name end,
           times_seen = school_mobile_money_recipients.times_seen + 1,
           last_seen_at = now()`,
    [schoolId, normalized, category, employeeId, recipientName ?? ""],
  );
}

/* Phase 30 loaders: registered payees + remembered-number scope rules. */
export interface PayeeRow extends RegisteredPayee {
  lastPaymentAt: string | null;
  lastPaymentAmount: number | null;
  totalThisMonthUsd: number;
  totalThisMonthSlsh: number;
  paymentsThisMonth: number;
}

async function loadPayees(client: PoolClient, schoolId: string): Promise<RegisteredPayee[]> {
  const r = await client.query(
    `select id, name, phone, category, expected_amount, day_of_month
       from school_mobile_money_payees where school_id=$1 order by name`,
    [schoolId],
  );
  return (
    r.rows as {
      id: string;
      name: string;
      phone: string;
      category: ExpenseCategory;
      expected_amount: string | number | null;
      day_of_month: number | null;
    }[]
  ).map((row) => ({
    id: row.id,
    name: row.name,
    phone: row.phone,
    category: row.category,
    expectedAmount: row.expected_amount === null ? null : Number(row.expected_amount),
    dayOfMonth: row.day_of_month,
  }));
}

async function loadScopeRules(client: PoolClient, schoolId: string): Promise<ScopeRule[]> {
  const r = await client.query(
    "select phone, scope, person_name from school_mobile_money_scope_rules where school_id=$1",
    [schoolId],
  );
  return (r.rows as { phone: string; scope: "school" | "personal"; person_name: string }[]).map(
    (row) => ({ phone: row.phone, scope: row.scope, personName: row.person_name }),
  );
}

/** People already in the system, by phone: guardians + staff. */
function registeredPhones(state: AppState): { phone: string; name: string }[] {
  const people: { phone: string; name: string }[] = [];
  for (const st of state.students ?? []) {
    const phone = normalizePhone(st.phone);
    if (phone) people.push({ phone, name: st.guardianName || st.fullName });
  }
  for (const emp of state.employees ?? []) {
    const phone = normalizePhone(emp.phone);
    if (phone) people.push({ phone, name: emp.fullName });
  }
  return people;
}

async function createMoneyNotification(
  client: PoolClient,
  schoolId: string,
  txnId: string,
  phone: string | null,
  personName: string,
  registered: boolean,
): Promise<void> {
  await client.query(
    `insert into school_money_notifications (school_id, txn_id, phone, person_name, registered)
     values ($1,$2,$3,$4,$5)
     on conflict (school_id, txn_id) do nothing`,
    [schoolId, txnId, phone, personName ?? "", registered],
  );
}

/** Backlog: every undecided transaction gets a notification (idempotent). */
async function ensureBacklogNotifications(client: PoolClient, schoolId: string): Promise<void> {
  await client.query(
    `insert into school_money_notifications (school_id, txn_id, phone, person_name, registered)
     select t.school_id, t.id, t.counterparty_phone, t.counterparty_name, false
       from school_mobile_money_txns t
      where t.school_id=$1 and t.scope='undecided' and t.status <> 'ignored'
     on conflict (school_id, txn_id) do nothing`,
    [schoolId],
  );
}

/**
 * Append a workspace Payment for a matched SMS. Caller holds the workspace
 * row lock (select ... for update) inside withSchool; returns the payment id
 * and the new state, or null when the invoice cannot take the amount
 * (already paid / overpayment) — the SMS then stays for the admin.
 */
function applyMobileMoneyPayment(
  state: AppState,
  txn: ParsedMobileMoneySms,
  invoiceId: string,
  amountUsd: number,
): { state: AppState; paymentId: string } | null {
  const invoice = (state.invoices ?? []).find((i) => i.id === invoiceId);
  if (!invoice) return null;
  const balance = summarizeInvoice(invoice, state.payments ?? []).balance;
  const amount = round2(amountUsd);
  if (!(amount > 0) || amount > round2(balance)) return null;
  const issued = issueNumber(
    state.counters,
    "PAY",
    (state.payments ?? []).map((p) => p.number),
  );
  const paymentId = randomBytes(16).toString("hex");
  const payment = {
    id: paymentId,
    number: issued.number,
    invoiceId,
    amount,
    method: providerPaymentMethod(txn.provider),
    date: txn.date ?? new Date().toISOString().slice(0, 10),
    reference: txn.reference || txn.invoiceRef || "",
    note: `Mobile money SMS${txn.counterpartyPhone ? ` from ${txn.counterpartyPhone}` : ""}`,
    createdAt: new Date().toISOString(),
  };
  return {
    state: {
      ...state,
      payments: [...(state.payments ?? []), payment],
      counters: issued.counters,
    },
    paymentId,
  };
}

async function saveWorkspaceAfterMobileMoney(
  client: PoolClient,
  schoolId: string,
  userId: string | null,
  role: string,
  version: number,
  next: AppState,
  details: Record<string, unknown>,
) {
  const newVersion = version + 1;
  await client.query(
    "update school_workspace_data set app_state = $2::jsonb, version = $3, updated_at = now() where school_id = $1",
    [schoolId, JSON.stringify(next), newVersion],
  );
  await syncFinancialRecords(client, schoolId, next);
  await client.query(
    `insert into school_audit_log (school_id, actor_user_id, action, entity_type, entity_id, details)
     values ($1, $2, 'mobile_money.match', 'payment', $3, $4::jsonb)`,
    [schoolId, userId, String(newVersion), JSON.stringify({ role, ...details })],
  );
}

export interface MobileMoneyImportResult {
  imported: number;
  duplicates: number;
  autoMatched: number;
  needsConfirm: number;
  unmatched: number;
  unparsed: number;
  /** Phase 30: undecided transactions that raised a notification. */
  notified: number;
  /** Phase 30: auto-classified as personal (remembered number). */
  personal: number;
}

/**
 * Phase 23 core import, shared by paste-import (logged-in admin/cashier)
 * and the Android app's SMS ingest endpoint (device token, no session).
 * Parse, de-duplicate, match, auto-apply exact matches only.
 */
export async function importMobileMoneySmsForSchool(
  schoolId: string,
  actor: { id: string | null; role: string },
  rawText: string,
  options: { throwOnEmpty?: boolean } = {},
): Promise<MobileMoneyImportResult> {
  const text = (rawText ?? "").slice(0, 100_000);
  const parsed = parseSmsPaste(text);
  const result: MobileMoneyImportResult = {
    imported: 0,
    duplicates: 0,
    autoMatched: 0,
    needsConfirm: 0,
    unmatched: 0,
    unparsed: parsed.length ? 0 : 1,
    notified: 0,
    personal: 0,
  };
  if (!parsed.length) {
    if (options.throwOnEmpty !== false)
      throw new Error("No mobile-money SMS with an amount was found in that text.");
    return result;
  }
  await ensurePhase20Tables();

  await withSchool(schoolId, async (client) => {
    const ws = await client.query(
      "select app_state, version from school_workspace_data where school_id = $1 for update",
      [schoolId],
    );
    const row = ws.rows[0] as { app_state: AppState; version: number } | undefined;
    if (!row) throw new Error("The school workspace is not set up yet.");
    let state = row.app_state;
    let stateChanged = false;
    const learnedGuardians = await loadLearnedGuardians(client, schoolId);
    const learnedRecipients = await loadLearnedRecipients(client, schoolId);
    const payees = await loadPayees(client, schoolId);
    const scopeRules = await loadScopeRules(client, schoolId);
    const people = registeredPhones(state);
    const autoApplied: { invoiceId: string; amount: number }[] = [];

    for (const txn of parsed) {
      const match = matchMobileMoneySms(
        txn,
        state.students ?? [],
        state.invoices ?? [],
        state.payments ?? [],
        learnedGuardians,
      );
      let status: MobileMoneyStatus =
        match.status === "auto"
          ? "matched"
          : match.status === "needs_confirm"
            ? "needs_confirm"
            : "unmatched";
      let paymentId: string | null = null;
      let matchedInvoiceId: string | null = null;
      let matchedStudentId: string | null = null;
      // Phase 21: outgoing money — categorize; a salary to a teacher's
      // phone for exactly their salary ticks payroll by itself.
      const month = (txn.date ?? new Date().toISOString().slice(0, 10)).slice(0, 7);
      const resolved =
        txn.direction === "out"
          ? resolveExpenseCategory(txn.raw, txn.counterpartyPhone, learnedRecipients)
          : { category: null, learned: null };
      const salary =
        txn.direction === "out"
          ? matchSalarySms(
              txn,
              state.employees ?? [],
              state.payrollRecords ?? [],
              month,
              resolved.learned?.category === "salary" ? resolved.learned.employeeId : null,
            )
          : null;
      // Phase 30: a number remembered as personal never auto-marks a
      // student paid or ticks payroll — it waits for the manager.
      const remembered = scopeRuleFor(txn.counterpartyPhone, scopeRules);
      const personalNumber = remembered?.scope === "personal";
      if (personalNumber && match.status === "auto")
        status = match.candidates.length ? "needs_confirm" : "unmatched";
      const classification = classifyTransaction({
        direction: txn.direction,
        counterpartyPhone: txn.counterpartyPhone,
        counterpartyName: txn.counterpartyName,
        autoMatchedPayment: match.status === "auto" && !personalNumber,
        autoSalary: salary?.status === "auto" && !personalNumber,
        payees,
        scopeRules,
        learnedGuardians,
        learnedRecipients,
        registeredPhones: people,
      });
      const category: ExpenseCategory | null =
        txn.direction === "out"
          ? (classification.category ??
            (salary && salary.status !== "unmatched" ? "salary" : resolved.category))
          : null;
      if (salary?.status === "needs_confirm" && !personalNumber) status = "needs_confirm";

      const inserted = await client.query(
        `insert into school_mobile_money_txns
             (school_id, provider, direction, amount, currency, balance_after,
              counterparty_phone, counterparty_name, reference, invoice_ref,
              txn_date, raw_text, dedupe_key, status, match_reason, candidates,
              matched_invoice_id, matched_student_id, imported_by, category, employee_id, scope)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17,$18,$19,$20,$21,$22)
           on conflict (school_id, dedupe_key) do nothing
           returning id`,
        [
          schoolId,
          txn.provider,
          txn.direction,
          txn.amount,
          txn.currency,
          txn.balanceAfter,
          txn.counterpartyPhone,
          txn.counterpartyName,
          txn.reference,
          txn.invoiceRef,
          txn.date,
          txn.raw,
          txn.dedupeKey,
          status,
          match.reason,
          JSON.stringify(match.candidates),
          null,
          null,
          actor.id,
          category,
          salary?.employeeId ?? salary?.candidates[0]?.employeeId ?? null,
          classification.scope,
        ],
      );
      const txnId = (inserted.rows[0] as { id: string } | undefined)?.id;
      if (!txnId) {
        result.duplicates++;
        continue;
      }
      result.imported++;

      if (match.status === "auto" && !personalNumber && match.invoiceId && txn.amount) {
        const applied = applyMobileMoneyPayment(state, txn, match.invoiceId, txn.amount);
        if (applied) {
          state = applied.state;
          stateChanged = true;
          paymentId = applied.paymentId;
          matchedInvoiceId = match.invoiceId;
          matchedStudentId =
            (state.invoices ?? []).find((i) => i.id === match.invoiceId)?.studentId ?? null;
          autoApplied.push({ invoiceId: match.invoiceId, amount: txn.amount });
          await client.query(
            `update school_mobile_money_txns
                  set status='matched', matched_invoice_id=$2, matched_student_id=$3,
                      payment_id=$4, confirmed_by=$5
                where id=$1`,
            [txnId, matchedInvoiceId, matchedStudentId, paymentId, actor.id],
          );
          result.autoMatched++;
          await learnGuardian(
            client,
            schoolId,
            txn.counterpartyPhone,
            matchedStudentId,
            txn.counterpartyName,
          );
          if (
            txn.counterpartyPhone &&
            matchedStudentId &&
            !learnedGuardians.some(
              (g) => g.phone === txn.counterpartyPhone && g.studentId === matchedStudentId,
            )
          )
            learnedGuardians.push({
              phone: txn.counterpartyPhone,
              studentId: matchedStudentId,
              guardianName: txn.counterpartyName,
            });
          continue;
        }
        // Invoice filled up between matching and applying: hand to admin.
        status = "needs_confirm";
        await client.query(
          "update school_mobile_money_txns set status='needs_confirm', scope='undecided' where id=$1",
          [txnId],
        );
        await createMoneyNotification(
          client,
          schoolId,
          txnId,
          txn.counterpartyPhone,
          classification.personName,
          classification.registered,
        );
        result.notified++;
      }
      if (salary?.status === "auto" && !personalNumber && salary.employeeId && txn.amount) {
        const emp = (state.employees ?? []).find((e) => e.id === salary.employeeId);
        const recordId = randomBytes(16).toString("hex");
        state = {
          ...state,
          payrollRecords: [
            ...(state.payrollRecords ?? []),
            {
              id: recordId,
              employeeId: salary.employeeId,
              month,
              amount: round2(txn.amount),
              paidOn: txn.date ?? new Date().toISOString().slice(0, 10),
              note: `Mobile money SMS${emp ? ` — ${emp.fullName}` : ""}`,
            },
          ],
        };
        stateChanged = true;
        await client.query(
          `update school_mobile_money_txns
                set status='matched', category='salary', employee_id=$2,
                    payroll_record_id=$3, confirmed_by=$4, match_reason='phone-salary'
              where id=$1`,
          [txnId, salary.employeeId, recordId, actor.id],
        );
        result.autoMatched++;
        await learnRecipient(
          client,
          schoolId,
          txn.counterpartyPhone,
          "salary",
          salary.employeeId,
          txn.counterpartyName,
        );
        continue;
      }
      if (classification.scope === "personal") result.personal++;
      if (classification.notify) {
        await createMoneyNotification(
          client,
          schoolId,
          txnId,
          txn.counterpartyPhone,
          classification.personName,
          classification.registered,
        );
        result.notified++;
      }
      if (status === "needs_confirm") result.needsConfirm++;
      else if (status === "unmatched") result.unmatched++;
    }

    if (stateChanged) {
      await saveWorkspaceAfterMobileMoney(
        client,
        schoolId,
        actor.id,
        actor.role,
        row.version,
        state,
        { autoApplied },
      );
    }
  });
  return result;
}

/** Paste SMS (one or many) from the web UI. */
export const postgresImportMobileMoneySms = createServerFn({ method: "POST" })
  .inputValidator((data: { text: string }) => data)
  .handler(async ({ data }): Promise<MobileMoneyImportResult> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    return importMobileMoneySmsForSchool(
      user.school_id,
      { id: user.id, role: user.role },
      data.text ?? "",
    );
  });

/* ------------- Phase 23: Android app SMS ingest (device tokens) ------------- */

/**
 * The MaamulTech Android app on the school/manager phone reads Zaad/eDahab/
 * EVC SMS from the SIM the admin chose and POSTs them to /api/sms-ingest.
 * Each phone gets its own token, created in the web UI (Lacagta Moobilka),
 * shown once, stored only as a SHA-256 hash, revocable per device. The
 * token is scoped to one school and can do nothing except ingest SMS.
 */
let phase23Ready: Promise<void> | undefined;
async function ensurePhase23Tables(): Promise<void> {
  phase23Ready ??= (async () => {
    await db().query(`
      create table if not exists public.school_sms_devices (
        id uuid primary key default gen_random_uuid(),
        school_id uuid not null references public.schools(id) on delete cascade,
        name text not null default 'Taleefanka dugsiga',
        token_hash text not null unique,
        sim_label text not null default '',
        created_by uuid references public.app_users(id) on delete set null,
        created_at timestamptz not null default now(),
        last_seen_at timestamptz,
        revoked_at timestamptz
      );
      create index if not exists school_sms_devices_school_idx
        on public.school_sms_devices(school_id, created_at desc);
    `);
    await db()
      .query(
        `do $$ begin
           if exists (select 1 from pg_proc where proname = 'current_school_id') then
             execute 'alter table public.school_sms_devices enable row level security';
             execute 'drop policy if exists school_sms_devices_isolation on public.school_sms_devices';
             execute 'create policy school_sms_devices_isolation on public.school_sms_devices using (school_id = public.current_school_id()) with check (school_id = public.current_school_id())';
           end if;
         end $$`,
      )
      .catch(() => undefined);
  })();
  try {
    await phase23Ready;
  } catch (error) {
    phase23Ready = undefined;
    throw error;
  }
}

export function smsDeviceTokenHash(token: string): string {
  return nodeCreateHash("sha256").update(token.trim()).digest("hex");
}

export interface SmsDeviceRow {
  id: string;
  name: string;
  simLabel: string;
  createdAt: string;
  lastSeenAt: string | null;
  revoked: boolean;
}

export const postgresCreateSmsDevice = createServerFn({ method: "POST" })
  .inputValidator((data: { name: string }) => data)
  .handler(async ({ data }): Promise<{ device: SmsDeviceRow; token: string }> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    await ensurePhase23Tables();
    const token = `mt_sms_${randomBytes(24).toString("base64url")}`;
    const name = (data.name ?? "").trim().slice(0, 80) || "Taleefanka dugsiga";
    const row = await withSchool(user.school_id, async (client) => {
      const r = await client.query(
        `insert into school_sms_devices (school_id, name, token_hash, created_by)
         values ($1,$2,$3,$4)
         returning id, name, sim_label, created_at, last_seen_at, revoked_at`,
        [user.school_id, name, smsDeviceTokenHash(token), user.id],
      );
      return r.rows[0] as {
        id: string;
        name: string;
        sim_label: string;
        created_at: string;
        last_seen_at: string | null;
        revoked_at: string | null;
      };
    });
    return {
      token,
      device: {
        id: row.id,
        name: row.name,
        simLabel: row.sim_label,
        createdAt: new Date(row.created_at).toISOString(),
        lastSeenAt: row.last_seen_at ? new Date(row.last_seen_at).toISOString() : null,
        revoked: Boolean(row.revoked_at),
      },
    };
  });

export const postgresListSmsDevices = createServerFn({ method: "GET" }).handler(
  async (): Promise<SmsDeviceRow[]> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    await ensurePhase23Tables();
    return withSchool(user.school_id, async (client) => {
      const r = await client.query(
        `select id, name, sim_label, created_at, last_seen_at, revoked_at
           from school_sms_devices where school_id=$1 order by created_at desc`,
        [user.school_id],
      );
      return (
        r.rows as {
          id: string;
          name: string;
          sim_label: string;
          created_at: string;
          last_seen_at: string | null;
          revoked_at: string | null;
        }[]
      ).map((row) => ({
        id: row.id,
        name: row.name,
        simLabel: row.sim_label,
        createdAt: new Date(row.created_at).toISOString(),
        lastSeenAt: row.last_seen_at ? new Date(row.last_seen_at).toISOString() : null,
        revoked: Boolean(row.revoked_at),
      }));
    });
  },
);

export const postgresRevokeSmsDevice = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    await ensurePhase23Tables();
    await withSchool(user.school_id, async (client) => {
      await client.query(
        "update school_sms_devices set revoked_at=now() where id=$1 and school_id=$2 and revoked_at is null",
        [data.id, user.school_id],
      );
    });
    return { ok: true };
  });

/**
 * Ingest SMS forwarded by the Android app. Returns null for an unknown or
 * revoked token (endpoint answers 401). Non-money SMS are counted as
 * unparsed, never an error, so the app can clear its queue.
 */
export async function ingestSmsWithDeviceToken(
  token: string,
  text: string,
  simLabel = "",
): Promise<{ result: MobileMoneyImportResult; deviceName: string } | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  await ensurePhase23Tables();
  // Device lookup is cross-school by design (token decides the school);
  // the table's RLS policy only governs logged-in school sessions.
  const found = await db().query(
    `select id, school_id, name from school_sms_devices
      where token_hash=$1 and revoked_at is null`,
    [smsDeviceTokenHash(token)],
  );
  const device = found.rows[0] as { id: string; school_id: string; name: string } | undefined;
  if (!device) return null;
  const result = await importMobileMoneySmsForSchool(
    device.school_id,
    { id: null, role: "sms_device" },
    text,
    { throwOnEmpty: false },
  );
  await db()
    .query(
      "update school_sms_devices set last_seen_at=now(), sim_label=case when $2<>'' then $2 else sim_label end where id=$1",
      [device.id, simLabel.slice(0, 120)],
    )
    .catch(() => undefined);
  return { result, deviceName: device.name };
}

export interface MoneyNotification {
  id: string;
  txnId: string;
  phone: string | null;
  personName: string;
  registered: boolean;
  status: "pending" | "read" | "dismissed" | "resolved";
  createdAt: string;
  txn: MobileMoneyRow;
}

export interface MobileMoneyOverview {
  /** School-scope history only (Phase 30). */
  rows: MobileMoneyRow[];
  /** Personal transactions — school_admin only, hidden by default in UI. */
  personalRows: MobileMoneyRow[];
  /** Undecided transactions awaiting classification (backlog). */
  undecidedRows: MobileMoneyRow[];
  notifications: MoneyNotification[];
  /** Pending + read notifications (badge). */
  notificationCount: number;
  payees: PayeeRow[];
  scopeRules: ScopeRule[];
  reports: Record<ReportPeriod, MoneyReport>;
  summary: MobileMoneySummary;
  /** Total still owed on open invoices (USD). */
  outstandingUsd: number;
  expenseReport: ReturnType<typeof expenseReport>;
  dailySummary: DailySummary;
  lowBalanceThresholdUsd: number | null;
  lowBalanceAlerts: ReturnType<typeof lowBalanceAlerts>;
  /** Incoming money unmatched for over 2 days — ids the UI warns about. */
  staleUnmatchedIds: string[];
  /** Phase 22: payer numbers learned as a student's guardian. */
  learnedGuardians: (LearnedGuardian & { studentName: string; timesSeen: number })[];
  /** Phase 22: outgoing numbers learned with a category. */
  learnedRecipients: (LearnedRecipient & { recipientName: string; timesSeen: number })[];
}

export const postgresListMobileMoney = createServerFn({ method: "GET" }).handler(
  async (): Promise<MobileMoneyOverview> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    await ensurePhase20Tables();
    return withSchool(user.school_id, async (client) => {
      await ensureBacklogNotifications(client, user.school_id);
      const r = await client.query(
        `select * from school_mobile_money_txns where school_id=$1
          order by (status='needs_confirm') desc, created_at desc limit 5000`,
        [user.school_id],
      );
      const allRows = (r.rows as MobileMoneyDbRow[]).map(mobileMoneyRow);
      const rows = allRows.filter((row) => row.scope === "school").slice(0, 500);
      const personalRows =
        user.role === "school_admin"
          ? allRows.filter((row) => row.scope === "personal").slice(0, 500)
          : [];
      const undecidedRows = allRows.filter(
        (row) => row.scope === "undecided" && row.status !== "ignored",
      );
      const ws = await client.query(
        "select app_state from school_workspace_data where school_id=$1",
        [user.school_id],
      );
      const state = (ws.rows[0] as { app_state: AppState } | undefined)?.app_state;
      const outstandingUsd = state
        ? round2(
            (state.invoices ?? []).reduce(
              (sum, inv) => sum + summarizeInvoice(inv, state.payments ?? []).balance,
              0,
            ),
          )
        : 0;
      const settings = await client.query(
        "select low_balance_threshold_usd from school_mobile_money_settings where school_id=$1",
        [user.school_id],
      );
      const threshold =
        (settings.rows[0] as { low_balance_threshold_usd: string | number | null } | undefined)
          ?.low_balance_threshold_usd ?? null;
      const thresholdUsd = threshold === null ? null : Number(threshold);
      const summary = summarizeMobileMoney(allRows);
      const today = new Date().toISOString().slice(0, 10);
      const guardianRows = await client.query(
        `select phone, student_id, guardian_name, times_seen
           from school_mobile_money_guardians where school_id=$1
          order by last_seen_at desc limit 200`,
        [user.school_id],
      );
      const recipientRows = await client.query(
        `select phone, category, employee_id, recipient_name, times_seen
           from school_mobile_money_recipients where school_id=$1
          order by last_seen_at desc limit 200`,
        [user.school_id],
      );
      const notifResult = await client.query(
        `select id, txn_id, phone, person_name, registered, status, created_at
           from school_money_notifications
          where school_id=$1 and status in ('pending','read')
          order by created_at desc limit 500`,
        [user.school_id],
      );
      const txnById = new Map(allRows.map((row) => [row.id, row]));
      const notifications = (
        notifResult.rows as {
          id: string;
          txn_id: string;
          phone: string | null;
          person_name: string;
          registered: boolean;
          status: MoneyNotification["status"];
          created_at: Date;
        }[]
      )
        .filter((n) => txnById.get(n.txn_id)?.scope === "undecided")
        .map((n) => ({
          id: n.id,
          txnId: n.txn_id,
          phone: n.phone,
          personName: n.person_name,
          registered: n.registered,
          status: n.status,
          createdAt: new Date(n.created_at).toISOString(),
          txn: txnById.get(n.txn_id)!,
        }));
      const payeeList = await loadPayees(client, user.school_id);
      const month = today.slice(0, 7);
      const payees: PayeeRow[] = payeeList.map((payee) => {
        const mine = allRows.filter(
          (row) =>
            row.direction === "out" &&
            row.scope === "school" &&
            normalizePhone(row.counterpartyPhone) === payee.phone,
        );
        const thisMonth = mine.filter((row) =>
          (row.date ?? row.createdAt.slice(0, 10)).startsWith(month),
        );
        const last = [...mine].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
        return {
          ...payee,
          lastPaymentAt: last ? (last.date ?? last.createdAt.slice(0, 10)) : null,
          lastPaymentAmount: last?.amount ?? null,
          totalThisMonthUsd: round2(
            thisMonth.filter((x) => x.currency === "USD").reduce((a, x) => a + (x.amount ?? 0), 0),
          ),
          totalThisMonthSlsh: round2(
            thisMonth.filter((x) => x.currency === "SLSH").reduce((a, x) => a + (x.amount ?? 0), 0),
          ),
          paymentsThisMonth: thisMonth.length,
        };
      });
      return {
        rows,
        personalRows,
        undecidedRows,
        notifications,
        notificationCount: notifications.length,
        payees,
        scopeRules: await loadScopeRules(client, user.school_id),
        reports: {
          daily: moneyReport(allRows, "daily", today),
          weekly: moneyReport(allRows, "weekly", today),
          monthly: moneyReport(allRows, "monthly", today),
        },
        summary,
        outstandingUsd,
        expenseReport: expenseReport(allRows, today.slice(0, 7)),
        dailySummary: dailySummary(allRows, today),
        lowBalanceThresholdUsd: thresholdUsd,
        lowBalanceAlerts: lowBalanceAlerts(summary.latestBalance, thresholdUsd),
        staleUnmatchedIds: unmatchedWarnings(
          allRows.filter((row) => row.scope === "school"),
          new Date().toISOString(),
        ).map((r) => r.id),
        learnedGuardians: (
          guardianRows.rows as {
            phone: string;
            student_id: string;
            guardian_name: string;
            times_seen: number;
          }[]
        ).map((g) => ({
          phone: g.phone,
          studentId: g.student_id,
          guardianName: g.guardian_name,
          studentName: (state?.students ?? []).find((st) => st.id === g.student_id)?.fullName ?? "",
          timesSeen: Number(g.times_seen),
        })),
        learnedRecipients: (
          recipientRows.rows as {
            phone: string;
            category: ExpenseCategory;
            employee_id: string | null;
            recipient_name: string;
            times_seen: number;
          }[]
        ).map((r) => ({
          phone: r.phone,
          category: r.category,
          employeeId: r.employee_id,
          recipientName: r.recipient_name,
          timesSeen: Number(r.times_seen),
        })),
      };
    });
  },
);

/**
 * Admin confirms an ambiguous SMS against a chosen invoice. amountUsd lets
 * the admin state the USD value of an SLSH payment (never guessed here).
 */
export const postgresConfirmMobileMoney = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string; invoiceId: string; amountUsd?: number | undefined }) => data)
  .handler(async ({ data }): Promise<{ success: true }> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    await ensurePhase20Tables();
    await withSchool(user.school_id, async (client) => {
      const txnResult = await client.query(
        "select * from school_mobile_money_txns where school_id=$1 and id=$2 for update",
        [user.school_id, data.id],
      );
      const txnRow = txnResult.rows[0] as MobileMoneyDbRow | undefined;
      if (!txnRow) throw new Error("That SMS record was not found.");
      if (txnRow.status === "matched") throw new Error("That SMS is already matched.");
      if (txnRow.direction !== "in") throw new Error("Only incoming money can pay an invoice.");
      if (txnRow.scope === "personal")
        throw new Error("This money is marked personal — classify it as school money first.");
      const row = mobileMoneyRow(txnRow);
      const amountUsd =
        data.amountUsd !== undefined && Number.isFinite(data.amountUsd)
          ? round2(data.amountUsd)
          : row.currency === "USD"
            ? (row.amount ?? 0)
            : 0;
      if (!(amountUsd > 0)) throw new Error("Enter the amount in USD that this payment covers.");

      const ws = await client.query(
        "select app_state, version from school_workspace_data where school_id = $1 for update",
        [user.school_id],
      );
      const wsRow = ws.rows[0] as { app_state: AppState; version: number } | undefined;
      if (!wsRow) throw new Error("The school workspace is not set up yet.");
      const parsed: ParsedMobileMoneySms = {
        provider: row.provider,
        direction: row.direction,
        amount: row.amount,
        currency: row.currency,
        balanceAfter: row.balanceAfter,
        counterpartyPhone: row.counterpartyPhone,
        counterpartyName: row.counterpartyName,
        reference: row.reference,
        invoiceRef: row.invoiceRef,
        date: row.date,
        raw: row.raw,
        dedupeKey: "",
      };
      const applied = applyMobileMoneyPayment(wsRow.app_state, parsed, data.invoiceId, amountUsd);
      if (!applied)
        throw new Error(
          "That invoice cannot take this amount (already paid, or more than its balance).",
        );
      const studentId =
        (wsRow.app_state.invoices ?? []).find((i) => i.id === data.invoiceId)?.studentId ?? null;
      await client.query(
        `update school_mobile_money_txns
            set status='matched', scope='school', matched_invoice_id=$2, matched_student_id=$3,
                payment_id=$4, confirmed_by=$5, match_reason='admin-confirmed'
          where id=$1`,
        [data.id, data.invoiceId, studentId, applied.paymentId, user.id],
      );
      await learnGuardian(
        client,
        user.school_id,
        row.counterpartyPhone,
        studentId,
        row.counterpartyName,
      );
      await client.query(
        `update school_money_notifications
            set status='resolved', resolved_scope='school', resolved_by=$3, resolved_at=now()
          where school_id=$1 and txn_id=$2 and status in ('pending','read','dismissed')`,
        [user.school_id, data.id, user.id],
      );
      await saveWorkspaceAfterMobileMoney(
        client,
        user.school_id,
        user.id,
        user.role,
        wsRow.version,
        applied.state,
        { confirmedTxn: data.id, invoiceId: data.invoiceId, amount: amountUsd },
      );
    });
    return { success: true };
  });

/** Mark an SMS as not-a-fee (outgoing, airtime, wrong number…). */
export const postgresIgnoreMobileMoney = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }): Promise<{ success: true }> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    await ensurePhase20Tables();
    const updated = await withSchool(user.school_id, async (client) => {
      const r = await client.query(
        `update school_mobile_money_txns set status='ignored', confirmed_by=$3
          where school_id=$1 and id=$2 and status <> 'matched' returning id`,
        [user.school_id, data.id, user.id],
      );
      return r.rows[0] as { id: string } | undefined;
    });
    if (!updated) throw new Error("That SMS record was not found or is already matched.");
    await withSchool(user.school_id, (client) =>
      client.query(
        `update school_money_notifications set status='resolved', resolved_by=$3, resolved_at=now()
          where school_id=$1 and txn_id=$2 and status in ('pending','read','dismissed')`,
        [user.school_id, data.id, user.id],
      ),
    ).catch(() => undefined);
    await writeAuditLog(user.school_id, user.id, "mobile_money.ignore", "mobile_money", data.id);
    return { success: true };
  });

/**
 * Phase 21: admin categorizes an outgoing SMS (salary/rent/electricity/
 * transport/other). Salary + employee ticks payroll for that month when no
 * record exists yet — the money already left the school number, so the
 * collected fees drop by that amount in every report.
 */
export const postgresCategorizeMobileMoney = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { id: string; category: ExpenseCategory; employeeId?: string | undefined }) => data,
  )
  .handler(async ({ data }): Promise<{ success: true; payrollTicked: boolean }> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    if (
      !["salary", "rent", "electricity", "water", "internet", "transport", "other"].includes(
        data.category,
      )
    )
      throw new Error("Choose a valid expense category.");
    await ensurePhase20Tables();
    let payrollTicked = false;
    await withSchool(user.school_id, async (client) => {
      const txnResult = await client.query(
        "select * from school_mobile_money_txns where school_id=$1 and id=$2 for update",
        [user.school_id, data.id],
      );
      const txnRow = txnResult.rows[0] as MobileMoneyDbRow | undefined;
      if (!txnRow) throw new Error("That SMS record was not found.");
      if (txnRow.direction !== "out") throw new Error("Only outgoing money has a category.");
      const row = mobileMoneyRow(txnRow);
      let payrollRecordId: string | null = row.payrollRecordId;

      if (data.category === "salary" && data.employeeId && !payrollRecordId) {
        if (row.currency !== "USD" || !row.amount)
          throw new Error("Enter this salary in USD first (SLSH is never converted by guessing).");
        const ws = await client.query(
          "select app_state, version from school_workspace_data where school_id = $1 for update",
          [user.school_id],
        );
        const wsRow = ws.rows[0] as { app_state: AppState; version: number } | undefined;
        if (!wsRow) throw new Error("The school workspace is not set up yet.");
        const state = wsRow.app_state;
        const emp = (state.employees ?? []).find((e) => e.id === data.employeeId);
        if (!emp) throw new Error("That staff member was not found.");
        const paidOn = row.date ?? new Date().toISOString().slice(0, 10);
        const month = paidOn.slice(0, 7);
        if ((state.payrollRecords ?? []).some((r) => r.employeeId === emp.id && r.month === month))
          throw new Error(`${emp.fullName} already has a salary payment recorded for ${month}.`);
        payrollRecordId = randomBytes(16).toString("hex");
        const next: AppState = {
          ...state,
          payrollRecords: [
            ...(state.payrollRecords ?? []),
            {
              id: payrollRecordId,
              employeeId: emp.id,
              month,
              amount: round2(row.amount),
              paidOn,
              note: `Mobile money SMS — ${emp.fullName}`,
            },
          ],
        };
        await saveWorkspaceAfterMobileMoney(
          client,
          user.school_id,
          user.id,
          user.role,
          wsRow.version,
          next,
          { salaryTxn: data.id, employeeId: emp.id, amount: round2(row.amount) },
        );
        payrollTicked = true;
      }

      await learnRecipient(
        client,
        user.school_id,
        row.counterpartyPhone,
        data.category,
        data.category === "salary" ? (data.employeeId ?? row.employeeId) : null,
        row.counterpartyName,
      );
      await client.query(
        `update school_money_notifications
            set status='resolved', resolved_scope='school', resolved_by=$3, resolved_at=now()
          where school_id=$1 and txn_id=$2 and status in ('pending','read','dismissed')`,
        [user.school_id, data.id, user.id],
      );
      await client.query(
        `update school_mobile_money_txns
            set category=$2, scope='school', employee_id=$3, payroll_record_id=$4,
                status = case when $5 then 'matched' else status end,
                confirmed_by=$6
          where id=$1`,
        [
          data.id,
          data.category,
          data.category === "salary" ? (data.employeeId ?? row.employeeId) : null,
          payrollRecordId,
          payrollTicked,
          user.id,
        ],
      );
    });
    await writeAuditLog(
      user.school_id,
      user.id,
      "mobile_money.categorize",
      "mobile_money",
      data.id,
    );
    return { success: true, payrollTicked };
  });

/** Phase 21: low-balance alert threshold (USD; null/0 turns it off). */
export const postgresSetMobileMoneyThreshold = createServerFn({ method: "POST" })
  .inputValidator((data: { thresholdUsd: number | null }) => data)
  .handler(async ({ data }): Promise<{ success: true }> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    await ensurePhase20Tables();
    const value =
      data.thresholdUsd !== null && Number.isFinite(data.thresholdUsd) && data.thresholdUsd > 0
        ? round2(data.thresholdUsd)
        : null;
    await withSchool(user.school_id, async (client) => {
      await client.query(
        `insert into school_mobile_money_settings (school_id, low_balance_threshold_usd)
         values ($1,$2)
         on conflict (school_id) do update
           set low_balance_threshold_usd = excluded.low_balance_threshold_usd, updated_at = now()`,
        [user.school_id, value],
      );
    });
    return { success: true };
  });

/* ------------- Phase 30: classify, notifications, payees ------------- */

const PAYEE_CATEGORIES: ExpenseCategory[] = [
  "salary",
  "rent",
  "electricity",
  "water",
  "internet",
  "transport",
  "other",
];

/**
 * Answer the notification: "Mid dugsi" (school) or "Mid shaqsi" (personal).
 * Single transaction, or bulk by phone number for the backlog. Remembering
 * the number auto-classifies its future transactions. Matched money (a
 * student payment / payroll tick already recorded) can never go personal.
 */
export const postgresClassifyMobileMoney = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      id?: string | undefined;
      phone?: string | undefined;
      scope: "school" | "personal";
      remember?: boolean | undefined;
    }) => data,
  )
  .handler(async ({ data }): Promise<{ success: true; classified: number }> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    if (data.scope !== "school" && data.scope !== "personal")
      throw new Error("Choose school or personal.");
    const phone = data.phone ? normalizePhone(data.phone) : null;
    if (!data.id && !phone) throw new Error("Choose a transaction or a phone number.");
    await ensurePhase20Tables();
    let classified = 0;
    await withSchool(user.school_id, async (client) => {
      const targets = data.id
        ? await client.query(
            "select * from school_mobile_money_txns where school_id=$1 and id=$2 for update",
            [user.school_id, data.id],
          )
        : await client.query(
            `select * from school_mobile_money_txns
              where school_id=$1 and counterparty_phone=$2 and scope='undecided'
              for update`,
            [user.school_id, phone],
          );
      const rows = targets.rows as MobileMoneyDbRow[];
      if (!rows.length) throw new Error("No undecided transaction found for that choice.");
      if (
        data.scope === "personal" &&
        rows.some((r) => r.status === "matched" || r.payment_id || r.payroll_record_id)
      )
        throw new Error(
          "Money already matched to an invoice or payroll cannot be marked personal.",
        );
      const ids = rows.map((r) => r.id);
      await client.query(
        "update school_mobile_money_txns set scope=$2, confirmed_by=$3 where school_id=$1 and id = any($4::uuid[])",
        [user.school_id, data.scope, user.id, ids],
      );
      await client.query(
        `update school_money_notifications
            set status='resolved', resolved_scope=$3, resolved_by=$4, resolved_at=now()
          where school_id=$1 and txn_id = any($2::uuid[])
            and status in ('pending','read','dismissed')`,
        [user.school_id, ids, data.scope, user.id],
      );
      classified = ids.length;
      const rememberPhone = phone ?? normalizePhone(rows[0]?.counterparty_phone);
      if (data.remember && rememberPhone) {
        await client.query(
          `insert into school_mobile_money_scope_rules (school_id, phone, scope, person_name, created_by)
           values ($1,$2,$3,$4,$5)
           on conflict (school_id, phone) do update
             set scope=excluded.scope, updated_at=now(),
                 person_name = case when excluded.person_name <> '' then excluded.person_name
                                    else school_mobile_money_scope_rules.person_name end`,
          [user.school_id, rememberPhone, data.scope, rows[0]?.counterparty_name ?? "", user.id],
        );
      }
    });
    await writeAuditLog(
      user.school_id,
      user.id,
      "mobile_money.classify",
      "mobile_money",
      data.id ?? phone,
      {
        scope: data.scope,
        classified,
        remember: !!data.remember,
      },
    );
    return { success: true, classified };
  });

/** Mark a notification read, or dismiss it (transaction stays undecided). */
export const postgresUpdateMoneyNotification = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string; status: "read" | "dismissed" }) => data)
  .handler(async ({ data }): Promise<{ success: true }> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    if (data.status !== "read" && data.status !== "dismissed")
      throw new Error("Choose read or dismissed.");
    await ensurePhase20Tables();
    const updated = await withSchool(user.school_id, async (client) => {
      const r = await client.query(
        `update school_money_notifications set status=$3
          where school_id=$1 and id=$2 and status in ('pending','read') returning id`,
        [user.school_id, data.id, data.status],
      );
      return r.rows[0] as { id: string } | undefined;
    });
    if (!updated) throw new Error("That notification was not found.");
    return { success: true };
  });

/**
 * Register/edit a payee (rent, electricity, water, internet, salary…).
 * Saving one also classifies their undecided outgoing backlog as school
 * money in that category. Deleting a payee keeps past transactions.
 */
export const postgresSaveMobileMoneyPayee = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      id?: string | undefined;
      name: string;
      phone: string;
      category: ExpenseCategory;
      expectedAmount?: number | null | undefined;
      dayOfMonth?: number | null | undefined;
    }) => data,
  )
  .handler(async ({ data }): Promise<{ success: true; id: string; classified: number }> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    const name = (data.name ?? "").trim().slice(0, 120);
    const phone = normalizePhone(data.phone);
    if (!name) throw new Error("Enter the payee's name.");
    if (!phone) throw new Error("Enter a valid Somali phone number (063/065…).");
    if (!PAYEE_CATEGORIES.includes(data.category)) throw new Error("Choose a valid category.");
    const expected =
      data.expectedAmount !== null &&
      data.expectedAmount !== undefined &&
      Number.isFinite(data.expectedAmount) &&
      data.expectedAmount > 0
        ? round2(data.expectedAmount)
        : null;
    const day =
      data.dayOfMonth !== null &&
      data.dayOfMonth !== undefined &&
      Number.isInteger(data.dayOfMonth) &&
      data.dayOfMonth >= 1 &&
      data.dayOfMonth <= 31
        ? data.dayOfMonth
        : null;
    await ensurePhase20Tables();
    let payeeId = data.id ?? "";
    let classified = 0;
    await withSchool(user.school_id, async (client) => {
      if (data.id) {
        const r = await client.query(
          `update school_mobile_money_payees
              set name=$3, phone=$4, category=$5, expected_amount=$6, day_of_month=$7, updated_at=now()
            where school_id=$1 and id=$2 returning id`,
          [user.school_id, data.id, name, phone, data.category, expected, day],
        );
        if (!r.rows[0]) throw new Error("That payee was not found.");
      } else {
        const r = await client.query(
          `insert into school_mobile_money_payees
             (school_id, name, phone, category, expected_amount, day_of_month, created_by)
           values ($1,$2,$3,$4,$5,$6,$7)
           on conflict (school_id, phone) do update
             set name=excluded.name, category=excluded.category,
                 expected_amount=excluded.expected_amount,
                 day_of_month=excluded.day_of_month, updated_at=now()
           returning id`,
          [user.school_id, name, phone, data.category, expected, day, user.id],
        );
        payeeId = (r.rows[0] as { id: string }).id;
      }
      const backlog = await client.query(
        `update school_mobile_money_txns
            set scope='school', category=$3, confirmed_by=$4
          where school_id=$1 and counterparty_phone=$2
            and direction='out' and scope='undecided' and status <> 'ignored'
          returning id`,
        [user.school_id, phone, data.category, user.id],
      );
      classified = backlog.rows.length;
      if (classified) {
        await client.query(
          `update school_money_notifications
              set status='resolved', resolved_scope='school', resolved_by=$3, resolved_at=now()
            where school_id=$1 and txn_id = any($2::uuid[])
              and status in ('pending','read','dismissed')`,
          [user.school_id, backlog.rows.map((r: { id: string }) => r.id), user.id],
        );
      }
    });
    await writeAuditLog(
      user.school_id,
      user.id,
      "mobile_money.payee_save",
      "mobile_money",
      payeeId,
      {
        category: data.category,
        classified,
      },
    );
    return { success: true, id: payeeId, classified };
  });

export const postgresDeleteMobileMoneyPayee = createServerFn({ method: "POST" })
  .inputValidator((data: { id: string }) => data)
  .handler(async ({ data }): Promise<{ success: true }> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    await ensurePhase20Tables();
    const deleted = await withSchool(user.school_id, async (client) => {
      const r = await client.query(
        "delete from school_mobile_money_payees where school_id=$1 and id=$2 returning id",
        [user.school_id, data.id],
      );
      return r.rows[0] as { id: string } | undefined;
    });
    if (!deleted) throw new Error("That payee was not found.");
    await writeAuditLog(
      user.school_id,
      user.id,
      "mobile_money.payee_delete",
      "mobile_money",
      data.id,
    );
    return { success: true };
  });

/** Forget a remembered number (future money from it asks again). */
export const postgresDeleteScopeRule = createServerFn({ method: "POST" })
  .inputValidator((data: { phone: string }) => data)
  .handler(async ({ data }): Promise<{ success: true }> => {
    const user = await currentUser();
    requireFinanceRole(user.role);
    const phone = normalizePhone(data.phone);
    if (!phone) throw new Error("Enter a valid phone number.");
    await ensurePhase20Tables();
    await withSchool(user.school_id, (client) =>
      client.query("delete from school_mobile_money_scope_rules where school_id=$1 and phone=$2", [
        user.school_id,
        phone,
      ]),
    );
    return { success: true };
  });
