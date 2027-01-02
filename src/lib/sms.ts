/**
 * Phase 13 — automatic SMS.
 *
 * Pure helpers + the textbee provider. This module has no database access
 * and no DOM: the queue itself lives in the `message_queue` table
 * (database/phase13.sql) and is drained by the worker in backend.server.ts.
 *
 * How it fits together
 * - Triggers (attendance save, exam results, monthly invoice job) plan
 *   messages with planAbsenceSms / planExamSms / planInvoiceReminders.
 *   Each candidate carries a dedupe key, so re-running a trigger can never
 *   queue the same message twice (the table has a unique index on
 *   (school_id, dedupe_key) and inserts use ON CONFLICT DO NOTHING).
 * - The worker sends pending rows through sendViaTextbee, one at a time,
 *   with a gap between sends so the gateway phone is never flooded.
 * - Provider "manual" means the existing wa.me queue: nothing is inserted
 *   into message_queue and the manual WhatsApp flow works exactly as before.
 *
 * textbee API (verified against the official docs, textbee.dev, Nov 2026):
 * - Base URL https://api.textbee.dev, auth header `x-api-key: <key>`.
 * - POST /api/v1/gateway/send-sms with JSON
 *   { "message": "...", "recipients": ["+252..."] } and optional
 *   deviceId / simSlotIndex / scheduledAt.
 * - 200 returns { data: { success, message, smsBatchId, recipientCount } }
 *   (queued) or successCount/failureCount (immediate dispatch).
 *   Acceptance is NOT delivery — the phone still has to be online.
 * - Errors: 400 (no enabled device, message > 9000 bytes, bad SIM slot),
 *   401 (bad/revoked key), 403 (account cannot send), 429 (plan limit).
 * - Free plan (Nov 2026): $0/month, 1 active device, 50 messages/day,
 *   300 messages/month; sent AND received both count. A 400-student
 *   school sending daily absence SMS will outgrow the free plan fast —
 *   Pro is $14.99/month for 5,000 messages/month.
 * - Phase 13.1: the worker enforces the free-plan caps PER SCHOOL
 *   (50/day, 300/month) — when a cap is hit, rows wait for the next UTC
 *   day / 1st of next month; nothing is dropped and nothing is sent over
 *   the cap. Config is per school (API key + device ID in the school's
 *   own settings): one key per school = one 300/month pool per school.
 *   The server .env TEXTBEE_API_KEY is only a fallback for the first
 *   school / backwards compatibility.
 */
import {
  absentMessage,
  absentStudents,
  DEFAULT_BULK_TEMPLATES,
  invoiceMessage,
  outstandingGuardians,
} from "./bulk-messages";
import type { AppState } from "./types";

/**
 * How automatic absence messages leave the school:
 * - "manual": nothing sends by itself (existing wa.me queue) — default.
 * - "textbee": SMS through the school's gateway phone (Phase 13).
 * - "whatsapp": the four approved WhatsApp templates (absence,
 *   invoice, exam, homework — see whatsapp-template.ts), each gated
 *   by its own trigger toggle.
 */
export type SmsProvider = "manual" | "textbee" | "whatsapp";

/** Kinds of automatic message. "test" is the Settings test SMS. */
export type SmsKind =
  "absence" | "exam_result" | "invoice_reminder" | "homework" | "quran_lesson" | "test";

/** One planned message: everything the queue row needs. */
export interface SmsCandidate {
  /** E.164 number, e.g. +252612345678. */
  to: string;
  body: string;
  dedupeKey: string;
  studentId: string | null;
  invoiceId: string | null;
  /** Invoice reminders only: the YYYY-MM the reminder is for. */
  month: string | null;
  /** Queue provider for this row; absent = "textbee" (the SMS flows).
   *  WhatsApp template rows carry "whatsapp_template". */
  provider?: string | undefined;
}

export function smsDedupeKey(kind: SmsKind, ...parts: string[]): string {
  return [kind, ...parts].join(":");
}

/**
 * Queue insert SQL (params: school, kind, phone, body, device, dedupe,
 * student, invoice, month, provider). Absence re-saves revive a FAILED
 * row to pending with the fresh body/envelope — e.g. rows that failed
 * 401 under a revoked WhatsApp token must send once the token is fixed,
 * instead of their dedupe key blocking the absence forever. Sent,
 * pending and sending rows are never touched (no duplicates), and an
 * "outcome unknown" failure is never revived: Meta may have accepted
 * it, so retrying could double-send. Other kinds keep DO NOTHING.
 */
