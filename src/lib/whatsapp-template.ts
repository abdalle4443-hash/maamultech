/**
 * WhatsApp Cloud API — approved Utility templates (business-initiated).
 *
 * Phase 31 wires all four approved templates (English, Utility,
 * Active in WhatsApp Manager, verified 2027-01-01):
 * - `maqnaansho_arday` (absence):  {{1}} guardian, {{2}} student.
 * - `qaansheeg_lacag` (invoice):   {{1}} guardian, {{2}} student,
 *   {{3}} amount — the template body already carries the "$", so the
 *   parameter is a plain number ("15", "15.50").
 * - `hawl_guri` (homework):        {{1}} guardian, {{2}} student.
 * - `imtixaan_arday` (exam):       {{1}} guardian, {{2}} student,
 *   {{3}} result summary (e.g. "Mathematics: 85/100").
 *
 * Safety model (same as Phase 13 SMS):
 * - Nothing queues unless a school admin explicitly selects the
 *   "whatsapp" provider in Settings AND the matching trigger is on.
 *   The default provider stays "manual"; invoice/exam/homework
 *   triggers default off, absence keeps its existing opt-in state.
 * - Queue rows reuse message_queue with provider "whatsapp_template"
 *   and the SAME dedupe keys as the SMS flows (absence:<student>:<date>,
 *   invoice_reminder:<student>:<month>, exam_result:<student>:<examKey>,
 *   homework:<student>:<assignmentId>), so re-clicking — or switching
 *   channel — can never double-notify a parent for the same notice.
 * - The queue `message` column stores a small JSON envelope with the
 *   template parameters (no schema migration needed); the rendered
 *   text is kept inside it for human inspection in the queue.
 * - The access token / phone-number id come only from server env
 *   (WHATSAPP_ACCESS_TOKEN / WHATSAPP_PHONE_NUMBER_ID); they are never
 *   logged, never returned to the browser, never stored per school.
 * - Meta has no idempotency key for sends, so an ambiguous network
 *   failure (timeout / connection drop, where Meta may already have
 *   accepted the message) is NOT retried — the row fails with an
 *   "outcome unknown" error instead of risking a duplicate paid
 *   message. Only explicit HTTP error responses are retried (429/5xx).
 */
import { absentStudents, outstandingGuardians, studentBalance } from "./bulk-messages";
import { smsDedupeKey, toE164, withSmsDefaults, type SmsCandidate } from "./sms";
import type { AppState } from "./types";

export const WHATSAPP_ABSENCE_TEMPLATE = "maqnaansho_arday";
export const WHATSAPP_INVOICE_TEMPLATE = "qaansheeg_lacag";
export const WHATSAPP_HOMEWORK_TEMPLATE = "hawl_guri";
export const WHATSAPP_EXAM_TEMPLATE = "imtixaan_arday";
/** Meta language code for the approved templates (created as English). */
export const WHATSAPP_TEMPLATE_LANGUAGE = "en";
/** Alias kept for the absence flow's existing imports/tests. */
export const WHATSAPP_ABSENCE_TEMPLATE_LANGUAGE = WHATSAPP_TEMPLATE_LANGUAGE;
/** Queue provider value for template rows in message_queue. */
export const WHATSAPP_TEMPLATE_PROVIDER = "whatsapp_template";

/** Message kinds that can go out as a WhatsApp template. */
export type WhatsAppTemplateKind = "absence" | "invoice_reminder" | "exam_result" | "homework";

interface TemplateSpec {
  name: string;
  /** Exact approved body with {{n}} placeholders, in parameter order. */
  body: string;
  /** Fallback per parameter when a value sanitises to empty. */
  fallbacks: string[];
}

