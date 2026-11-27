// @vitest-environment node
/**
 * Phase 15 — Meta WhatsApp webhook tests.
 *
 * Pure tests (HMAC, phone normalisation, reply text, webhook routing) run
 * everywhere. The database tests (1,000/month cap, dedupe, full inbound
 * flow) run only when TEST_DATABASE_URL is set, like the other
 * server-integration tests — the VM has no PostgreSQL.
 */
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyState } from "@/lib/seed";
import type { AppState, Student } from "@/lib/types";
import {
  closeWhatsAppPool,
  FREE_SERVICE_MESSAGES_PER_MONTH,
  guardianReply,
  handleWhatsAppWebhook,
  mogadishuMonthStart,
  mogadishuToday,
  normalizeSomaliPhone,
  processInboundMessage,
  releaseFreeMessage,
  reserveFreeMessage,
  validSignature,
} from "@/lib/whatsapp-webhook.server";

const url = process.env["TEST_DATABASE_URL"];

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    const builder = {
      inputValidator: () => builder,
      handler: (fn: (ctx: { data: unknown }) => unknown) => (opts?: { data?: unknown }) =>
        fn({ data: opts?.data }),
    };
    return builder;
  },
}));
vi.mock("@tanstack/react-start/server", () => {
  const jar = new Map<string, string>();
  return {
    getCookie: (name: string) => jar.get(name),
    setCookie: (name: string, value: string) => void jar.set(name, value),
    deleteCookie: (name: string) => void jar.delete(name),
    getRequestIP: () => "10.0.0.1",
  };
});

const WHATSAPP_KEYS = [
  "WHATSAPP_ACCESS_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_VERIFY_TOKEN",
  "WHATSAPP_APP_SECRET",
  "WHATSAPP_GRAPH_API_VERSION",
] as const;

function snapshotEnv(): Record<string, string | undefined> {
  const snap: Record<string, string | undefined> = {};
  for (const key of WHATSAPP_KEYS) snap[key] = process.env[key];
  return snap;
}

function restoreEnv(snap: Record<string, string | undefined>): void {
  for (const key of WHATSAPP_KEYS) {
    if (snap[key] === undefined) delete process.env[key];
    else process.env[key] = snap[key];
  }
}

const testStudent = (overrides: Partial<Student> = {}): Student => ({
  id: "s1",
  admissionNo: "S-001",
  fullName: "Ahmed Hassan Ali",
  gender: "Male",
  classId: "c1",
  scholarship: "None",
  sponsorId: null,
  guardianName: "Hassan Ali",
  phone: "0612345678",
  address: "Hodan",
  createdAt: "2026-11-23T00:00:00.000Z",
  ...overrides,
});

function stateWithStudent(student: Student, extra: Partial<AppState> = {}): AppState {
  return {
    ...createEmptyState(),
    school: { name: "Test School", address: "", phone: "", email: "" },
    classes: [{ id: "c1", name: "Class 1" }],
    students: [student],
    ...extra,
  };
}

describe("FREE_SERVICE_MESSAGES_PER_MONTH", () => {
  it("is 1,000 per phone-number ID per Mogadishu month", () => {
    expect(FREE_SERVICE_MESSAGES_PER_MONTH).toBe(1_000);
  });
});

describe("normalizeSomaliPhone", () => {
  it("normalises the ways Somali numbers are typed", () => {
    expect(normalizeSomaliPhone("+252 61 234 5678")).toBe("252612345678");
    expect(normalizeSomaliPhone("0612345678")).toBe("252612345678");
    expect(normalizeSomaliPhone("612345678")).toBe("252612345678");
    expect(normalizeSomaliPhone("252612345678")).toBe("252612345678");
    expect(normalizeSomaliPhone("+252612345678")).toBe("252612345678");
  });
});

