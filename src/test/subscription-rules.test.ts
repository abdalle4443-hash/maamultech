import { describe, expect, it } from "vitest";

import {
  assertStaffLimit,
  assertStudentLimit,
  assertSubscriptionAllowsProvisioning,
} from "@/lib/subscription-rules";

describe("school subscription entitlements", () => {
  it("allows provisioning for an active subscription before expiry", () => {
    expect(() =>
      assertSubscriptionAllowsProvisioning(
        "active",
        "2027-01-01T00:00:00.000Z",
        Date.parse("2026-11-08T00:00:00.000Z"),
      ),
    ).not.toThrow();
    expect(() => assertSubscriptionAllowsProvisioning("trial", null)).not.toThrow();
  });

  it.each(["past_due", "cancelled", "suspended"])(
    "blocks new accounts for %s subscriptions",
    (status) => {
      expect(() => assertSubscriptionAllowsProvisioning(status, null)).toThrow(
        /does not allow new accounts/,
      );
    },
  );

  it("blocks expired subscriptions", () => {
    expect(() =>
      assertSubscriptionAllowsProvisioning(
        "active",
        "2026-01-01T00:00:00.000Z",
        Date.parse("2026-11-08T00:00:00.000Z"),
      ),
    ).toThrow(/expired/);
  });

  it("allows students within limit and rejects only increases above the limit", () => {
    expect(() => assertStudentLimit(4, 5, 5)).not.toThrow();
    expect(() => assertStudentLimit(6, 5, 5)).not.toThrow();
    expect(() => assertStudentLimit(5, 6, 5)).toThrow(/student limit/);
  });

  it("counts active and pending staff invitations against the staff limit", () => {
    expect(() => assertStaffLimit(4, 5)).not.toThrow();
    expect(() => assertStaffLimit(5, 5)).toThrow(/staff account limit/);
  });
});
