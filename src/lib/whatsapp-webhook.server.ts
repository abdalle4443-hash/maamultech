// Phase 15 merge — Meta WhatsApp Cloud API, inbound parent replies only.
// Adapted from the ChatGPT "phase14-whatsapp-free" ZIP (2026-11-23). The
// merge KEEPS Phase 13 textbee SMS (outbound alerts, wa.me queue) intact;
// this file adds WhatsApp as a SECOND channel: a parent messages the
// school's WhatsApp Business number first, and the server replies inside
// the customer-service window (XAADIRIS = today's attendance, LACAG =
// outstanding balance). The school never initiates a WhatsApp message.
//
// DORMANT BY DEFAULT: without WHATSAPP_ACCESS_TOKEN, WHATSAPP_PHONE_NUMBER_ID,
// WHATSAPP_VERIFY_TOKEN and WHATSAPP_APP_SECRET in the server .env, the
// webhook answers 403 (GET verification) / 401 (POST) and sends nothing.
// No crash, no sends, no log spam. See WHATSAPP_SETUP.md.
//
// NOTE on the cross-school lookup in processInboundMessage: the merge
// FIXED a bug in ChatGPT's version, which read school_workspace_data
// without a school context — forced row-level security silently returns
// nothing for such a read (and the lookup would have answered every
// parent with "not linked"). The merge lists the schools first (the
// schools table has no RLS) and reads each school's state inside a
// transaction with set_config('app.school_id', ...), the same withSchool
// pattern backend.server.ts uses everywhere else. (The Phase 13 SMS
// worker's monthly check still uses the old bare read — a separate
// follow-up, not changed in this merge.)
import { createHmac, timingSafeEqual } from "node:crypto";
import { Pool } from "pg";

import { invoiceTotals, paidForInvoice } from "./school";
import type { AppState, Student } from "./types";

export const FREE_SERVICE_MESSAGES_PER_MONTH = 1_000;
let pool: Pool | undefined;

function database(): Pool {
  const connectionString = process.env["DATABASE_URL"];
  if (!connectionString) throw new Error("DATABASE_URL is not configured.");
  if (!pool) {
    const mode = (process.env["DATABASE_SSL"] ?? "true").trim().toLowerCase();
    const ca = process.env["DATABASE_CA"]?.replace(/\\n/g, "\n");
    const ssl = mode === "false" || mode === "disable" || mode === "off"
      ? false
      : mode === "no-verify"
        ? { rejectUnauthorized: false }
        : ca
          ? { rejectUnauthorized: true, ca }
          : { rejectUnauthorized: true };
    pool = new Pool({ connectionString, ssl, max: 4, idleTimeoutMillis: 30_000 });
  }
  return pool;
}

/** Test-only: close the module's pool so vitest can exit after DB tests. */
export async function closeWhatsAppPool(): Promise<void> {
  const p = pool;
  pool = undefined;
  await p?.end();
}

export function normalizeSomaliPhone(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("252")) return digits;
  if (digits.startsWith("0") && digits.length === 10) return `252${digits.slice(1)}`;
  if (digits.length === 9) return `252${digits}`;
  return digits;
}

export function mogadishuToday(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Mogadishu",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function guardianReply(state: AppState, students: Student[], question: string): string {
  const lower = question.toLowerCase();
  const asksAttendance = /xaadir|maqan|attendance|joog|absent|late|soo daah/.test(lower);
  const asksFees = /lacag|qaansheeg|invoice|fee|bixin|balance|deyn/.test(lower);
  const today = mogadishuToday();
  const school = state.school?.name || "Dugsiga";
  const greeting = `Asc. ${school} ayaa halkan kuugu jawaabaya.`;

  if (students.length > 1) {
    const names = students.slice(0, 5).map((student) => student.fullName).join(", ");
    return `${greeting}\nLambarkan waxaa ku xiran arday badan: ${names}. Fadlan fariinta ku dar magaca ama admission number-ka ardayga si aan xogta saxda ah kuu siino.`;
  }
  const student = students[0];
  if (!student) {
    return `${greeting}\nMa helin arday ku xiran lambarkan WhatsApp. Fadlan la xiriir maamulka dugsiga si lambarka waalidka loo hubiyo.`;
  }

  if (asksAttendance) {
    const record = [...(state.attendance ?? [])]
      .filter((item) => item.date === today && item.classId === student.classId)
      .sort((a, b) => (b.savedAt ?? "").localeCompare(a.savedAt ?? ""))[0];
    const status = record?.entries?.[student.id];
    const statusText = status === "Present" ? "Wuu joogaa (Present)"
      : status === "Absent" ? "Wuu maqan yahay (Absent)"
        : status === "Late" ? "Wuu soo daahay (Late)"
          : status === "Excused" ? "Maqnaansho fasax leh (Excused)"
            : "Xaadiriska maanta weli lama diiwaangelin";
    return `${greeting}\nArday: ${student.fullName}\nTaariikh: ${today}\nXaadiris: ${statusText}.`;
  }

  if (asksFees) {
    const invoices = (state.invoices ?? []).filter((invoice) => invoice.studentId === student.id);
    const balance = invoices.reduce((sum, invoice) => {
      const total = invoiceTotals(invoice).total;
      return sum + Math.max(0, total - paidForInvoice(invoice.id, state.payments ?? []));
    }, 0);
    return `${greeting}\nArday: ${student.fullName}\nWadarta lacagta weli lagu leeyahay: $${balance.toFixed(2)}.`;
  }

  return `${greeting}\nWaxaan helnay fariintaada ee ${student.fullName}. Ku jawaab XAADIRIS si aad u ogaato xaadiriska maanta, ama LACAG si aad u ogaato lacagta weli lagu leeyahay.`;
}

