/**
 * WhatsApp Cloud API — approved absence template (business-initiated).
 *
 * This is deliberately narrow: only the approved Utility template
 * `maqnaansho_arday` (English) is wired, and only for the absence flow.
 * Body: "Assalamu alaikum {{1}}. Ardayga {{2}} maanta dugsiga waa ka
 * maqan yahay. Fadlan xafiiska dugsiga la soo xiriir."
 *   {{1}} = parent/guardian name, {{2}} = student name.
 *
 * Safety model (same as Phase 13 SMS):
 * - Nothing queues unless a school admin explicitly selects the
 *   "whatsapp" provider in Settings AND the absence trigger is on.
 *   The default provider stays "manual".
 * - Queue rows reuse message_queue with provider "whatsapp_template"
 *   and the SAME dedupe key as SMS absence rows
 *   (absence:<studentId>:<date>), so re-saving attendance — or switching
 *   channel the same day — can never double-notify a parent.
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
import { absentStudents } from "./bulk-messages";
import { smsDedupeKey, toE164, withSmsDefaults, type SmsCandidate } from "./sms";
import type { AppState } from "./types";

export const WHATSAPP_ABSENCE_TEMPLATE = "maqnaansho_arday";
/** Meta language code for the approved template (created as English). */
export const WHATSAPP_ABSENCE_TEMPLATE_LANGUAGE = "en";
/** Queue provider value for template rows in message_queue. */
export const WHATSAPP_TEMPLATE_PROVIDER = "whatsapp_template";

/** Rendered absence text, exactly as the approved template reads. */
export function renderAbsenceTemplate(parent: string, student: string): string {
  return (
    `Assalamu alaikum ${parent}. Ardayga ${student} maanta dugsiga waa ka ` +
    `maqan yahay. Fadlan xafiiska dugsiga la soo xiriir.`
  );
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

export interface WhatsAppTemplateEnvelope {
  v: 1;
  template: string;
  language: string;
  parameters: [string, string];
  body: string;
}

export function encodeAbsenceTemplateMessage(parent: string, student: string): string {
  const parameters: [string, string] = [
    sanitizeTemplateParameter(parent, "Waalid"),
    sanitizeTemplateParameter(student, "Arday"),
  ];
  const envelope: WhatsAppTemplateEnvelope = {
    v: 1,
    template: WHATSAPP_ABSENCE_TEMPLATE,
    language: WHATSAPP_ABSENCE_TEMPLATE_LANGUAGE,
    parameters,
    body: renderAbsenceTemplate(parameters[0], parameters[1]),
  };
  return JSON.stringify(envelope);
}

/**
 * Parse a queued whatsapp_template row's message column. Strict on
 * purpose: only the one approved template/language with exactly two
 * non-empty parameters may ever be sent — anything else fails the row
 * instead of sending something unapproved.
 */
export function decodeAbsenceTemplateMessage(message: string): WhatsAppTemplateEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const e = parsed as Partial<WhatsAppTemplateEnvelope>;
  if (e.v !== 1) return null;
  if (e.template !== WHATSAPP_ABSENCE_TEMPLATE) return null;
  if (e.language !== WHATSAPP_ABSENCE_TEMPLATE_LANGUAGE) return null;
  if (!Array.isArray(e.parameters) || e.parameters.length !== 2) return null;
  const [parent, student] = e.parameters;
  if (typeof parent !== "string" || typeof student !== "string") return null;
  const parameters: [string, string] = [
    sanitizeTemplateParameter(parent, ""),
    sanitizeTemplateParameter(student, ""),
  ];
  if (!parameters[0] || !parameters[1]) return null;
  return {
    v: 1,
    template: WHATSAPP_ABSENCE_TEMPLATE,
    language: WHATSAPP_ABSENCE_TEMPLATE_LANGUAGE,
    parameters,
    body: renderAbsenceTemplate(parameters[0], parameters[1]),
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

/** Exact Graph API payload for the approved absence template. */
export function absenceTemplatePayload(to: string, parent: string, student: string) {
  return {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: to.replace(/\D/g, ""),
    type: "template",
    template: {
      name: WHATSAPP_ABSENCE_TEMPLATE,
      language: { code: WHATSAPP_ABSENCE_TEMPLATE_LANGUAGE },
      components: [
        {
          type: "body",
          parameters: [
            { type: "text", text: sanitizeTemplateParameter(parent, "Waalid") },
            { type: "text", text: sanitizeTemplateParameter(student, "Arday") },
          ],
        },
      ],
    },
  };
}

/**
 * Send one absence template message through the WhatsApp Cloud API.
 * Plain fetch, no SDK. The token travels only in the Authorization
 * header and is never included in the returned error.
 */
export async function sendAbsenceWhatsAppTemplate(
  to: string,
  parent: string,
  student: string,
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
      body: JSON.stringify(absenceTemplatePayload(to, parent, student)),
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
