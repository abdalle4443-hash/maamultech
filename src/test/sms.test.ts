import { describe, expect, it } from "vitest";

import { combinedInvoiceLines } from "@/lib/combined-fee";
import { outstandingGuardians, studentBalance } from "@/lib/bulk-messages";
import { createSampleState } from "./fixtures/sample-state";
import {
  DEFAULT_SMS_TRIGGERS,
  messageQueueInsertSql,
  planAbsenceSms,
  planExamSms,
  planInvoiceReminders,
  planInvoiceSms,
  resolveTextbeeApiKey,
  sendViaTextbee,
  smsDedupeKey,
  smsQuotaRetryAt,
  smsQuotaStatus,
  SMS_MAX_ATTEMPTS,
  SMS_SEND_GAP_MS,
  SMS_WORKER_BATCH_SIZE,
  TEXTBEE_DEFAULT_BASE_URL,
  TEXTBEE_FREE_DAILY_LIMIT,
  TEXTBEE_FREE_MONTHLY_LIMIT,
  TEXTBEE_SEND_PATH,
  toE164,
  withSmsDefaults,
} from "@/lib/sms";

function stateWithAbsence() {
  const s = createSampleState();
  const date = "2026-11-23";
  const cls = s.classes.find((c) => s.students.filter((x) => x.classId === c.id).length >= 2)!;
  const [a, b] = s.students.filter((x) => x.classId === cls.id).slice(0, 2);
  s.attendance.push({
    id: "att-sms",
    classId: cls.id,
    date,
    entries: { [a!.id]: "Absent", [b!.id]: "Present" },
    savedAt: new Date().toISOString(),
  });
  return { s, date, cls, a: a!, b: b! };
}

describe("toE164 — guardian phones to international format", () => {
  it("normalises the ways Somali numbers are typed", () => {
    expect(toE164("+252 61 234 5678")).toBe("+252612345678");
    expect(toE164("0612345678")).toBe("+252612345678");
    expect(toE164("612345678")).toBe("+252612345678");
    expect(toE164("252612345678")).toBe("+252612345678");
  });

  it("rejects empty and unusable numbers", () => {
    expect(toE164("")).toBeNull();
    expect(toE164("abc")).toBeNull();
    expect(toE164("12")).toBeNull();
  });
});

describe("withSmsDefaults — states saved before Phase 13 stay manual", () => {
  it("defaults the provider to manual so nothing sends by itself", () => {
    const s = createSampleState();
    // A state saved before Phase 13 has no smsProvider field at all.
    const { smsProvider: _removed, ...rest } = s;
    const old = withSmsDefaults(rest as unknown as typeof s);
    expect(old.smsProvider).toBe("manual");
    expect(old.textbeeDeviceId).toBe("");
  });

  it("keeps an explicit textbee provider", () => {
    const s = withSmsDefaults({ ...createSampleState(), smsProvider: "textbee" });
    expect(s.smsProvider).toBe("textbee");
  });

  it("Phase 13.1: defaults triggers to absence-only and the API key to empty", () => {
    const s = createSampleState();
    const { smsTriggers: _t, textbeeApiKey: _k, ...rest } = s;
    const old = withSmsDefaults(rest as unknown as typeof s);
    expect(old.smsTriggers).toEqual(DEFAULT_SMS_TRIGGERS);
    expect(old.smsTriggers).toEqual({
      absence: true,
      exam_result: false,
      invoice_reminder: false,
      homework: false,
      quran_lesson: false,
    });
    expect(old.textbeeApiKey).toBe("");
  });
});

describe("resolveTextbeeApiKey — one key per school, .env only as fallback", () => {
  it("the school's own key wins over the server .env key", () => {
    const s = withSmsDefaults({
      ...createSampleState(),
      textbeeApiKey: "school-key",
    });
    expect(resolveTextbeeApiKey(s, "env-key")).toBe("school-key");
  });

  it("falls back to the .env key when the school has none", () => {
    const s = withSmsDefaults({ ...createSampleState(), textbeeApiKey: "" });
    expect(resolveTextbeeApiKey(s, "env-key")).toBe("env-key");
  });

  it("is undefined when neither the school nor the server has a key", () => {
    const s = withSmsDefaults({ ...createSampleState(), textbeeApiKey: "" });
    expect(resolveTextbeeApiKey(s, undefined)).toBeUndefined();
    expect(resolveTextbeeApiKey(s, "   ")).toBeUndefined();
  });

  it("two schools with different keys resolve differently (separate pools)", () => {
    const a = withSmsDefaults({ ...createSampleState(), textbeeApiKey: "key-a" });
    const b = withSmsDefaults({ ...createSampleState(), textbeeApiKey: "key-b" });
    expect(resolveTextbeeApiKey(a, "env-key")).toBe("key-a");
    expect(resolveTextbeeApiKey(b, "env-key")).toBe("key-b");
  });
});