export const WHATSAPP_TEMPLATES: Record<WhatsAppTemplateKind, TemplateSpec> = {
  absence: {
    name: WHATSAPP_ABSENCE_TEMPLATE,
    body:
      "Assalamu alaikum {{1}}. Ardayga {{2}} maanta dugsiga waa ka " +
      "maqan yahay. Fadlan xafiiska dugsiga la soo xiriir.",
    fallbacks: ["Waalid", "Arday"],
  },
  invoice_reminder: {
    name: WHATSAPP_INVOICE_TEMPLATE,
    body:
      "Assalamu alaikum {{1}}. Qaansheegta ardayga {{2}} waa ${{3}}. " +
      "Fadlan xafiiska dugsiga la soo xiriir.",
    fallbacks: ["Waalid", "Arday", "0"],
  },
  homework: {
    name: WHATSAPP_HOMEWORK_TEMPLATE,
    body:
      "Assalamu alaikum {{1}}. Ardayga {{2}} hawshii guriga ma soo " +
      "gudbin. Fadlan xafiiska dugsiga la soo xiriir.",
    fallbacks: ["Waalid", "Arday"],
  },
  exam_result: {
    name: WHATSAPP_EXAM_TEMPLATE,
    body:
      "Assalamu alaikum {{1}}. Ardayga {{2}} imtixaanku waa {{3}}. " +
      "Fadlan xafiiska dugsiga la soo xiriir.",
    fallbacks: ["Waalid", "Arday", "-"],
  },
};

const KIND_BY_TEMPLATE_NAME = new Map<string, WhatsAppTemplateKind>(
  (Object.entries(WHATSAPP_TEMPLATES) as [WhatsAppTemplateKind, TemplateSpec][]).map(
    ([kind, spec]) => [spec.name, kind],
  ),
);

/** Rendered template text, exactly as the approved template reads. */
export function renderWhatsAppTemplate(kind: WhatsAppTemplateKind, parameters: string[]): string {
  const spec = WHATSAPP_TEMPLATES[kind];
  return spec.body.replace(/\{\{(\d+)\}\}/g, (_m, n: string) => parameters[Number(n) - 1] ?? "");
}

/** Rendered absence text, exactly as the approved template reads. */
export function renderAbsenceTemplate(parent: string, student: string): string {
  return renderWhatsAppTemplate("absence", [parent, student]);
}

/**
 * Meta rejects template parameters containing newlines, tabs or more
 * than four consecutive spaces. Collapse all whitespace runs to one
 * space and cap the length; empty becomes a safe fallback.
 */
export function sanitizeTemplateParameter(value: string, fallback: string): string {
  const clean = value.replace(/\s+/g, " ").trim().slice(0, 200);
  return clean || fallback;
}

/**
 * Invoice amount parameter: the template already prints "$", so this
 * is a plain number — "15" for whole dollars, "15.50" otherwise.
 * Returns null for anything that is not a positive amount, so a
 * broken balance can never queue a "$0" / "$NaN" reminder.
 */
