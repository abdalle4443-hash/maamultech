import { describe, expect, it, vi } from "vitest";

import { createSampleState } from "@/lib/seed";
import { planAbsenceSms, smsDedupeKey, toE164, withSmsDefaults } from "@/lib/sms";
import {
  absenceTemplatePayload,
  decodeAbsenceTemplateMessage,
  encodeAbsenceTemplateMessage,
  planAbsenceWhatsApp,
  renderAbsenceTemplate,
  sanitizeTemplateParameter,
  sendAbsenceWhatsAppTemplate,
  whatsappTemplateConfigured,
  WHATSAPP_ABSENCE_TEMPLATE,
  WHATSAPP_TEMPLATE_PROVIDER,
} from "@/lib/whatsapp-template";

function stateWithAbsence() {
  const s = createSampleState();
  const date = "2026-12-31";
  const cls = s.classes.find((c) => s.students.filter((x) => x.classId === c.id).length >= 2)!;
  const [a, b] = s.students.filter((x) => x.classId === cls.id).slice(0, 2);
  a!.guardianName = "Faadumo Cali";
  s.attendance.push({
    id: "att-wa",
    classId: cls.id,
    date,
    entries: { [a!.id]: "Absent", [b!.id]: "Present" },
    savedAt: new Date().toISOString(),
  });
  return { s, date, cls, a: a!, b: b! };
}

describe("planAbsenceWhatsApp — approved template, absence only", () => {
  it("plans one whatsapp_template row for the absent student, none for present", () => {
    const { s, date, cls, a } = stateWithAbsence();
    const { candidates, skippedNoPhone } = planAbsenceWhatsApp(s, date, cls.id, [a.id]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.provider).toBe(WHATSAPP_TEMPLATE_PROVIDER);
    expect(candidates[0]!.to).toBe(toE164(a.phone));
    expect(candidates[0]!.studentId).toBe(a.id);
    expect(skippedNoPhone).toBe(0);
    const envelope = decodeAbsenceTemplateMessage(candidates[0]!.body);
    expect(envelope?.template).toBe(WHATSAPP_ABSENCE_TEMPLATE);
    expect(envelope?.language).toBe("en");
    expect(envelope?.parameters).toEqual(["Faadumo Cali", a.fullName]);
    expect(envelope?.body).toBe(renderAbsenceTemplate("Faadumo Cali", a.fullName));
  });

  it("shares the SMS absence dedupe key — one notification per student + date across channels", () => {
    const { s, date, cls, a } = stateWithAbsence();
    const wa = planAbsenceWhatsApp(s, date, cls.id, [a.id]).candidates;
    const sms = planAbsenceSms(s, date, cls.id, [a.id]).candidates;
    expect(wa[0]!.dedupeKey).toBe(smsDedupeKey("absence", a.id, date));
    expect(wa[0]!.dedupeKey).toBe(sms[0]!.dedupeKey);
    // Re-saving attendance plans the identical key again: the queue's
    // unique (school_id, dedupe_key) index makes it a no-op.
    const again = planAbsenceWhatsApp(s, date, cls.id, [a.id]).candidates;
    expect(again[0]!.dedupeKey).toBe(wa[0]!.dedupeKey);
  });

  it("skips an absent student with no usable phone", () => {
    const { s, date, cls, a } = stateWithAbsence();
    a.phone = "";
    const { candidates, skippedNoPhone } = planAbsenceWhatsApp(s, date, cls.id, [a.id]);
    expect(candidates).toHaveLength(0);
    expect(skippedNoPhone).toBe(1);
  });

  it("falls back to Waalid when the guardian name is empty", () => {
    const { s, date, cls, a } = stateWithAbsence();
    a.guardianName = "  ";
    const { candidates } = planAbsenceWhatsApp(s, date, cls.id, [a.id]);
    expect(decodeAbsenceTemplateMessage(candidates[0]!.body)?.parameters[0]).toBe("Waalid");
  });
});

describe("template envelope — strict decode, Meta-safe parameters", () => {
  it("collapses newlines/tabs/runs of spaces Meta would reject", () => {
    expect(sanitizeTemplateParameter("Faadumo\n\n  Cali\t\tWarsame", "x")).toBe(
      "Faadumo Cali Warsame",
    );
    expect(sanitizeTemplateParameter("   ", "Waalid")).toBe("Waalid");
  });

  it("round-trips encode/decode", () => {
    const encoded = encodeAbsenceTemplateMessage("Waalid", "Axmed");
    expect(decodeAbsenceTemplateMessage(encoded)?.parameters).toEqual(["Waalid", "Axmed"]);
  });

  it("rejects anything that is not the one approved template", () => {
    expect(decodeAbsenceTemplateMessage("plain text")).toBeNull();
    expect(decodeAbsenceTemplateMessage("{}")).toBeNull();
    const wrong = JSON.stringify({
      v: 1,
      template: "qaansheeg_lacag",
      language: "en",
      parameters: ["Waalid", "Axmed"],
      body: "x",
    });
    expect(decodeAbsenceTemplateMessage(wrong)).toBeNull();
    const wrongLang = JSON.stringify({
      v: 1,
      template: WHATSAPP_ABSENCE_TEMPLATE,
      language: "so",
      parameters: ["Waalid", "Axmed"],
      body: "x",
    });
    expect(decodeAbsenceTemplateMessage(wrongLang)).toBeNull();
    const oneParam = JSON.stringify({
      v: 1,
      template: WHATSAPP_ABSENCE_TEMPLATE,
      language: "en",
      parameters: ["Waalid"],
      body: "x",
    });
    expect(decodeAbsenceTemplateMessage(oneParam)).toBeNull();
  });
});

