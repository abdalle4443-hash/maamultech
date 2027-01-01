import { describe, expect, it } from "vitest";

import { bearerToken, smsIngestRateLimited, smsIngestText } from "@/lib/sms-ingest.server";
import { smsDeviceTokenHash } from "@/lib/backend.server";

describe("sms ingest payload", () => {
  it("flattens app messages and prefixes the sender", () => {
    const { text, simLabel } = smsIngestText({
      messages: [
        {
          sender: "Zaad",
          body: "Waxaad $15 ka heshay 0634000000",
          simSlot: 0,
          simCarrier: "Telesom",
        },
        { sender: "eDahab", body: "eDahab: $20 waa laguu soo diray" },
        { sender: "Promo", body: "" },
      ],
    });
    expect(text).toContain("[Zaad] Waxaad $15");
    expect(text).toContain("eDahab: $20");
    expect(text).not.toContain("[eDahab]");
    expect(simLabel).toBe("Telesom · SIM 1");
  });

  it("accepts pasted text and rejects junk", () => {
    expect(smsIngestText({ text: "hello" }).text).toBe("hello");
    expect(smsIngestText(null).text).toBe("");
    expect(smsIngestText({ messages: "no" }).text).toBe("");
  });

  it("reads the bearer token", () => {
    const req = new Request("https://maamultech.com/api/sms-ingest", {
      method: "POST",
      headers: { authorization: "Bearer mt_sms_abc" },
    });
    expect(bearerToken(req)).toBe("mt_sms_abc");
    expect(bearerToken(new Request("https://maamultech.com/"))).toBe("");
  });

  it("hashes device tokens deterministically", () => {
    expect(smsDeviceTokenHash("mt_sms_abc")).toBe(smsDeviceTokenHash(" mt_sms_abc "));
    expect(smsDeviceTokenHash("mt_sms_abc")).not.toContain("mt_sms_abc");
    expect(smsDeviceTokenHash("mt_sms_abc")).toHaveLength(64);
  });

  it("rate limits a flooding token", () => {
    const key = `test-${Date.now()}`;
    let limited = false;
    for (let i = 0; i < 130; i++) limited = smsIngestRateLimited(key, 1_000_000 + i);
    expect(limited).toBe(true);
  });
});