export function messageQueueInsertSql(kind: SmsKind): string {
  const base = `insert into message_queue
         (school_id, kind, status, recipient_phone, message, provider, device_id,
          dedupe_key, student_id, invoice_id, month)
       values ($1, $2, 'pending', $3, $4, $10, $5, $6, $7, $8, $9)
       on conflict (school_id, dedupe_key)`;
  if (kind !== "absence") return `${base} do nothing`;
  return `${base} do update set
         status = 'pending', recipient_phone = excluded.recipient_phone,
         message = excluded.message, provider = excluded.provider,
         device_id = excluded.device_id, student_id = excluded.student_id,
         attempts = 0, last_error = null, external_id = null,
         sent_at = null, next_attempt_at = null, updated_at = now()
       where message_queue.kind = 'absence'
         and message_queue.status = 'failed'
         and coalesce(message_queue.last_error, '') not like '%outcome unknown%'`;
}

/**
 * Normalise a guardian phone to E.164 for textbee (international format).
 * Somali numbers arrive as "+252 61 ...", "061...", "61..." or "25261...".
 * Returns null when the number cannot be used.
 */
export function toE164(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("252") && digits.length === 12) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 10) return `+252${digits.slice(1)}`;
  if (digits.length === 9) return `+252${digits}`;
  if (digits.length >= 7 && digits.length <= 15) return `+${digits}`;
  return null;
}

/**
 * Fill the Phase 13 (and older) fields a stored state may be missing.
 * States saved before Phase 13 have no smsProvider; they behave as
 * "manual" — nothing sends automatically until the admin switches it on.
 * Phase 13.1: states saved before 13.1 have no smsTriggers (all three
 * default as below) and no textbeeApiKey (empty = .env fallback).
 */
export function withSmsDefaults(state: AppState): AppState {
  const partial = state as Partial<AppState>;
  return {
    ...state,
    bulkTemplates: state.bulkTemplates ?? { ...DEFAULT_BULK_TEMPLATES },
    messageSenderName: state.messageSenderName ?? "",
    smsProvider: partial.smsProvider ?? "manual",
    textbeeDeviceId: partial.textbeeDeviceId ?? "",
    textbeeApiKey: partial.textbeeApiKey ?? "",
    smsTriggers: { ...DEFAULT_SMS_TRIGGERS, ...(partial.smsTriggers ?? {}) },
  };
}

/** Which kinds of automatic message a school may queue. */
export type SmsTriggerKind =
  "absence" | "exam_result" | "invoice_reminder" | "homework" | "quran_lesson";
export type SmsTriggers = Record<SmsTriggerKind, boolean>;

/**
 * Free 300/month cannot carry all three triggers for a ~400-student
 * school (~1,240/month if all three run), so only the time-sensitive one
 * is on by default. The admin turns the others on in Settings — or
 * upgrades to Pro ($14.99/month, 5,000/month).
 */
export const DEFAULT_SMS_TRIGGERS: SmsTriggers = {
  absence: true,
  exam_result: false,
  invoice_reminder: false,
  homework: false,
  quran_lesson: false,
};

/**
 * Per-school textbee API key. The school's own key (Settings) wins; the
 * server .env TEXTBEE_API_KEY is the fallback for the first school and
 * for states saved before Phase 13.1. Undefined = no key configured for
 * this school (the triggers refuse to queue, the worker skips its rows).
 */
export function resolveTextbeeApiKey(state: AppState, envApiKey?: string): string | undefined {
  const own = state.textbeeApiKey?.trim();
  if (own) return own;
  const env = envApiKey?.trim();
  return env ? env : undefined;
}

/* ------------------------------ free-plan caps ------------------------------ */

/** Free textbee plan caps (verified textbee.dev, Nov 2026). */
export const TEXTBEE_FREE_DAILY_LIMIT = 50;
export const TEXTBEE_FREE_MONTHLY_LIMIT = 300;

/** Quota state for one school, from its sent rows. */
export interface SmsQuota {
  sentToday: number;
  sentThisMonth: number;
  dailyLimit: number;
  monthlyLimit: number;
  /** Messages still allowed (the tighter of the two caps). */
  remaining: number;
  /** Which cap is hit, if any — "daily" resets at UTC midnight,
   *  "monthly" on the 1st of next month. */
  blockedBy: "daily" | "monthly" | null;
}

export function smsQuotaStatus(sentToday: number, sentThisMonth: number): SmsQuota {
  const dailyRemaining = Math.max(0, TEXTBEE_FREE_DAILY_LIMIT - sentToday);
  const monthlyRemaining = Math.max(0, TEXTBEE_FREE_MONTHLY_LIMIT - sentThisMonth);
  const blockedBy = dailyRemaining <= 0 ? "daily" : monthlyRemaining <= 0 ? "monthly" : null;
  return {
    sentToday,
    sentThisMonth,
    dailyLimit: TEXTBEE_FREE_DAILY_LIMIT,
    monthlyLimit: TEXTBEE_FREE_MONTHLY_LIMIT,
    remaining: Math.min(dailyRemaining, monthlyRemaining),
    blockedBy,
  };
}

