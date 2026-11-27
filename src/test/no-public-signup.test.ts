// @vitest-environment node
/**
 * Phase 18: public self-service signup is closed by default
 * (SIGNUP_ENABLED unset/false). The signup server function must reject
 * before touching the database while closed, and the flag must be a real,
 * reversible switch. No PostgreSQL is needed for these tests: the closed
 * path throws before any database call, and the open path fails fast on
 * the missing DATABASE_URL instead of the closed error.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterEach, describe, expect, it, vi } from "vitest";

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
vi.mock("@tanstack/react-start/server", () => ({
  getCookie: () => undefined,
  setCookie: () => undefined,
  deleteCookie: () => undefined,
  getRequestIP: () => "10.0.0.1",
}));

import {
  isSignupEnabled,
  postgresSignUp,
  postgresSignupStatus,
  SIGNUP_CLOSED_MESSAGE,
} from "@/lib/backend.server";

const signupData = {
  email: "owner@test.com",
  password: "password1",
  fullName: "Owner",
  schoolName: "Test School",
};

describe("SIGNUP_ENABLED flag", () => {
  const saved = process.env["SIGNUP_ENABLED"];
  afterEach(() => {
    if (saved === undefined) delete process.env["SIGNUP_ENABLED"];
    else process.env["SIGNUP_ENABLED"] = saved;
  });

  it.each([
    [undefined, false],
    ["", false],
    ["true", true],
    ["TRUE", true],
    [" True ", true],
    ["1", true],
    ["yes", true],
    ["on", true],
    ["false", false],
    ["0", false],
    ["no", false],
    ["maybe", false],
  ])("isSignupEnabled(%s) is %s", (value, expected) => {
    if (value === undefined) delete process.env["SIGNUP_ENABLED"];
    else process.env["SIGNUP_ENABLED"] = value;
    expect(isSignupEnabled()).toBe(expected);
  });
});

describe("public signup gate", () => {
  const saved = process.env["SIGNUP_ENABLED"];
  afterEach(() => {
    if (saved === undefined) delete process.env["SIGNUP_ENABLED"];
    else process.env["SIGNUP_ENABLED"] = saved;
  });

  it("rejects signup while closed, before any database work", async () => {
    delete process.env["SIGNUP_ENABLED"];
    await expect(postgresSignUp({ data: signupData })).rejects.toThrow(SIGNUP_CLOSED_MESSAGE);
    await expect(postgresSignupStatus()).resolves.toEqual({ enabled: false });
  });

  it("reports closed for every off value, not just unset", async () => {
    process.env["SIGNUP_ENABLED"] = "false";
    await expect(postgresSignUp({ data: signupData })).rejects.toThrow(/Registration is closed/);
    await expect(postgresSignupStatus()).resolves.toEqual({ enabled: false });
  });

  it("gets past the gate when the flag is on (no closed error)", async () => {
    process.env["SIGNUP_ENABLED"] = "true";
    await expect(postgresSignupStatus()).resolves.toEqual({ enabled: true });
    // No database exists on this machine, so signup now fails on the
    // missing DATABASE_URL instead — the point is it is NOT the closed
    // error: the flag is a real, reversible switch.
    await expect(postgresSignUp({ data: signupData })).rejects.not.toThrow(
      /Registration is closed/,
    );
  });
});

describe("scripts/admin.mjs create-school", () => {
  const run = promisify(execFile);
  const env = { ...process.env, DATABASE_URL: "postgres://user:pass@localhost:1/db" };

  async function runScript(args: string[]) {
    try {
      const out = await run(process.execPath, ["scripts/admin.mjs", ...args], { env });
      return { code: 0, output: `${out.stdout ?? ""}${out.stderr ?? ""}` };
    } catch (error) {
      const e = error as { code?: number; stdout?: string; stderr?: string };
      return { code: e.code ?? 1, output: `${e.stdout ?? ""}${e.stderr ?? ""}` };
    }
  }

  it("lists create-school in the usage text", async () => {
    const r = await runScript([]);
    expect(r.code).toBe(1);
    expect(r.output).toContain("create-school <email> <full-name> <school-name> [password]");
  });

  it("exits with usage when create-school arguments are missing", async () => {
    const r = await runScript(["create-school"]);
    expect(r.code).toBe(1);
    expect(r.output).toContain("create-school <email>");
    const r2 = await runScript(["create-school", "only-an-email@example.so"]);
    expect(r2.code).toBe(1);
    expect(r2.output).toContain("create-school <email>");
  });
});