export function mogadishuMonthStart(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Mogadishu", year: "numeric", month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${year}-${month}-01`;
}

export async function reserveFreeMessage(phoneNumberId: string): Promise<boolean> {
  const client = await database().connect();
  try {
    await client.query("begin");
    const month = mogadishuMonthStart();
    await client.query(
      `insert into whatsapp_service_usage (phone_number_id, month_start, sent_count)
       values ($1, $2::date, 0) on conflict (phone_number_id, month_start) do nothing`,
      [phoneNumberId, month],
    );
    const updated = await client.query(
      `update whatsapp_service_usage set sent_count = sent_count + 1, updated_at = now()
       where phone_number_id = $1 and month_start = $2::date and sent_count < $3
       returning sent_count`,
      [phoneNumberId, month, FREE_SERVICE_MESSAGES_PER_MONTH],
    );
    await client.query(updated.rowCount ? "commit" : "rollback");
    return (updated.rowCount ?? 0) > 0;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function releaseFreeMessage(phoneNumberId: string): Promise<void> {
  const month = mogadishuMonthStart();
  await database().query(
    `update whatsapp_service_usage set sent_count = greatest(0, sent_count - 1), updated_at = now()
     where phone_number_id = $1 and month_start = $2::date`,
    [phoneNumberId, month],
  );
}

async function sendFreeServiceReply(to: string, phoneNumberId: string, body: string): Promise<void> {
  const accessToken = process.env["WHATSAPP_ACCESS_TOKEN"]?.trim();
  const version = process.env["WHATSAPP_GRAPH_API_VERSION"]?.trim() || "v24.0";
  if (!accessToken) throw new Error("WHATSAPP_ACCESS_TOKEN is not configured.");
  const allowed = await reserveFreeMessage(phoneNumberId);
  if (!allowed) {
    console.warn("[whatsapp] free monthly service-message allowance exhausted; reply skipped");
    return;
  }
  const response = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body: body.slice(0, 4000) },
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    await releaseFreeMessage(phoneNumberId);
    throw new Error(`Meta WhatsApp API returned ${response.status}: ${detail.slice(0, 500)}`);
  }
}

