// @vitest-environment node
/**
 * Phase 18: invitation-only onboarding, without a database.
 * - Creating/listing/revoking invites needs a session: with no session
 *   cookie the functions fail before any database call.
 * - Preview/accept with a missing token, and create with invalid input,
 *   fail before any database call.
 * The database-backed behaviour (create → preview → accept → single-use,
 * roles, school creation, teacher projection) lives in
 * server-integration.test.ts, which runs against real PostgreSQL.
 */
import { describe, expect, it, vi } from "vitest";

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
  postgresAcceptInvite,
  postgresCreateInvite,
  postgresInvitePreview,
  postgresListInvites,
  postgresRevokeInvite,
} from "@/lib/backend.server";

describe("invitations without a session", () => {
  it("creating a school invite needs a signed-in super-admin", async () => {
    await expect(
      postgresCreateInvite({
        data: { email: "a@test.com", role: "school_admin", schoolName: "S" },
      }),
    ).rejects.toThrow(/sign in again/);
  });
  it("creating a staff invite needs a signed-in school admin", async () => {
    await expect(
      postgresCreateInvite({ data: { email: "a@test.com", role: "teacher" } }),
    ).rejects.toThrow(/sign in again/);
  });
  it("listing invites needs a session", async () => {
    await expect(postgresListInvites()).rejects.toThrow(/sign in again/);
  });
  it("revoking an invite needs a session", async () => {
    await expect(postgresRevokeInvite({ data: { id: "x" } })).rejects.toThrow(/sign in again/);
  });
});

describe("invitation input validation without a database", () => {
  it("preview rejects a missing token before any database call", async () => {
    await expect(postgresInvitePreview({ data: { token: "" } })).rejects.toThrow(/invalid/);
  });
  it("accept rejects a missing token before any database call", async () => {
    await expect(
      postgresAcceptInvite({ data: { token: "", fullName: "A", password: "password1" } }),
    ).rejects.toThrow(/Invalid invitation link/);
  });
  it("create rejects a bad email before checking the session", async () => {
    await expect(
      postgresCreateInvite({ data: { email: "not-an-email", role: "teacher" } }),
    ).rejects.toThrow(/valid email/);
  });
  it("create rejects an invalid role before checking the session", async () => {
    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      postgresCreateInvite({ data: { email: "a@test.com", role: "parent" as any } }),
    ).rejects.toThrow(/Invalid invitation role/);
  });
  it("create rejects a school invite without a school name", async () => {
    await expect(
      postgresCreateInvite({ data: { email: "a@test.com", role: "school_admin" } }),
    ).rejects.toThrow(/school's name/);
  });
});
