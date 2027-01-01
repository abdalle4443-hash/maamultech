import { describe, expect, it } from "vitest";

import {
  receiptAmount,
  receiptHeaderDate,
  receiptMonth,
  receiptStatus,
} from "@/lib/receipt";

describe("payment receipt print formatting", () => {
  it("Somali weekday header date like the madrasa receipt", () => {
    expect(receiptHeaderDate("2026-12-02")).toBe("Arbaco, 02 Dec 2026");
    expect(receiptHeaderDate("2027-01-01")).toBe("Jimce, 01 Jan 2027");
  });
  it("month row, green amount and status", () => {
    expect(receiptMonth("2026-12-01")).toBe("December 2026");
    expect(receiptAmount(20)).toBe("$20");
    expect(receiptAmount(15.5)).toBe("$15.50");
    expect(receiptStatus(0)).toBe("✓ La bixiyey");
    expect(receiptStatus(5)).toBe("Qayb ahaan la bixiyey");
  });
});
