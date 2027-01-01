import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { createSampleState } from "./fixtures/sample-state";
import { outstandingGuardians } from "@/lib/bulk-messages";
import { assertRoleIn } from "@/lib/permissions";
import {
  DEFAULT_SMS_TRIGGERS,
  planHomeworkSms,
  planInvoiceReminders,
  smsDedupeKey,
  toE164,
  withSmsDefaults,
} from "@/lib/sms";
import {
  decodeWhatsAppTemplateMessage,
  encodeWhatsAppTemplateMessage,
  formatAmountParameter,
  planExamWhatsApp,
  planHomeworkWhatsApp,
  planInvoiceWhatsApp,
  renderWhatsAppTemplate,
  sendWhatsAppTemplate,
  whatsAppTemplatePayload,
  WHATSAPP_TEMPLATES,
  WHATSAPP_TEMPLATE_PROVIDER,
} from "@/lib/whatsapp-template";

function state() {
  const s = createSampleState();
  const student = s.students.find((x) => toE164(x.phone || ""))!;
  student.guardianName = "Faadumo Cali";
  return { s, student };
}

describe("Phase 31 templates — exact approved bodies and parameters", () => {
  it("renders all four approved templates verbatim", () => {
    expect(renderWhatsAppTemplate("absence", ["Waalid", "Axmed"])).toBe(
      "Assalamu alaikum Waalid. Ardayga Axmed maanta dugsiga waa ka maqan yahay. Fadlan xafiiska dugsiga la soo xiriir.",
    );
    expect(renderWhatsAppTemplate("invoice_reminder", ["Waalid", "Axmed", "15"])).toBe(
      "Assalamu alaikum Waalid. Qaansheegta ardayga Axmed waa $15. Fadlan xafiiska dugsiga la soo xiriir.",
    );
    expect(renderWhatsAppTemplate("homework", ["Waalid", "Axmed"])).toBe(
      "Assalamu alaikum Waalid. Ardayga Axmed hawshii guriga ma soo gudbin. Fadlan xafiiska dugsiga la soo xiriir.",
    );
    expect(renderWhatsAppTemplate("exam_result", ["Waalid", "Axmed", "Mathematics: 85/100"])).toBe(
      "Assalamu alaikum Waalid. Ardayga Axmed imtixaanku waa Mathematics: 85/100. Fadlan xafiiska dugsiga la soo xiriir.",
    );
    expect(WHATSAPP_TEMPLATES.invoice_reminder.name).toBe("qaansheeg_lacag");
    expect(WHATSAPP_TEMPLATES.homework.name).toBe("hawl_guri");
    expect(WHATSAPP_TEMPLATES.exam_result.name).toBe("imtixaan_arday");
  });

  it("amount parameter is a plain number (template carries the $)", () => {
    expect(formatAmountParameter(15)).toBe("15");
    expect(formatAmountParameter(15.5)).toBe("15.50");
    expect(formatAmountParameter("$15.00")).toBe("15");
    expect(formatAmountParameter(0)).toBeNull();
    expect(formatAmountParameter(-5)).toBeNull();
    expect(formatAmountParameter("abc")).toBeNull();
  });

  it("envelope round-trips per kind and strict decode rejects the rest", () => {
    for (const [kind, params] of [
      ["absence", ["Waalid", "Axmed"]],
      ["invoice_reminder", ["Waalid", "Axmed", "15.50"]],
      ["homework", ["Waalid", "Axmed"]],
      ["exam_result", ["Waalid", "Axmed", "85/100"]],
    ] as const) {
      const decoded = decodeWhatsAppTemplateMessage(
        encodeWhatsAppTemplateMessage(kind, [...params]),
      );
      expect(decoded?.kind).toBe(kind);
      expect(decoded?.parameters).toEqual([...params]);
      expect(decoded?.language).toBe("en");
    }
    // Wrong parameter count, wrong language, unknown template, bad amount.
    const bad = (o: object) => decodeWhatsAppTemplateMessage(JSON.stringify(o));
    expect(
      bad({ v: 1, template: "qaansheeg_lacag", language: "en", parameters: ["W", "A"] }),
    ).toBeNull();
    expect(
      bad({
        v: 1,
        template: "hawl_guri",
        language: "so",
        parameters: ["W", "A"],
      }),
    ).toBeNull();
    expect(
      bad({ v: 1, template: "marketing_blast", language: "en", parameters: ["W", "A"] }),
    ).toBeNull();
    expect(
      bad({
        v: 1,
        template: "qaansheeg_lacag",
        language: "en",
        parameters: ["W", "A", "$15"],
      }),
    ).toBeNull();
    expect(
      bad({
        v: 1,
        template: "imtixaan_arday",
        language: "en",
        parameters: ["W", "A", "  "],
      }),
    ).toBeNull();
  });

  it("payload carries template name, language and body parameters in order", () => {
    expect(whatsAppTemplatePayload("+252612345678", "invoice_reminder", ["W", "A", "15"])).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "252612345678",
      type: "template",
      template: {
        name: "qaansheeg_lacag",
        language: { code: "en" },
        components: [
          {
            type: "body",
            parameters: [
              { type: "text", text: "W" },
              { type: "text", text: "A" },
              { type: "text", text: "15" },
            ],
          },
        ],
      },
    });
  });

  it("send posts the chosen template and returns the wamid (mocked fetch)", async () => {
    const fetchFn = vi.fn(async () =>
      Response.json({ messages: [{ id: "wamid.P31" }] }),
    ) as unknown as typeof fetch;
    const result = await sendWhatsAppTemplate("+252612345678", "homework", ["W", "A"], {
      accessToken: "test-token",
      phoneNumberId: "pnid-123",
      fetchFn,
    });
    expect(result).toEqual({ ok: true, externalId: "wamid.P31", retryable: false });
    const [, init] = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(JSON.parse(init.body).template.name).toBe("hawl_guri");
  });
});