export function formatAmountParameter(value: number | string): string | null {
  const amount = typeof value === "number" ? value : Number(String(value).replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const rounded = Math.round(amount * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

export interface WhatsAppTemplateEnvelope {
  v: 1;
  template: string;
  language: string;
  parameters: string[];
  body: string;
}

export function encodeWhatsAppTemplateMessage(
  kind: WhatsAppTemplateKind,
  parameters: string[],
): string {
  const spec = WHATSAPP_TEMPLATES[kind];
  const clean = spec.fallbacks.map((fallback, i) =>
    sanitizeTemplateParameter(parameters[i] ?? "", fallback),
  );
  const envelope: WhatsAppTemplateEnvelope = {
    v: 1,
    template: spec.name,
    language: WHATSAPP_TEMPLATE_LANGUAGE,
    parameters: clean,
    body: renderWhatsAppTemplate(kind, clean),
  };
  return JSON.stringify(envelope);
}

export function encodeAbsenceTemplateMessage(parent: string, student: string): string {
  return encodeWhatsAppTemplateMessage("absence", [parent, student]);
}

/**
 * Parse a queued whatsapp_template row's message column. Strict on
 * purpose: only one of the four approved templates, in the approved
 * language, with exactly that template's parameter count and every
 * parameter non-empty, may ever be sent — anything else fails the
 * row instead of sending something unapproved.
 */
export function decodeWhatsAppTemplateMessage(
  message: string,
): (WhatsAppTemplateEnvelope & { kind: WhatsAppTemplateKind }) | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const e = parsed as Partial<WhatsAppTemplateEnvelope>;
  if (e.v !== 1) return null;
  if (typeof e.template !== "string") return null;
  const kind = KIND_BY_TEMPLATE_NAME.get(e.template);
  if (!kind) return null;
  if (e.language !== WHATSAPP_TEMPLATE_LANGUAGE) return null;
  const spec = WHATSAPP_TEMPLATES[kind];
  if (!Array.isArray(e.parameters) || e.parameters.length !== spec.fallbacks.length) return null;
  const parameters: string[] = [];
  for (const value of e.parameters) {
    if (typeof value !== "string") return null;
    const clean = sanitizeTemplateParameter(value, "");
    if (!clean) return null;
    parameters.push(clean);
  }
  // The invoice amount must still be a plain positive number.
  if (kind === "invoice_reminder" && formatAmountParameter(parameters[2]!) !== parameters[2])
    return null;
  return {
    v: 1,
    kind,
    template: spec.name,
    language: WHATSAPP_TEMPLATE_LANGUAGE,
    parameters,
    body: renderWhatsAppTemplate(kind, parameters),
  };
}

/** Absence-only decode (existing callers/tests); other templates reject. */
export function decodeAbsenceTemplateMessage(
  message: string,
): (WhatsAppTemplateEnvelope & { parameters: [string, string] }) | null {
  const envelope = decodeWhatsAppTemplateMessage(message);
  if (!envelope || envelope.kind !== "absence") return null;
  return { ...envelope, parameters: [envelope.parameters[0]!, envelope.parameters[1]!] };
}

function guardianCandidate(
  state: AppState,
  kind: WhatsAppTemplateKind,
  studentId: string,
  detail: string | undefined,
  dedupeKey: string,
  month: string | null,
): { candidate: SmsCandidate } | { skipped: "noPhone" | "invalid" } {
  const student = state.students.find((x) => x.id === studentId);
  if (!student) return { skipped: "invalid" };
  const to = toE164(student.phone || "");
  if (!to) return { skipped: "noPhone" };
  const parameters = [student.guardianName || "", student.fullName];
  if (WHATSAPP_TEMPLATES[kind].fallbacks.length > 2) {
    if (!detail || !sanitizeTemplateParameter(detail, "")) return { skipped: "invalid" };
    parameters.push(detail);
  }
  return {
    candidate: {
      to,
      body: encodeWhatsAppTemplateMessage(kind, parameters),
      dedupeKey,
      studentId,
      invoiceId: null,
      month,
      provider: WHATSAPP_TEMPLATE_PROVIDER,
    },
  };
}

/** Absence template candidates for the students just marked absent. */
export function planAbsenceWhatsApp(
  state: AppState,
  date: string,
  classId: string,
  studentIds: string[],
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
      body: encodeAbsenceTemplateMessage(row.guardianName, row.student.fullName),
      // Same key as the SMS absence flow: one absence notification per
      // student + date across channels, however often attendance re-saves.
      dedupeKey: smsDedupeKey("absence", row.student.id, date),
      studentId: row.student.id,
      invoiceId: null,
      month: null,
      provider: WHATSAPP_TEMPLATE_PROVIDER,
    });
  }
  return { candidates, skippedNoPhone };
}

/**
 * Invoice-reminder template candidates. With `items` (Messages page)
 * the amount comes from the row's balance detail when present, else
 * the student's live outstanding balance; without items (monthly
 * job) every guardian with a balance > 0 is planned. Dedupe key is
 * the SMS one — invoice_reminder:<student>:<month> — so the monthly
 * job, the manual button and a channel switch can never double-send
 * one month's reminder.
 */
