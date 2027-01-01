import { handleWhatsAppWebhook } from "./lib/whatsapp-webhook.server";
import { handleSmsIngest } from "./lib/sms-ingest.server";
import { ensureBackupWorkerStarted, initDbPool } from "./lib/backend.server";
import "./lib/error-capture";

// Phase 18.3: create the database pool once, at server boot, before anything
// can use the database. pg is loaded by initDbPool() via a dynamic import, so
// it never enters the Vite dev client graph (a static import — or the 18.2
// createRequire — crashed the browser; see backend.server.ts).
await initDbPool();

// Phase 18.1: automatic hourly backups run in this server process.
// Started here — at server start — not lazily on first database use, so
// an idle school still gets its hourly backup. (The lazy db() call is
// kept as well, for dev/HMR reloads; the globalThis flag prevents a
// second start.)
ensureBackupWorkerStarted();

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      // Phase 15: Meta WhatsApp webhook first — it returns null for every
      // non-webhook path, so no other route is affected. Dormant without
      // the WHATSAPP_* server env vars (403/401, no sends).
      const whatsappResponse = await handleWhatsAppWebhook(request);
      if (whatsappResponse) return whatsappResponse;
      // Phase 23: Android app SMS ingest (device-token auth, see
      // sms-ingest.server.ts). Returns null for every other path.
      const smsIngestResponse = await handleSmsIngest(request);
      if (smsIngestResponse) return smsIngestResponse;
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
