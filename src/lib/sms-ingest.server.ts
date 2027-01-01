// Phase 23: SMS ingest endpoint for the MaamulTech Android app.
// POST /api/sms-ingest
//   Authorization: Bearer mt_sms_…   (device token from Lacagta Moobilka)
//   { "messages": [{ "sender": "Zaad", "body": "…", "simSlot": 0,
//                    "simCarrier": "Telesom", "timestamp": 1735689600000 }] }
//   or { "text": "<one or many SMS pasted together>" }
// The token decides the school; ingest reuses the exact paste-import
// pipeline (parse → dedupe → match → auto-apply exact only).
import { ingestSmsWithDeviceToken } from "./backend.server";

export interface SmsIngestMessage {
  sender?: string;
  body?: string;
  simSlot?: number;
  simCarrier?: string;
  timestamp?: number;
}

export function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1] ? match[1].trim() : "";
}

/** Flatten the app payload into the text the import pipeline parses. */
export function smsIngestText(payload: unknown): { text: string; simLabel: string } {
  if (!payload || typeof payload !== "object") return { text: "", simLabel: "" };
  const body = payload as { text?: unknown; messages?: unknown };
  if (typeof body.text === "string") return { text: body.text.slice(0, 100_000), simLabel: "" };
  if (!Array.isArray(body.messages)) return { text: "", simLabel: "" };
  const parts: string[] = [];
  let simLabel = "";
  for (const item of body.messages.slice(0, 100) as SmsIngestMessage[]) {
    const text = typeof item?.body === "string" ? item.body.trim() : "";
    if (!text) continue;
    // Sender prefix helps the parser pick the provider when the body
    // itself does not name it (e.g. sender "EVCPlus").
    const sender = typeof item.sender === "string" ? item.sender.trim().slice(0, 40) : "";
    parts.push(sender && !text.toLowerCase().includes(sender.toLowerCase()) ? `[${sender}] ${text}` : text);
    if (!simLabel && (item.simCarrier || item.simSlot !== undefined)) {
      simLabel = [item.simCarrier ?? "", item.simSlot !== undefined ? `SIM ${item.simSlot + 1}` : ""]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 120);
    }
  }
  return { text: parts.join("\n\n").slice(0, 100_000), simLabel };
}

// Simple per-token rate limit: a phone forwarding real SMS never comes
// close; this only stops a leaked token being used to flood the school.
const hits = new Map<string, number[]>();
export function smsIngestRateLimited(key: string, now = Date.now()): boolean {
  const windowMs = 60_000;
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 1000) hits.clear();
  return recent.length > 120;
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

export async function handleSmsIngest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== "/api/sms-ingest") return null;
  if (request.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  const token = bearerToken(request);
  if (!token) return json({ ok: false, error: "Missing device token" }, 401);
  if (smsIngestRateLimited(token.slice(0, 24))) return json({ ok: false, error: "Too many requests" }, 429);

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid JSON" }, 400);
  }
  const { text, simLabel } = smsIngestText(payload);
  try {
    // Empty text = connection test from the app's settings screen.
    const ingested = await ingestSmsWithDeviceToken(token, text, simLabel);
    if (!ingested) return json({ ok: false, error: "Unknown or revoked device token" }, 401);
    return json({ ok: true, device: ingested.deviceName, ...ingested.result }, 200);
  } catch (error) {
    console.error("sms-ingest failed", error);
    return json({ ok: false, error: "Ingest failed, retry later" }, 500);
  }
}