describe("Phase 31 planners — dedupe keys match the SMS flows", () => {
  it("invoice: items detail becomes {{3}}, key invoice_reminder:<student>:<month>", () => {
    const { s, student } = state();
    const { candidates, skippedNoPhone } = planInvoiceWhatsApp(s, "2027-01", [
      { studentId: student.id, detail: "$15.00" },
    ]);
    expect(skippedNoPhone).toBe(0);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.provider).toBe(WHATSAPP_TEMPLATE_PROVIDER);
    expect(candidates[0]!.dedupeKey).toBe(smsDedupeKey("invoice_reminder", student.id, "2027-01"));
    expect(candidates[0]!.month).toBe("2027-01");
    const envelope = decodeWhatsAppTemplateMessage(candidates[0]!.body);
    expect(envelope?.kind).toBe("invoice_reminder");
    expect(envelope?.parameters).toEqual(["Faadumo Cali", student.fullName, "15"]);
  });

  it("invoice monthly plan covers outstanding guardians and skips queued keys", () => {
    const { s } = state();
    const outstanding = outstandingGuardians(s).filter((r) => toE164(r.student.phone || ""));
    const first = planInvoiceWhatsApp(s, "2027-01");
    expect(first.candidates.length).toBe(outstanding.length);
    const smsPlan = planInvoiceReminders(s, "2027-01", new Set());
    expect(new Set(first.candidates.map((c) => c.dedupeKey))).toEqual(
      new Set(smsPlan.candidates.map((c) => c.dedupeKey)),
    );
    const again = planInvoiceWhatsApp(
      s,
      "2027-01",
      undefined,
      new Set(first.candidates.map((c) => c.dedupeKey)),
    );
    expect(again.candidates).toHaveLength(0);
    expect(again.skippedAlreadyQueued).toBe(first.candidates.length);
  });

  it("invoice: zero/invalid balance and no phone never queue", () => {
    const { s, student } = state();
    expect(
      planInvoiceWhatsApp(s, "2027-01", [{ studentId: student.id, detail: "0" }]).candidates,
    ).toHaveLength(0);
    student.phone = "";
    const plan = planInvoiceWhatsApp(s, "2027-01", [{ studentId: student.id, detail: "15" }]);
    expect(plan.candidates).toHaveLength(0);
    expect(plan.skippedNoPhone).toBe(1);
  });

  it("exam: marks summary becomes {{3}}, key exam_result:<student>:<examKey>", () => {
    const { s, student } = state();
    const { candidates } = planExamWhatsApp(s, "exam-e1", [
      { studentId: student.id, detail: "Mathematics: 85/100" },
    ]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]!.dedupeKey).toBe(smsDedupeKey("exam_result", student.id, "exam-e1"));
    expect(decodeWhatsAppTemplateMessage(candidates[0]!.body)?.parameters).toEqual([
      "Faadumo Cali",
      student.fullName,
      "Mathematics: 85/100",
    ]);
    // No marks summary = no template send (never a blank {{3}}).
    expect(planExamWhatsApp(s, "exam-e1", [{ studentId: student.id }]).candidates).toHaveLength(0);
  });

  it("homework: one candidate per student, key homework:<student>:<assignment>", () => {
    const { s, student } = state();
    const wa = planHomeworkWhatsApp(s, "hw-1", [student.id, student.id]);
    expect(wa.candidates).toHaveLength(1);
    expect(wa.candidates[0]!.dedupeKey).toBe(smsDedupeKey("homework", student.id, "hw-1"));
    expect(decodeWhatsAppTemplateMessage(wa.candidates[0]!.body)?.kind).toBe("homework");
    // SMS channel shares the dedupe key and reads the same words.
    const sms = planHomeworkSms(s, "hw-1", [student.id]);
    expect(sms.candidates[0]!.dedupeKey).toBe(wa.candidates[0]!.dedupeKey);
    expect(sms.candidates[0]!.body).toBe(
      renderWhatsAppTemplate("homework", ["Faadumo Cali", student.fullName]),
    );
  });
});