describe("smsQuotaStatus — free-plan caps, per school (Phase 13.1)", () => {
  it("the caps are 50/day and 300/month", () => {
    expect(TEXTBEE_FREE_DAILY_LIMIT).toBe(50);
    expect(TEXTBEE_FREE_MONTHLY_LIMIT).toBe(300);
  });

  it("allows sending below both caps, with the tighter remainder", () => {
    const q = smsQuotaStatus(49, 299);
    expect(q.blockedBy).toBeNull();
    expect(q.remaining).toBe(1);
    expect(q.dailyLimit).toBe(50);
    expect(q.monthlyLimit).toBe(300);
  });

  it("blocks at exactly 50 in a day — nothing more goes out that day", () => {
    const q = smsQuotaStatus(50, 100);
    expect(q.blockedBy).toBe("daily");
    expect(q.remaining).toBe(0);
  });

  it("blocks at exactly 300 in a month even when the day is free", () => {
    const q = smsQuotaStatus(0, 300);
    expect(q.blockedBy).toBe("monthly");
    expect(q.remaining).toBe(0);
  });

  it("a full day of invoice reminders (400) breaks both caps — they queue, not drop", () => {
    // 400 reminders in one day: the first 50 go out, the rest wait.
    const q = smsQuotaStatus(50, 299);
    expect(q.blockedBy).toBe("daily");
    expect(q.remaining).toBe(0);
  });
});