describe("validSignature — Meta X-Hub-Signature-256", () => {
  let snap: Record<string, string | undefined>;
  beforeEach(() => {
    snap = snapshotEnv();
    process.env["WHATSAPP_APP_SECRET"] = "test-app-secret";
  });
  afterEach(() => restoreEnv(snap));

  const raw = Buffer.from('{"hello":"world"}', "utf8");
  const good = `sha256=${createHmac("sha256", "test-app-secret").update(raw).digest("hex")}`;

  it("accepts a correct HMAC", () => {
    expect(validSignature(raw, good)).toBe(true);
  });
  it("rejects a wrong secret", () => {
    const wrong = `sha256=${createHmac("sha256", "another-secret").update(raw).digest("hex")}`;
    expect(validSignature(raw, wrong)).toBe(false);
  });
  it("rejects a missing secret, missing signature, bad prefix and bad hex", () => {
    expect(validSignature(raw, null)).toBe(false);
    expect(validSignature(raw, "not-a-signature")).toBe(false);
    expect(validSignature(raw, "sha256=zzzz")).toBe(false);
    expect(validSignature(raw, "sha256=abcd")).toBe(false);
    delete process.env["WHATSAPP_APP_SECRET"];
    expect(validSignature(raw, good)).toBe(false);
  });
});

describe("guardianReply — XAADIRIS / LACAG", () => {
  const student = testStudent();
  const today = mogadishuToday();

  function withAttendance(status: string): AppState {
    return stateWithStudent(student, {
      attendance: [
        {
          id: "att1",
          classId: "c1",
          date: today,
          entries: { s1: status as never },
          savedAt: new Date().toISOString(),
        },
      ],
    });
  }

  it("answers XAADIRIS with today's status", () => {
    expect(guardianReply(withAttendance("Present"), [student], "XAADIRIS")).toContain("Wuu joogaa");
    expect(guardianReply(withAttendance("Absent"), [student], "xaadiris")).toContain("Wuu maqan yahay");
    expect(guardianReply(withAttendance("Late"), [student], "XAADIRIS")).toContain("Wuu soo daahay");
    expect(guardianReply(withAttendance("Excused"), [student], "XAADIRIS")).toContain("Maqnaansho fasax leh");
  });
  it("says attendance is not recorded yet when there is no record today", () => {
    expect(guardianReply(stateWithStudent(student), [student], "XAADIRIS")).toContain(
      "weli lama diiwaangelin",
    );
  });
  it("answers LACAG with the outstanding balance after payments", () => {
    const state = stateWithStudent(student, {
      invoices: [
        {
          id: "inv1",
          number: "INV-1",
          studentId: "s1",
          address: "",
          reference: "",
          location: "",
          date: today,
          requiredDate: today,
          lines: [
            {
              id: "l1",
              serviceId: null,
              description: "Lacag Bille",
              unit: "month",
              quantity: 1,
              unitPrice: 15,
              taxPct: 0,
            },
          ],
          discount: 0,
          batchId: null,
          createdAt: today,
        },
      ],
      payments: [
        {
          id: "p1",
          number: "PAY-1",
          invoiceId: "inv1",
          amount: 5,
          method: "Cash",
          date: today,
          reference: "",
          note: "",
          createdAt: today,
        },
      ],
    });
    expect(guardianReply(state, [student], "LACAG")).toContain("$10.00");
    expect(guardianReply({ ...state, payments: [] }, [student], "lacag")).toContain("$15.00");
  });
  it("explains the two commands for anything else", () => {
    const reply = guardianReply(stateWithStudent(student), [student], "salaam");
    expect(reply).toContain("XAADIRIS");
    expect(reply).toContain("LACAG");
  });
  it("asks for the child's name when several children share the number", () => {
    const reply = guardianReply(stateWithStudent(student), [student, testStudent({ id: "s2", fullName: "Fadumo Abdi", admissionNo: "S-002" })], "XAADIRIS");
    expect(reply).toContain("arday badan");
    expect(reply).toContain("Fadumo Abdi");
  });
  it("says no student is linked when the list is empty", () => {
    expect(guardianReply(stateWithStudent(student), [], "XAADIRIS")).toContain("Ma helin arday");
  });
});