export function planInvoiceWhatsApp(
  state: AppState,
  month: string,
  items?: { studentId: string; detail?: string | undefined }[],
  existingDedupeKeys?: ReadonlySet<string>,
): { candidates: SmsCandidate[]; skippedNoPhone: number; skippedAlreadyQueued: number } {
  const s = withSmsDefaults(state);
  const rows =
    items && items.length > 0
      ? items.map((i) => ({
          studentId: i.studentId,
          amount: formatAmountParameter(i.detail ?? studentBalance(s, i.studentId)),
        }))
      : outstandingGuardians(s).map((r) => ({
          studentId: r.student.id,
          amount: formatAmountParameter(r.balance),
        }));
  const candidates: SmsCandidate[] = [];
  let skippedNoPhone = 0;
  let skippedAlreadyQueued = 0;
  for (const row of rows) {
    const dedupeKey = smsDedupeKey("invoice_reminder", row.studentId, month);
    if (existingDedupeKeys?.has(dedupeKey)) {
      skippedAlreadyQueued++;
      continue;
    }
    if (!row.amount) continue; // no positive balance — nothing to remind about
    const planned = guardianCandidate(
      s,
      "invoice_reminder",
      row.studentId,
      row.amount,
      dedupeKey,
      month,
    );
    if ("skipped" in planned) {
      if (planned.skipped === "noPhone") skippedNoPhone++;
      continue;
    }
    candidates.push(planned.candidate);
  }
  return { candidates, skippedNoPhone, skippedAlreadyQueued };
}

/**
 * Exam-result template candidates from the rows the user composed;
 * `detail` is the marks summary ("Mathematics: 85/100", or the
 * all-subjects summary). Dedupe key matches the SMS flow:
 * exam_result:<student>:<examKey>.
 */
export function planExamWhatsApp(
  state: AppState,
  examKey: string,
  items: { studentId: string; detail?: string | undefined }[],
): { candidates: SmsCandidate[]; skippedNoPhone: number } {
  const s = withSmsDefaults(state);
  const candidates: SmsCandidate[] = [];
  let skippedNoPhone = 0;
  for (const item of items) {
    const planned = guardianCandidate(
      s,
      "exam_result",
      item.studentId,
      item.detail,
      smsDedupeKey("exam_result", item.studentId, examKey),
      null,
    );
    if ("skipped" in planned) {
      if (planned.skipped === "noPhone") skippedNoPhone++;
      continue;
    }
    candidates.push(planned.candidate);
  }
  return { candidates, skippedNoPhone };
}

/**
 * Homework template candidates for students marked not-submitted on
 * one assignment. Dedupe key homework:<student>:<assignmentId> — one
 * notice per student per assignment, however often the mark toggles.
 */
export function planHomeworkWhatsApp(
  state: AppState,
  assignmentId: string,
  studentIds: string[],
): { candidates: SmsCandidate[]; skippedNoPhone: number } {
  const s = withSmsDefaults(state);
  const candidates: SmsCandidate[] = [];
  let skippedNoPhone = 0;
  for (const studentId of [...new Set(studentIds)]) {
    const planned = guardianCandidate(
      s,
      "homework",
      studentId,
      undefined,
      smsDedupeKey("homework", studentId, assignmentId),
      null,
    );
    if ("skipped" in planned) {
      if (planned.skipped === "noPhone") skippedNoPhone++;
      continue;
    }
    candidates.push(planned.candidate);
  }
  return { candidates, skippedNoPhone };
}

/** True when the server env can send WhatsApp templates at all. */
export function whatsappTemplateConfigured(env: {
  WHATSAPP_ACCESS_TOKEN?: string | undefined;
  WHATSAPP_PHONE_NUMBER_ID?: string | undefined;
}): boolean {
  return Boolean(env.WHATSAPP_ACCESS_TOKEN?.trim() && env.WHATSAPP_PHONE_NUMBER_ID?.trim());
}

export interface WhatsAppTemplateSendOptions {
  /** Server env WHATSAPP_ACCESS_TOKEN — never hardcoded, never logged. */
  accessToken: string;
  /** Server env WHATSAPP_PHONE_NUMBER_ID (Meta's numeric id, not the number). */
  phoneNumberId: string;
  /** Server env WHATSAPP_GRAPH_API_VERSION (default v24.0, as the webhook). */
  graphApiVersion?: string | undefined;
  /** Injectable for tests; defaults to the global fetch. */
  fetchFn?: typeof fetch | undefined;
}