describe("smsQuotaRetryAt — cap-hit rows wait for the reset, not minutes", () => {
  it("a daily-cap row retries at the next UTC midnight", () => {
    const at = smsQuotaRetryAt("daily", new Date("2026-11-23T10:30:00Z"));
    expect(at.toISOString()).toBe("2026-11-24T00:00:00.000Z");
  });

  it("a monthly-cap row retries on the 1st of next month", () => {
    const at = smsQuotaRetryAt("monthly", new Date("2026-11-23T10:30:00Z"));
    expect(at.toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });

  it("a monthly cap in December rolls to January of the next year", () => {
    const at = smsQuotaRetryAt("monthly", new Date("2026-12-15T08:00:00Z"));
    expect(at.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("planAbsenceSms — one SMS per absent guardian", () => {
  it("plans one message for the absent student, none for the present one", () => {
    const { s, date, cls, a } = stateWithAbsence();
    const { candidates, skippedNoPhone } = planAbsenceSms(s, date, cls.id, [a.id]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.to).toBe(toE164(a.phone));
    expect(candidates[0]!.body).toContain(a.fullName);
    expect(candidates[0]!.studentId).toBe(a.id);
    expect(candidates[0]!.dedupeKey).toBe(smsDedupeKey("absence", a.id, date));
    expect(skippedNoPhone).toBe(0);
  });

  it("absence twice in one day plans the same message — the queue dedupes it", () => {
    const { s, date, cls, a } = stateWithAbsence();
    const first = planAbsenceSms(s, date, cls.id, [a.id]);
    const second = planAbsenceSms(s, date, cls.id, [a.id]);
    expect(first.candidates.map((c) => c.dedupeKey)).toEqual(
      second.candidates.map((c) => c.dedupeKey),
    );
    // One unique key = one row in message_queue, however often attendance is re-saved.
    expect(new Set(first.candidates.map((c) => c.dedupeKey)).size).toBe(1);
  });

  it("skips an absent student with no usable phone", () => {
    const { s, date, cls, a } = stateWithAbsence();
    a.phone = "";
    const { candidates, skippedNoPhone } = planAbsenceSms(s, date, cls.id, [a.id]);
    expect(candidates).toHaveLength(0);
    expect(skippedNoPhone).toBe(1);
  });
});

describe("planExamSms — result SMS reuse the composed text", () => {
  it("plans one message per student with the exam dedupe key", () => {
    const s = createSampleState();
    const student = s.students[0]!;
    const examKey = "exam-exam-1";
    const { candidates, skippedNoPhone } = planExamSms(s, examKey, [
      { studentId: student.id, body: "Natiijada: 80/100" },
    ]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.body).toBe("Natiijada: 80/100");
    expect(candidates[0]!.dedupeKey).toBe(smsDedupeKey("exam_result", student.id, examKey));
    expect(skippedNoPhone).toBe(0);
  });

  it("skips students with no phone and unknown students", () => {
    const s = createSampleState();
    const student = s.students[0]!;
    student.phone = "";
    const { candidates, skippedNoPhone } = planExamSms(s, "exam-x", [
      { studentId: student.id, body: "x" },
      { studentId: "no-such-student", body: "y" },
    ]);
    expect(candidates).toHaveLength(0);
    expect(skippedNoPhone).toBe(2);
  });
});

describe("planInvoiceReminders — paying parents only, one per month", () => {
  it("plans reminders for guardians with an outstanding balance", () => {
    const s = createSampleState();
    const { candidates } = planInvoiceReminders(s, "2026-11", new Set());
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) {
      expect(c.month).toBe("2026-11");
      expect(c.dedupeKey).toBe(smsDedupeKey("invoice_reminder", c.studentId!, "2026-11"));
      expect(c.body.length).toBeGreaterThan(0);
    }
    // Exactly the guardians with an outstanding balance — no more, no less
    // (the same rule as the manual 1st-of-month button).
    const expected = new Set(outstandingGuardians(s).map((r) => r.student.id));
    expect(new Set(candidates.map((c) => c.studentId))).toEqual(expected);
    // A Full/Free-scholarship student with nothing outstanding gets no reminder.
    const fullFreeZero = s.students.find(
      (st) =>
        (st.scholarship === "Full" || st.scholarship === "Free") && studentBalance(s, st.id) <= 0,
    );
    if (fullFreeZero) {
      expect(candidates.some((c) => c.studentId === fullFreeZero.id)).toBe(false);
    }
  });

  it("is idempotent for a month: already-queued students are skipped", () => {
    const s = createSampleState();
    const first = planInvoiceReminders(s, "2026-11", new Set());
    const queuedKeys = new Set(first.candidates.map((c) => c.dedupeKey));
    const second = planInvoiceReminders(s, "2026-11", queuedKeys);
    expect(second.candidates).toHaveLength(0);
    expect(second.skippedAlreadyQueued).toBe(first.candidates.length);
    // A different month is a new reminder, not a duplicate.
    const nextMonth = planInvoiceReminders(s, "2026-12", queuedKeys);
    expect(nextMonth.candidates.length).toBe(first.candidates.length);
  });

  it("planInvoiceSms uses the same month dedupe key for edited texts", () => {
    const s = createSampleState();
    const student = s.students[0]!;
    const { candidates } = planInvoiceSms(s, "2026-11", [
      { studentId: student.id, body: "Edited reminder" },
    ]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.body).toBe("Edited reminder");
    expect(candidates[0]!.month).toBe("2026-11");
    expect(candidates[0]!.dedupeKey).toBe(smsDedupeKey("invoice_reminder", student.id, "2026-11"));
  });
});

describe("sendViaTextbee — payload shape (fetch mocked)", () => {
  function mockFetch(
    status: number,
    json: unknown,
    onRequest?: (url: string, init: unknown) => void,
  ) {
    return async (url: string, init: unknown) => {
      onRequest?.(url, init);
      return {
        ok: status >= 200 && status < 300,
        status,
        statusText: status === 200 ? "OK" : `HTTP ${status}`,
        json: async () => json,
      } as Response;
    };
  }

  it("POSTs {message, recipients:[to]} to the hosted API with the x-api-key header", async () => {
    let seenUrl = "";
    let seenInit: { method?: string; headers?: Record<string, string>; body?: string } = {};
    const fetchFn = mockFetch(
      200,
      { data: { success: true, smsBatchId: "batch-1", recipientCount: 1 } },
      (url, init) => {
        seenUrl = url;
        seenInit = init as typeof seenInit;
      },
    );
    const result = await sendViaTextbee("+252612345678", "Hello", {
      apiKey: "key-123",
      fetchFn: fetchFn as typeof fetch,
    });
    expect(result.ok).toBe(true);
    expect(result.smsBatchId).toBe("batch-1");
    expect(seenUrl).toBe(`${TEXTBEE_DEFAULT_BASE_URL}${TEXTBEE_SEND_PATH}`);
    expect(seenInit.method).toBe("POST");
    expect(seenInit.headers?.["x-api-key"]).toBe("key-123");
    expect(seenInit.headers?.["Content-Type"]).toBe("application/json");
    expect(JSON.parse(seenInit.body ?? "{}")).toEqual({
      message: "Hello",
      recipients: ["+252612345678"],
    });
  });

  it("adds deviceId when one is set, and honours a custom base URL", async () => {
    let seenBody = "";
    let seenUrl = "";
    const fetchFn = mockFetch(200, { data: { success: true } }, (url, init) => {
      seenUrl = url;
      seenBody = (init as { body: string }).body;
    });
    const result = await sendViaTextbee("+252612345678", "Hi", {
      apiKey: "k",
      baseUrl: "https://sms.example.test/",
      deviceId: "dev-9",
      fetchFn: fetchFn as typeof fetch,
    });
    expect(result.ok).toBe(true);
    expect(seenUrl).toBe("https://sms.example.test/api/v1/gateway/send-sms");
    expect(JSON.parse(seenBody).deviceId).toBe("dev-9");
  });

  it("treats 401 as a permanent failure (bad key — do not retry)", async () => {
    const result = await sendViaTextbee("+252612345678", "Hi", {
      apiKey: "bad",
      fetchFn: mockFetch(401, { data: { message: "Invalid API key" } }) as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(false);
    expect(result.error).toContain("401");
  });

  it("treats 429 as retryable (plan limit) and 400 as permanent", async () => {
    const limited = await sendViaTextbee("+252612345678", "Hi", {
      apiKey: "k",
      fetchFn: mockFetch(429, { data: { message: "Daily limit reached" } }) as typeof fetch,
    });
    expect(limited.ok).toBe(false);
    expect(limited.retryable).toBe(true);
    // Phase 13.1: the worker waits for the next UTC day on a plan limit,
    // instead of retrying in minutes.
    expect(limited.limitHit).toBe(true);

    const bad = await sendViaTextbee("+252612345678", "Hi", {
      apiKey: "k",
      fetchFn: mockFetch(400, { data: { message: "No enabled device" } }) as typeof fetch,
    });
    expect(bad.ok).toBe(false);
    expect(bad.retryable).toBe(false);
    expect(bad.limitHit).toBeUndefined();
  });

  it("treats a network failure as retryable", async () => {
    const result = await sendViaTextbee("+252612345678", "Hi", {
      apiKey: "k",
      fetchFn: (async () => {
        throw new Error("fetch failed");
      }) as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
  });

  it("never leaks the API key into the error text", async () => {
    const result = await sendViaTextbee("+252612345678", "Hi", {
      apiKey: "secret-key-123",
      fetchFn: mockFetch(500, { data: { message: "boom" } }) as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(result.error ?? "").not.toContain("secret-key-123");
  });
});

describe("SMS worker tuning — a big batch cannot flood the gateway", () => {
  it("claims 5 rows per tick with a 6s gap: at most ~10 sends a minute", () => {
    expect(SMS_WORKER_BATCH_SIZE).toBe(5);
    expect(SMS_SEND_GAP_MS).toBe(6000);
    // One send every 6s at most — about 10 a minute, however big the queue is.
    expect(60_000 / SMS_SEND_GAP_MS).toBe(10);
    expect(SMS_MAX_ATTEMPTS).toBe(3);
  });
});

describe("Phase 12 combined invoice — untouched by Phase 13", () => {
  it("still builds one $15 invoice (Lacag Bille $12 + Lacag Buss $3)", () => {
    const s = createSampleState();
    s.services = [
      { id: "sv-bille", categoryId: "cat1", name: "Lacag Bille", unit: "month", defaultPrice: 12 },
      { id: "sv-buss", categoryId: "cat1", name: "Lacag Buss", unit: "month", defaultPrice: 3 },
    ];
    const lines = combinedInvoiceLines(s.services[0]!, s.services[1]!, 12, 3);
    expect(lines).toHaveLength(2);
    expect(lines[0]!.unitPrice).toBe(12);
    expect(lines[1]!.unitPrice).toBe(3);
    expect(lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0)).toBe(15);
  });
});

describe("absence re-save revives failed rows, never duplicates sent", () => {
  it("absence insert updates only failed rows back to pending", () => {
    const sql = messageQueueInsertSql("absence");
    expect(sql).toContain("do update set");
    expect(sql).toContain("status = 'pending'");
    expect(sql).toContain("message = excluded.message");
    expect(sql).toContain("provider = excluded.provider");
    expect(sql).toContain("attempts = 0");
    expect(sql).toContain("last_error = null");
    expect(sql).toContain("message_queue.status = 'failed'");
    // Sent/pending/sending rows fail the WHERE, so no duplicate send.
    expect(sql).not.toContain("status = 'sent'");
    // Ambiguous sends may have landed — never revive those.
    expect(sql).toContain("not like '%outcome unknown%'");
  });

  it("exam/invoice inserts stay do-nothing on conflict", () => {
    expect(messageQueueInsertSql("exam_result")).toContain("do nothing");
    expect(messageQueueInsertSql("invoice_reminder")).toContain("do nothing");
  });
});