describe("mogadishu date helpers", () => {
  it("return YYYY-MM-DD dates", () => {
    expect(mogadishuToday()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(mogadishuMonthStart()).toMatch(/^\d{4}-\d{2}-01$/);
  });
});

describe("handleWhatsAppWebhook routing (no database)", () => {
  let snap: Record<string, string | undefined>;
  beforeEach(() => {
    snap = snapshotEnv();
    process.env["WHATSAPP_VERIFY_TOKEN"] = "verify-me";
    process.env["WHATSAPP_APP_SECRET"] = "test-app-secret";
    process.env["WHATSAPP_PHONE_NUMBER_ID"] = "pnid-123";
  });
  afterEach(() => restoreEnv(snap));

  it("returns null for non-webhook paths", async () => {
    expect(await handleWhatsAppWebhook(new Request("http://localhost/api/other"))).toBeNull();
  });
  it("verifies the GET challenge with the right token and rejects a wrong one", async () => {
    const ok = await handleWhatsAppWebhook(
      new Request(
        "http://localhost/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=CHAL123",
      ),
    );
    expect(ok?.status).toBe(200);
    expect(await ok?.text()).toBe("CHAL123");
    const bad = await handleWhatsAppWebhook(
      new Request(
        "http://localhost/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=CHAL123",
      ),
    );
    expect(bad?.status).toBe(403);
  });
  it("rejects POST without a valid signature", async () => {
    const res = await handleWhatsAppWebhook(
      new Request("http://localhost/api/whatsapp/webhook", { method: "POST", body: "{}" }),
    );
    expect(res?.status).toBe(401);
  });
  it("ignores events for other phone-number IDs without touching the database", async () => {
    const body = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "someone-elses-number" },
                messages: [{ id: "wamid-x", from: "252612345678", type: "text", text: { body: "XAADIRIS" } }],
              },
            },
          ],
        },
      ],
    });
    const sig = `sha256=${createHmac("sha256", "test-app-secret").update(body).digest("hex")}`;
    const res = await handleWhatsAppWebhook(
      new Request("http://localhost/api/whatsapp/webhook", {
        method: "POST",
        headers: { "x-hub-signature-256": sig, "content-type": "application/json" },
        body,
      }),
    );
    expect(res?.status).toBe(200);
    expect(await res?.text()).toBe("EVENT_RECEIVED");
  });
});