export interface WhatsAppTemplateSendResult {
  ok: boolean;
  /** Meta message id (wamid...) when accepted — stored as external_id. */
  externalId?: string | undefined;
  error?: string | undefined;
  /** True only for explicit transient HTTP failures (429/5xx). Ambiguous
   *  network failures are never retryable (duplicate-send risk). */
  retryable: boolean;
  /** True when Meta rate-limited us — the worker waits for the next day
   *  (the account's business-initiated limit resets over 24h). */
  limitHit?: boolean | undefined;
}

/** Exact Graph API payload for one approved template. */
export function whatsAppTemplatePayload(
  to: string,
  kind: WhatsAppTemplateKind,
  parameters: string[],
) {
  const spec = WHATSAPP_TEMPLATES[kind];
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: to.replace(/\D/g, ""),
    type: "template",
    template: {
      name: spec.name,
      language: { code: WHATSAPP_TEMPLATE_LANGUAGE },
      components: [
        {
          type: "body",
          parameters: spec.fallbacks.map((fallback, i) => ({
            type: "text",
            text: sanitizeTemplateParameter(parameters[i] ?? "", fallback),
          })),
        },
      ],
    },
  };
}

/** Exact Graph API payload for the approved absence template. */
export function absenceTemplatePayload(to: string, parent: string, student: string) {
  return whatsAppTemplatePayload(to, "absence", [parent, student]);
}

/**
 * Send one approved template message through the WhatsApp Cloud API.
 * Plain fetch, no SDK. The token travels only in the Authorization
 * header and is never included in the returned error.
 */
export async function sendWhatsAppTemplate(
  to: string,
  kind: WhatsAppTemplateKind,
  parameters: string[],
  opts: WhatsAppTemplateSendOptions,
): Promise<WhatsAppTemplateSendResult> {
  const version = opts.graphApiVersion?.trim() || "v24.0";
  const doFetch = opts.fetchFn ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`https://graph.facebook.com/${version}/${opts.phoneNumberId}/messages`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${opts.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(whatsAppTemplatePayload(to, kind, parameters)),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    // Timeout / connection drop: Meta may already have accepted (and
    // billed) the message. Retrying could send a duplicate, so fail
    // the row and let a human decide.
    const detail = error instanceof Error ? error.message : "Network error";
    return {
      ok: false,
      error: `WhatsApp send outcome unknown (${detail}); not retried to avoid a duplicate message.`,
      retryable: false,
    };
  }
  let data: {
    messages?: { id?: string }[];
    error?: { message?: string; code?: number };
  } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    /* a non-JSON body carries no extra detail */
  }
  if (res.ok) {
    const externalId = data.messages?.[0]?.id;
    if (externalId) return { ok: true, externalId, retryable: false };
    // 2xx without a message id: treat as unknown, do not retry.
    return {
      ok: false,
      error:
        "WhatsApp API accepted the request without a message id; not retried to avoid a duplicate message.",
      retryable: false,
    };
  }
  const detail = data.error?.message || res.statusText || `HTTP ${res.status}`;
  const code = data.error?.code;
  // 130429 = rate limit hit, 131056 = pair rate limit, 80007 = account
  // rate limit — all mean "wait", not "this message is wrong".
  if (res.status === 429 || code === 130429 || code === 131056 || code === 80007) {
    return {
      ok: false,
      error: `WhatsApp rate limit reached (${res.status}): ${detail}`,
      retryable: true,
      limitHit: true,
    };
  }
  if (res.status === 401 || res.status === 403) {
    return {
      ok: false,
      error: `WhatsApp access token rejected (${res.status}): ${detail}`,
      retryable: false,
    };
  }
  return {
    ok: false,
    error: `WhatsApp send failed (${res.status}): ${detail}`,
    retryable: res.status >= 500,
  };
}

/** Send the approved absence template (existing callers/tests). */
export async function sendAbsenceWhatsAppTemplate(
  to: string,
  parent: string,
  student: string,
  opts: WhatsAppTemplateSendOptions,
): Promise<WhatsAppTemplateSendResult> {
  return sendWhatsAppTemplate(to, "absence", [parent, student], opts);
}