/** When a cap-hit row may be tried again (UTC midnight / 1st of next month). */
export function smsQuotaRetryAt(blockedBy: "daily" | "monthly", now = new Date()): Date {
  const d = new Date(now);
  if (blockedBy === "daily") {
    d.setUTCDate(d.getUTCDate() + 1);
    d.setUTCHours(0, 0, 0, 0);
  } else {
    d.setUTCMonth(d.getUTCMonth() + 1, 1);
    d.setUTCHours(0, 0, 0, 0);
  }
  return d;
}

/** Absence candidates for the students just marked absent. */
export function planAbsenceSms(
  state: AppState,
  date: string,
  classId: string,
  studentIds: string[],
  orgType?: string,
): { candidates: SmsCandidate[]; skippedNoPhone: number } {
  const s = withSmsDefaults(state);
  const wanted = new Set(studentIds);
  const rows = absentStudents(s, date, classId).filter((r) => wanted.has(r.student.id));
  const candidates: SmsCandidate[] = [];
  let skippedNoPhone = 0;
  for (const row of rows) {
    const to = toE164(row.phone);
    if (!to) {
      skippedNoPhone++;
      continue;
    }
    candidates.push({
      to,
      body: absentMessage(s, row, date, orgType),
      dedupeKey: smsDedupeKey("absence", row.student.id, date),
      studentId: row.student.id,
      invoiceId: null,
      month: null,
    });
  }
  return { candidates, skippedNoPhone };
}

/** Shared planner for one message per student (exam results, invoice reminders). */
function planStudentSms(
  state: AppState,
  kind: SmsKind,
  dedupeParts: (studentId: string) => string[],
  items: { studentId: string; body: string }[],
  month: string | null,
): { candidates: SmsCandidate[]; skippedNoPhone: number } {
  const candidates: SmsCandidate[] = [];
  let skippedNoPhone = 0;
  for (const item of items) {
    const student = state.students.find((x) => x.id === item.studentId);
    const to = student ? toE164(student.phone || "") : null;
    if (!to) {
      skippedNoPhone++;
      continue;
    }
    candidates.push({
      to,
      body: item.body,
      dedupeKey: smsDedupeKey(kind, ...dedupeParts(item.studentId)),
      studentId: item.studentId,
      invoiceId: null,
      month,
    });
  }
  return { candidates, skippedNoPhone };
}

/** Exam-result candidates from rows the user already composed (body as shown). */
export function planExamSms(
  state: AppState,
  examKey: string,
  items: { studentId: string; body: string }[],
): { candidates: SmsCandidate[]; skippedNoPhone: number } {
  return planStudentSms(state, "exam_result", (id) => [id, examKey], items, null);
}

/**
 * Homework candidates (textbee) for students marked not-submitted on
 * one assignment. Body is the approved hawl_guri template text, so
 * SMS and WhatsApp guardians read the same words; dedupe key
 * homework:<student>:<assignmentId> is shared across channels.
 */
export function planHomeworkSms(
  state: AppState,
  assignmentId: string,
  studentIds: string[],
): { candidates: SmsCandidate[]; skippedNoPhone: number } {
  const candidates: SmsCandidate[] = [];
  let skippedNoPhone = 0;
  for (const studentId of [...new Set(studentIds)]) {
    const student = state.students.find((x) => x.id === studentId);
    if (!student) continue;
    const to = toE164(student.phone || "");
    if (!to) {
      skippedNoPhone++;
      continue;
    }
    candidates.push({
      to,
      body:
        `Assalamu alaikum ${student.guardianName || "Waalid"}. Ardayga ${student.fullName} ` +
        `hawshii guriga ma soo gudbin. Fadlan xafiiska dugsiga la soo xiriir.`,
      dedupeKey: smsDedupeKey("homework", studentId, assignmentId),
      studentId,
      invoiceId: null,
      month: null,
    });
  }
  return { candidates, skippedNoPhone };
}

/** Invoice-reminder candidates from rows the user already composed (body as shown). */
export function planInvoiceSms(
  state: AppState,
  month: string,
  items: { studentId: string; body: string }[],
): { candidates: SmsCandidate[]; skippedNoPhone: number } {
  return planStudentSms(state, "invoice_reminder", (id) => [id, month], items, month);
}

/**
 * Invoice-reminder candidates for guardians with an outstanding balance —
 * the same rule as the manual 1st-of-month button (balance > 0). Full/Free
 * scholarship students normally owe $0 and get none, but one with a real
 * outstanding charge (e.g. a non-covered extra) does get one.
 * `existingDedupeKeys` holds the dedupe keys already queued for this month,
 * so the monthly job is idempotent: running it twice in one month queues
 * nothing the second time.
 */