describe.skipIf(!url)("whatsapp webhook against PostgreSQL", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let api: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pg: any;
  const capPhoneId = `test-cap-${Date.now()}`;
  const inboundPhoneId = "test-pnid-wa";
  const fetchCalls: Array<{ url: string; body: string }> = [];
  let snap: Record<string, string | undefined>;

  beforeAll(async () => {
    process.env["DATABASE_URL"] = url as string;
    process.env["DATABASE_SSL"] = "false";
    snap = snapshotEnv();
    process.env["WHATSAPP_ACCESS_TOKEN"] = "test-access-token";
    process.env["WHATSAPP_PHONE_NUMBER_ID"] = inboundPhoneId;
    process.env["WHATSAPP_VERIFY_TOKEN"] = "verify-me";
    process.env["WHATSAPP_APP_SECRET"] = "test-app-secret";
    api = await import("@/lib/backend.server");
    // Phase 18.3: the pool is created at server boot in production; in tests
    // it is created here, after DATABASE_URL is set and the module imported.
    await api.initDbPool();
    pg = new (await import("pg")).Pool({ connectionString: url });
    // Run the Phase 15 migration itself, so the test also proves the
    // migration file creates the tables the webhook code expects.
    const migrationPath = path.join(
      path.dirname(fileURLToPath(import.meta.url)),
      "..", "..", "database", "phase15_whatsapp.sql",
    );
    await pg.query(readFileSync(migrationPath, "utf8"));
    await pg.query("delete from school_applications where school_id in (select id from schools where email = 'wa-merge@test.com')");
    await pg.query("delete from schools where email = 'wa-merge@test.com'");
    await pg.query("delete from app_users where email = 'wa-merge@test.com'");
    await pg.query("delete from whatsapp_service_usage where phone_number_id in ($1, $2)", [capPhoneId, inboundPhoneId]);
    await pg.query("delete from whatsapp_inbound_messages where provider_message_id like 'wamid-test-%'");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string, init?: { body?: string }) => {
        fetchCalls.push({ url: String(input), body: String(init?.body ?? "") });
        return new Response("{}", { status: 200 });
      }),
    );

    // Phase 18: public signup is closed by default — this suite creates
    // its school through signup, so open it explicitly for this suite.
    process.env["SIGNUP_ENABLED"] = "true";
    const created = await api.postgresSignUp({
      data: {
        email: "wa-merge@test.com",
        password: "password1",
        fullName: "WA Tester",
        schoolName: "WA Test School",
      },
    });
    const login = await api.postgresSignIn({
      data: { username: created.username, password: "password1" },
    });
    const schoolId = login.user.user_metadata.school_id as string;
    const student = testStudent();
    const today = mogadishuToday();
    const state: AppState = {
      ...createEmptyState(),
      school: { name: "WA Test School", address: "", phone: "", email: "" },
      classes: [{ id: "c1", name: "Class 1" }],
      students: [student],
      attendance: [
        {
          id: "att-wa",
          classId: "c1",
          date: today,
          entries: { s1: "Present" },
          savedAt: new Date().toISOString(),
        },
      ],
      invoices: [
        {
          id: "inv-wa",
          number: "INV-WA-1",
          studentId: "s1",
          address: "",
          reference: "",
          location: "",
          date: today,
          requiredDate: today,
          lines: [
            {
              id: "l1",
              serviceId: null,
              description: "Lacag Bille",
              unit: "month",
              quantity: 1,
              unitPrice: 15,
              taxPct: 0,
            },
          ],
          discount: 0,
          batchId: null,
          createdAt: today,
        },
      ],
      payments: [],
    };
    await api.postgresSaveSchoolData({ data: { state, baseVersion: 0 } });
    void schoolId;
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    restoreEnv(snap);
    await pg?.query("delete from whatsapp_service_usage where phone_number_id in ($1, $2)", [capPhoneId, inboundPhoneId]);
    await pg?.query("delete from whatsapp_inbound_messages where provider_message_id like 'wamid-test-%'");
    await pg?.query("delete from school_applications where school_id in (select id from schools where email = 'wa-merge@test.com')");
    await pg?.query("delete from schools where email = 'wa-merge@test.com'");
    await pg?.query("delete from app_users where email = 'wa-merge@test.com'");
    await closeWhatsAppPool();
    await pg?.end();
  });

  it("enforces the 1,000/month cap: 999 -> one slot left, then none, release frees one", async () => {
    const month = mogadishuMonthStart();
    await pg.query(
      `insert into whatsapp_service_usage (phone_number_id, month_start, sent_count)
       values ($1, $2::date, 999)
       on conflict (phone_number_id, month_start) do update set sent_count = 999`,
      [capPhoneId, month],
    );
    expect(await reserveFreeMessage(capPhoneId)).toBe(true);
    expect(await reserveFreeMessage(capPhoneId)).toBe(false);
    await releaseFreeMessage(capPhoneId);
    expect(await reserveFreeMessage(capPhoneId)).toBe(true);
  });

  it("replies XAADIRIS/LACAG, dedupes by message id, and answers unknown senders generically", async () => {
    const before = fetchCalls.length;
    await processInboundMessage(
      { id: "wamid-test-1", from: "252612345678", type: "text", text: { body: "XAADIRIS" } },
      inboundPhoneId,
    );
    expect(fetchCalls.length).toBe(before + 1);
    expect(fetchCalls[fetchCalls.length - 1]!.body).toContain("Wuu joogaa");
    // Same provider message id again: deduped, no second send.
    await processInboundMessage(
      { id: "wamid-test-1", from: "252612345678", type: "text", text: { body: "XAADIRIS" } },
      inboundPhoneId,
    );
    expect(fetchCalls.length).toBe(before + 1);

    await processInboundMessage(
      { id: "wamid-test-2", from: "252612345678", type: "text", text: { body: "LACAG" } },
      inboundPhoneId,
    );
    expect(fetchCalls[fetchCalls.length - 1]!.body).toContain("$15.00");

    await processInboundMessage(
      { id: "wamid-test-3", from: "252619999999", type: "text", text: { body: "XAADIRIS" } },
      inboundPhoneId,
    );
    expect(fetchCalls[fetchCalls.length - 1]!.body).toContain("Ma helin lambarkan");

    const usage = await pg.query(
      "select sent_count from whatsapp_service_usage where phone_number_id = $1",
      [inboundPhoneId],
    );
    expect(usage.rows[0].sent_count).toBe(3);
  });
});