export function validSignature(raw: Buffer, signature: string | null): boolean {
  const secret = process.env["WHATSAPP_APP_SECRET"]?.trim();
  if (!secret || !signature?.startsWith("sha256=")) return false;
  const expected = createHmac("sha256", secret).update(raw).digest();
  let supplied: Buffer;
  try {
    supplied = Buffer.from(signature.slice(7), "hex");
  } catch {
    return false;
  }
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function processInboundMessage(message: {
  id?: string;
  from?: string;
  type?: string;
  text?: { body?: string };
}, phoneNumberId: string): Promise<void> {
  if (!message.id || !message.from || message.type !== "text" || !message.text?.body) return;
  const inserted = await database().query(
    `insert into whatsapp_inbound_messages (provider_message_id) values ($1)
     on conflict (provider_message_id) do nothing returning provider_message_id`,
    [message.id],
  );
  if (!inserted.rowCount) return;

  const senderDigits = normalizeSomaliPhone(message.from);
  const phoneVariants = [
    senderDigits,
    senderDigits.startsWith("252") ? `0${senderDigits.slice(3)}` : senderDigits,
    senderDigits.startsWith("252") ? senderDigits.slice(3) : senderDigits,
  ];
  // RLS-SAFE lookup (fixed in the merge — ChatGPT's version read
  // school_workspace_data without a school context, which forced RLS
  // silently returns nothing for). The schools table has no RLS, so list
  // the schools first, then read each school's state inside a transaction
  // with set_config('app.school_id', ...), the same withSchool pattern
  // backend.server.ts uses everywhere else.
  const schoolIds = await database().query("select id from schools");
  const matches: { school_id: string; app_state: AppState }[] = [];
  for (const { id: schoolId } of schoolIds.rows as { id: string }[]) {
    const client = await database().connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.school_id', $1, true)", [schoolId]);
      const found = await client.query(
        `select school_id, app_state from school_workspace_data
         where exists (
           select 1 from jsonb_array_elements(coalesce(app_state->'students', '[]'::jsonb)) as student
           where regexp_replace(coalesce(student->>'phone', ''), '[^0-9]', '', 'g') in ($1, $2, $3)
         )`,
        phoneVariants,
      );
      await client.query("commit");
      matches.push(...(found.rows as { school_id: string; app_state: AppState }[]));
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  if (!matches.length) {
    await sendFreeServiceReply(
      message.from,
      phoneNumberId,
      "Asc. Ma helin lambarkan waalid ahaan. Fadlan maamulka dugsiga kala xiriir si lambarkaaga loogu xiro ardayga.",
    );
    return;
  }
  const question = message.text.body;
  const lowerQuestion = question.toLowerCase();
  const schoolRows = matches;
  const selectedSchools = schoolRows.length === 1
    ? schoolRows
    : schoolRows.filter((row) => {
        const schoolName = row.app_state.school?.name?.toLowerCase() ?? "";
        return schoolName.length > 0 && lowerQuestion.includes(schoolName);
      });
  if (selectedSchools.length !== 1) {
    await sendFreeServiceReply(
      message.from,
      phoneNumberId,
      "Asc. Lambarkan wuxuu ka diiwaangashan yahay dugsiyo kala duwan. Fadlan fariinta ku dar magaca dugsiga aad rabto.",
    );
    return;
  }
  const state = selectedSchools[0]!.app_state;
  const phone = normalizeSomaliPhone(message.from);
  const linkedStudents = (state.students ?? []).filter((student) => normalizeSomaliPhone(student.phone) === phone);
  const namedStudents = linkedStudents.filter((student) =>
    (student.fullName && lowerQuestion.includes(student.fullName.toLowerCase())) ||
    (student.admissionNo && lowerQuestion.includes(student.admissionNo.toLowerCase())),
  );
  const students = namedStudents.length === 1 ? namedStudents : linkedStudents;
  const reply = guardianReply(state, students, question);
  await sendFreeServiceReply(message.from, phoneNumberId, reply);
}

export async function handleWhatsAppWebhook(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/api/whatsapp/webhook") return null;

  if (request.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    if (mode === "subscribe" && token && token === process.env["WHATSAPP_VERIFY_TOKEN"] && challenge) {
      return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } });
    }
    return new Response("Webhook verification failed", { status: 403 });
  }

  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const raw = Buffer.from(await request.arrayBuffer());
  if (!validSignature(raw, request.headers.get("x-hub-signature-256"))) {
    return new Response("Invalid webhook signature", { status: 401 });
  }
  let payload: {
    entry?: Array<{
      changes?: Array<{
        value?: {
          metadata?: { phone_number_id?: string };
          messages?: Array<{ id?: string; from?: string; type?: string; text?: { body?: string } }>;
        };
      }>;
    }>;
  };
  try {
    payload = JSON.parse(raw.toString("utf8")) as typeof payload;
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      const phoneNumberId = value?.metadata?.phone_number_id;
      const configuredPhoneNumberId = process.env["WHATSAPP_PHONE_NUMBER_ID"]?.trim();
      if (!phoneNumberId || !configuredPhoneNumberId || phoneNumberId !== configuredPhoneNumberId) continue;
      for (const message of value?.messages ?? []) {
        try {
          await processInboundMessage(message, phoneNumberId);
        } catch (error) {
          console.error("[whatsapp] inbound message processing failed", error);
        }
      }
    }
  }
  return new Response("EVENT_RECEIVED", { status: 200 });
}