export function planInvoiceReminders(
  state: AppState,
  month: string,
  existingDedupeKeys: ReadonlySet<string>,
  orgType?: string,
): { candidates: SmsCandidate[]; skippedNoPhone: number; skippedAlreadyQueued: number } {
  const s = withSmsDefaults(state);
  const candidates: SmsCandidate[] = [];
  let skippedNoPhone = 0;
  let skippedAlreadyQueued = 0;
  for (const row of outstandingGuardians(s)) {
    const key = smsDedupeKey("invoice_reminder", row.student.id, month);
    if (existingDedupeKeys.has(key)) {
      skippedAlreadyQueued++;
      continue;
    }
    const to = toE164(row.student.phone || "");
    if (!to) {
      skippedNoPhone++;
      continue;
    }
    candidates.push({
      to,
      body: invoiceMessage(s, row, month, orgType),
      dedupeKey: key,
      studentId: row.student.id,
      invoiceId: null,
      month,
    });
  }
  return { candidates, skippedNoPhone, skippedAlreadyQueued };
}

/* ------------------------------ textbee provider ------------------------------ */

export const TEXTBEE_DEFAULT_BASE_URL = "https://api.textbee.dev";
export const TEXTBEE_SEND_PATH = "/api/v1/gateway/send-sms";

export interface TextbeeSendOptions {
  /** Server .env TEXTBEE_API_KEY — never hardcoded, never logged. */
  apiKey: string;
  /** Server .env TEXTBEE_API_URL (default: the hosted API). */
  baseUrl?: string | undefined;
  /** Optional device id (Settings) — empty means the account default. */
  deviceId?: string | undefined;
  /** Injectable for tests; defaults to the global fetch. */
  fetchFn?: typeof fetch | undefined;
}

export interface TextbeeSendResult {
  ok: boolean;
  smsBatchId?: string | undefined;
  error?: string | undefined;
  /** True when the failure is transient (network, 429, 5xx) and a retry may help. */
  retryable: boolean;
  /** True when textbee refused with 429 (plan limit hit) — the worker
   *  waits for the next UTC day instead of retrying in minutes. */
  limitHit?: boolean | undefined;
}

/**
 * Send one SMS through textbee. Plain fetch, no SDK and no new dependency.
 * The API key travels only in the `x-api-key` header and is never logged
 * or included in the returned error.
 */
export async function sendViaTextbee(
  to: string,
  message: string,
  opts: TextbeeSendOptions,
): Promise<TextbeeSendResult> {
  const base = (opts.baseUrl ?? TEXTBEE_DEFAULT_BASE_URL).replace(/\/+$/, "");
  const payload: Record<string, unknown> = { message, recipients: [to] };
  if (opts.deviceId) payload["deviceId"] = opts.deviceId;
  const doFetch = opts.fetchFn ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${base}${TEXTBEE_SEND_PATH}`, {
      method: "POST",
      headers: { "x-api-key": opts.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Network error",
      retryable: true,
    };
  }
  let data: { data?: { success?: boolean; message?: string; smsBatchId?: string } } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    /* a non-JSON error body carries no extra detail */
  }
  if (res.ok && data.data?.success !== false) {
    return { ok: true, smsBatchId: data.data?.smsBatchId, retryable: false };
  }
  const detail = data.data?.message || res.statusText || `HTTP ${res.status}`;
  if (res.status === 429) {
    return {
      ok: false,
      error: `textbee plan limit reached (429): ${detail}`,
      retryable: true,
      limitHit: true,
    };
  }
  if (res.status === 401) {
    return { ok: false, error: "textbee API key is invalid (401)", retryable: false };
  }
  if (res.status === 400) {
    return { ok: false, error: `textbee rejected the send (400): ${detail}`, retryable: false };
  }
  if (res.status === 403) {
    return { ok: false, error: "textbee account cannot send (403)", retryable: false };
  }
  return {
    ok: false,
    error: `textbee send failed (${res.status}): ${detail}`,
    retryable: res.status >= 500,
  };
}

/* ------------------------------ worker tuning ------------------------------ */

/** How often the worker wakes up to drain the queue. */
export const SMS_WORKER_INTERVAL_MS = 30_000;
/** Rows claimed per tick — with the gap below this is at most ~10/minute. */
export const SMS_WORKER_BATCH_SIZE = 5;
/** Seconds between two sends in one tick (the gateway phone sends one by one). */
export const SMS_SEND_GAP_MS = 6_000;
/** Failed rows are retried this many times, then left as failed. */
export const SMS_MAX_ATTEMPTS = 3;
/** Retry backoff: attempt N waits N × this many minutes before the next try. */
export const SMS_RETRY_DELAY_MINUTES = 5;
/** A row stuck in "sending" longer than this is treated as pending again. */
export const SMS_STALE_SENDING_MINUTES = 10;
