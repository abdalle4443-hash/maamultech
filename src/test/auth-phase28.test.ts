import { describe, expect, it } from "vitest";

import {
  PASSWORD_MIN_LENGTH,
  displayEmail,
  isSyntheticEmail,
  normalizeUsername,
  syntheticEmailForUsername,
  validateUsername,
} from "@/lib/backend.server";

describe("Phase 28 username-only accounts", () => {
  it("password minimum is 4 characters", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(4);
  });

  it("accepts valid self-chosen usernames", () => {
    for (const u of ["cali", "cali.ciise", "faadumo_xasan", "arday-1", "a1b", "x".repeat(30)])
      expect(validateUsername(u), u).toBeNull();
  });

  it("normalizes case and surrounding space", () => {
    expect(normalizeUsername("  Cali.Ciise ")).toBe("cali.ciise");
    expect(validateUsername("  Cali.Ciise ")).toBeNull();
  });

  it("rejects invalid usernames", () => {
    for (const u of [
      "",
      "ab",
      "x".repeat(31),
      "-cali",
      "cali-",
      ".cali",
      "cali.",
      "cali ciise",
      "cali@x",
      "cáli",
    ])
      expect(validateUsername(u), u).not.toBeNull();
  });

  it("synthetic email is internal and never displayed", () => {
    const email = syntheticEmailForUsername("cali.ciise");
    expect(email).toBe("cali.ciise@users.maamultech.local");
    expect(isSyntheticEmail(email)).toBe(true);
    expect(displayEmail(email)).toBe("");
    expect(isSyntheticEmail("cali@example.com")).toBe(false);
    expect(displayEmail("cali@example.com")).toBe("cali@example.com");
    expect(displayEmail("")).toBe("");
    expect(displayEmail(null)).toBe("");
  });
});