describe("Phase 31 settings defaults and RBAC", () => {
  it("homework trigger defaults off; absence opt-in state is preserved", () => {
    expect(DEFAULT_SMS_TRIGGERS).toEqual({
      absence: true,
      exam_result: false,
      invoice_reminder: false,
      homework: false,
      quran_lesson: false,
    });
    const { s } = state();
    // A school saved before Phase 31 (no homework key) gets it off,
    // and its existing absence choice survives untouched.
    const old = withSmsDefaults({
      ...s,
      smsProvider: "whatsapp",
      smsTriggers: { absence: false, exam_result: true, invoice_reminder: true },
    } as never);
    expect(old.smsProvider).toBe("whatsapp");
    expect(old.smsTriggers.absence).toBe(false);
    expect(old.smsTriggers.homework).toBe(false);
  });

  it("queue roles: teacher absence/exam/homework, admin/cashier invoice", () => {
    for (const action of [
      "to send absence messages",
      "to send exam messages",
      "to send homework messages",
    ]) {
      expect(() =>
        assertRoleIn({ role: "teacher" }, ["school_admin", "teacher"], action),
      ).not.toThrow();
      expect(() =>
        assertRoleIn({ role: "cashier" }, ["school_admin", "teacher"], action),
      ).toThrow();
      expect(() => assertRoleIn({ role: "parent" }, ["school_admin", "teacher"], action)).toThrow();
    }
    expect(() =>
      assertRoleIn({ role: "cashier" }, ["school_admin", "cashier"], "to send invoice reminders"),
    ).not.toThrow();
    expect(() =>
      assertRoleIn({ role: "teacher" }, ["school_admin", "cashier"], "to send invoice reminders"),
    ).toThrow();
    // The server functions really carry those role lists.
    const server = readFileSync("src/lib/backend.server.ts", "utf8");
    expect(server).toContain(
      'assertRoleIn(user, ["school_admin", "teacher"], "to send homework messages")',
    );
    expect(server).toContain(
      'assertRoleIn(user, ["school_admin", "cashier"], "to send invoice reminders")',
    );
    expect(server).toContain("WHATSAPP_DAILY_LIMIT = 250");
  });
});

describe("Phase 32 certificates removed completely", () => {
  it("routes, module, server functions and UI strings are gone", () => {
    expect(existsSync("src/routes/_school/certificates.tsx")).toBe(false);
    expect(existsSync("src/routes/verify-certificate.tsx")).toBe(false);
    const modules = readFileSync("src/lib/modules.ts", "utf8");
    expect(modules).not.toContain('key: "certificates"');
    const server = readFileSync("src/lib/backend.server.ts", "utf8");
    expect(server).not.toContain("postgresIssueCertificate");
    expect(server).not.toContain("postgresVerifyCertificate");
    expect(server).not.toContain("school_certificates");
    const backend = readFileSync("src/lib/backend.ts", "utf8");
    expect(backend).not.toContain("Certificate");
    const phase19 = readFileSync("src/lib/phase19.ts", "utf8");
    expect(phase19).not.toContain("certificate");
    const i18n = readFileSync("src/lib/i18n.tsx", "utf8");
    expect(i18n).not.toContain("Shahaadooyinka");
    // Historical activity-log labels stay, so old rows still render.
    const activity = readFileSync("src/routes/_school/activity.tsx", "utf8");
    expect(activity).toContain('"certificate.issue"');
  });
});