describe("whatsappTemplateConfigured — env gate", () => {
  it("needs both token and phone-number id", () => {
    expect(whatsappTemplateConfigured({})).toBe(false);
    expect(whatsappTemplateConfigured({ WHATSAPP_ACCESS_TOKEN: "t" })).toBe(false);
    expect(whatsappTemplateConfigured({ WHATSAPP_PHONE_NUMBER_ID: "123" })).toBe(false);
    expect(
      whatsappTemplateConfigured({
        WHATSAPP_ACCESS_TOKEN: " t ",
        WHATSAPP_PHONE_NUMBER_ID: "123",
      }),
    ).toBe(true);
  });

  it("provider default stays manual — WhatsApp is opt-in per school", () => {
    const s = createSampleState();
    expect(withSmsDefaults(s).smsProvider).toBe("manual");
    expect(withSmsDefaults({ ...s, smsProvider: "whatsapp" }).smsProvider).toBe("whatsapp");
  });
});

describe("sendAbsenceWhatsAppTemplate — Graph payload and outcomes (mocked fetch)", () => {
  const opts = { accessToken: "test-token", phoneNumberId: "pnid-123" };

  it("builds the exact template payload with parent/student body parameters", () => {
    expect(absenceTemplatePayload("+252612345678", "Waalid", "Axmed")).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "252612345678",
      type: "template",
      template: {
        name: "maqnaansho_arday",
        language: { code: "en" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: "Waalid" },
              { type: "text", text: "Axmed" },
            ],
          },
        ],
      },
    });
  });

  it("posts to the phone-number-id messages endpoint and returns the wamid", async () => {
    const fetchFn = vi.fn(async () =>
      Response.json({ messages: [{ id: "wamid.TEST123" }] }),
    ) as unknown as typeof fetch;
    const result = await sendAbsenceWhatsAppTemplate("+252612345678", "Waalid", "Axmed", {
      ...opts,
      fetchFn,
    });
    expect(result).toEqual({ ok: true, externalId: "wamid.TEST123", retryable: false });
    const [url, init] = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(url).toBe("https://graph.facebook.com/v24.0/pnid-123/messages");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer test-token");
    expect(JSON.parse(init.body).template.name).toBe("maqnaansho_arday");
  });

  it("rate limit (429 / code 130429) is retryable with limitHit", async () => {
    const fetchFn = vi.fn(async () =>
      Response.json({ error: { message: "Rate limit hit", code: 130429 } }, { status: 429 }),
    ) as unknown as typeof fetch;
    const result = await sendAbsenceWhatsAppTemplate("+252612345678", "W", "A", {
      ...opts,
      fetchFn,
    });
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(true);
    expect(result.limitHit).toBe(true);
  });

  it("bad token (401) fails without retry and never leaks the token", async () => {
    const fetchFn = vi.fn(async () =>
      Response.json({ error: { message: "Invalid OAuth token", code: 190 } }, { status: 401 }),
    ) as unknown as typeof fetch;
    const result = await sendAbsenceWhatsAppTemplate("+252612345678", "W", "A", {
      ...opts,
      fetchFn,
    });
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(false);
    expect(result.error).not.toContain("test-token");
  });

  it("5xx is retryable; other 4xx is not", async () => {
    const five = vi.fn(async () =>
      Response.json({ error: { message: "boom" } }, { status: 500 }),
    ) as unknown as typeof fetch;
    expect(
      (await sendAbsenceWhatsAppTemplate("+252612345678", "W", "A", { ...opts, fetchFn: five }))
        .retryable,
    ).toBe(true);
    const four = vi.fn(async () =>
      Response.json({ error: { message: "bad param", code: 131008 } }, { status: 400 }),
    ) as unknown as typeof fetch;
    expect(
      (await sendAbsenceWhatsAppTemplate("+252612345678", "W", "A", { ...opts, fetchFn: four }))
        .retryable,
    ).toBe(false);
  });

  it("ambiguous network failure is NOT retried (duplicate-send guard)", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("fetch failed");
    }) as unknown as typeof fetch;
    const result = await sendAbsenceWhatsAppTemplate("+252612345678", "W", "A", {
      ...opts,
      fetchFn,
    });
    expect(result.ok).toBe(false);
    expect(result.retryable).toBe(false);
    expect(result.error).toContain("outcome unknown");
  });
});
