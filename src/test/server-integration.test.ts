// @vitest-environment node
/**
 * Runs the real server functions against a real PostgreSQL database.
 * Skipped unless TEST_DATABASE_URL is set, e.g.
 *   TEST_DATABASE_URL=postgresql://user:pw@localhost:5432/db npm test
 * Use a database where schema.sql, multi_school.sql and hardening.sql were run, and a
 * role that is NOT a superuser (so row-level security really applies).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createEmptyState } from "@/lib/seed";
import { buildBackupFile, parseBackupFile } from "@/lib/backup";
import type { AppState, Student } from "@/lib/types";

const url = process.env["TEST_DATABASE_URL"];
const jar = new Map<string, string>();
let clientIp = "10.0.0.1";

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
  getCookie: (name: string) => jar.get(name),
  setCookie: (name: string, value: string) => void jar.set(name, value),
  deleteCookie: (name: string) => void jar.delete(name),
  getRequestIP: () => clientIp,
}));

const student = (id: string): Student => ({
  id,
  admissionNo: `S-${id}`,
  fullName: id,
  gender: "Male",
  classId: "c1",
  scholarship: "None",
  sponsorId: null,
  guardianName: "g",
  phone: "",
  address: "a",
  createdAt: "x",
});
const withStudents = (ids: string[], extra: Partial<AppState> = {}): AppState => ({
  ...createEmptyState(),
  students: ids.map(student),
  ...extra,
});

describe.skipIf(!url)("server functions against PostgreSQL", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let api: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let pg: any;
  let schoolId = "";

  // Row-level security is forced, so even test queries must name the school.
  async function asSchool(sql: string, params: unknown[] = []) {
    const client = await pg.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.school_id', $1, true)", [schoolId]);
      const result = await client.query(sql, params);
      await client.query("commit");
      return result;
    } finally {
      client.release();
    }
  }

  beforeAll(async () => {
    process.env["DATABASE_URL"] = url as string;
    process.env["DATABASE_SSL"] = "false";
    // Phase 18: public signup is closed by default — these tests exercise
    // the signup path itself, so open it explicitly for this suite.
    process.env["SIGNUP_ENABLED"] = "true";
    api = await import("@/lib/backend.server");
    // Phase 18.3: the pool is created at server boot in production; in tests
    // it is created here, after DATABASE_URL is set and the module imported.
    await api.initDbPool();
    pg = new (await import("pg")).Pool({ connectionString: url });
    // Start clean: remove anything a previous run left behind.
    // Phase 18: new-school invitations have no school to cascade from,
    // so delete them before their inviter accounts.
    await pg.query(
      "delete from invitations where email like '%@test.com' or invited_by in (select id from app_users where email like '%@test.com')",
    );
    await pg.query(
      "delete from school_applications where school_id in (select id from schools where email like '%@test.com')",
    );
    await pg.query("delete from schools where email like '%@test.com'");
    await pg.query("delete from app_users where email like '%@test.com'");
    await pg.query("delete from auth_attempts");
  });
  afterAll(async () => {
    await pg?.end();
  });

  it("sign-up creates an active school and the owner can sign in immediately", async () => {
    const created = await api.postgresSignUp({
      data: {
        email: "Owner@Test.com",
        password: "password1",
        fullName: "Owner",
        schoolName: "Test School",
      },
    });
    // Email verification was removed (2026-11-22) and signup is now
    // auto-approved (2026-11-22): no verification step and no approval
    // wait any more, so sign-in must succeed right after sign-up.
    // NOTE: sign-in looks the user up by username, not by email — the
    // email here would never match (usernames never contain "@").
    const login = await api.postgresSignIn({
      data: { username: created.username, password: "password1" },
    });
    expect(login.user.user_metadata.school_id).not.toBe("");
    expect(login.user.user_metadata.school_name).toBe("Test School");
    expect(login.user.user_metadata.role).toBe("school_admin");
    await expect(
      api.postgresSignUp({
        data: { email: "owner@test.com", password: "password1", fullName: "x", schoolName: "y" },
      }),
    ).rejects.toThrow(/already exists/);
  });

  it("a platform admin approves the school from the admin functions", async () => {
    const rootCreated = await api.postgresSignUp({
      data: {
        email: "root@test.com",
        password: "password1",
        fullName: "Root",
        schoolName: "Root School",
      },
    });
    await pg.query(
      "update app_users set platform_role = 'super_admin' where email = 'root@test.com'",
    );
    // Root's school is auto-approved at signup, so root signs in with a
    // usable school AND as platform admin. Sign-in takes the username.
    const login = await api.postgresSignIn({
      data: { username: rootCreated.username, password: "password1" },
    });
    expect(login.user.user_metadata.school_id).not.toBe("");
    expect(login.user.user_metadata.school_name).toBe("Root School");
    expect(login.user.user_metadata.platform_role).toBe("super_admin");
    const list = await api.postgresAdminListApplications();
    const mine = list.find((r: { school_name: string }) => r.school_name === "Test School");
    expect(mine.status).toBe("pending");
    schoolId = mine.school_id;
    await api.postgresAdminReviewApplication({ data: { schoolId, decision: "approve" } });
    // A normal user may not use admin functions.
    await api.postgresSignIn({ data: { username: "owner", password: "password1" } });
    await expect(api.postgresAdminListApplications()).rejects.toThrow(/permission/);
  });

  it("creates, saves, and refuses a stale save with a conflict (versioned, under forced RLS)", async () => {
    const first = await api.postgresLoadSchoolData();
    expect(first).toEqual({ state: null, version: 0 });
    expect(
      await api.postgresSaveSchoolData({ data: { state: withStudents(["a"]), baseVersion: 0 } }),
    ).toEqual({ ok: true, version: 1 });
    expect(
      await api.postgresSaveSchoolData({
        data: { state: withStudents(["a", "b"]), baseVersion: 1 },
      }),
    ).toEqual({ ok: true, version: 2 });
    // Another device still on version 1 tries to save: must not overwrite.
    const stale = await api.postgresSaveSchoolData({
      data: { state: withStudents(["a", "zzz"]), baseVersion: 1 },
    });
    expect(stale.ok).toBe(false);
    expect(stale.conflict).toBe(true);
    expect(stale.version).toBe(2);
    expect(stale.state.students.map((s: Student) => s.id)).toEqual(["a", "b"]);
    const loaded = await api.postgresLoadSchoolData();
    expect(loaded.version).toBe(2);
  });

  it("rejects malformed data and writes backups and audit entries", async () => {
    await expect(
      api.postgresSaveSchoolData({ data: { state: { nope: true }, baseVersion: 2 } }),
    ).rejects.toThrow(/Invalid/);
    const backups = await asSchool(
      "select count(*)::int n from school_workspace_backups where school_id = $1",
      [schoolId],
    );
    expect(backups.rows[0].n).toBeGreaterThanOrEqual(1);
    const audit = await asSchool(
      "select action from school_audit_log where school_id = $1 order by id",
      [schoolId],
    );
    expect(audit.rows.map((r: { action: string }) => r.action)).toEqual(
      expect.arrayContaining(["school.approved", "workspace.create", "workspace.save"]),
    );
  });

  it("row-level security hides school data unless the school is named", async () => {
    const hidden = await pg.query("select count(*)::int n from school_workspace_data");
    expect(hidden.rows[0].n).toBe(0);
    const visible = await asSchool("select count(*)::int n from school_workspace_data");
    expect(visible.rows[0].n).toBe(1);
  });

  it("takes a backup before a large deletion", async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `x${i}`);
    let v = (await api.postgresLoadSchoolData()).version;
    await api.postgresSaveSchoolData({ data: { state: withStudents(ids), baseVersion: v } });
    v += 1;
    await api.postgresSaveSchoolData({ data: { state: withStudents([]), baseVersion: v } });
    const r = await asSchool(
      "select reason from school_workspace_backups where school_id = $1 and reason = 'before-large-deletion'",
      [schoolId],
    );
    expect(r.rowCount).toBeGreaterThanOrEqual(1);
  });

  it("enforces roles on the server", async () => {
    await pg.query("update school_memberships set role = 'cashier' where school_id = $1", [
      schoolId,
    ]);
    const { version } = await api.postgresLoadSchoolData();
    // A cashier may not change students: the server keeps its stored copy and ignores the edit.
    const attempt = await api.postgresSaveSchoolData({
      data: { state: withStudents(["hacked"]), baseVersion: version },
    });
    expect(attempt.ok).toBe(true);
    const stored = await asSchool(
      "select app_state->'students' as s from school_workspace_data where school_id = $1",
      [schoolId],
    );
    expect(JSON.stringify(stored.rows[0].s ?? [])).not.toContain("hacked");
    const reloaded = await api.postgresLoadSchoolData();
    const ok = await api.postgresSaveSchoolData({
      data: {
        state: { ...createEmptyState(), counters: { INV: 1 } },
        baseVersion: reloaded.version,
      },
    });
    expect(ok.ok).toBe(true);
    await pg.query("update school_memberships set role = 'parent' where school_id = $1", [
      schoolId,
    ]);
    // A parent loads only their linked students (none here), not the whole
    // workspace: role enforcement is a projection, not a refusal to load.
    const parentLoad = await api.postgresLoadSchoolData();
    expect(parentLoad.state?.students).toEqual([]);
    expect(parentLoad.state?.invoices).toEqual([]);
    await pg.query("update school_memberships set role = 'school_admin' where school_id = $1", [
      schoolId,
    ]);
  });

  it("changes password and signs out other devices", async () => {
    await expect(
      api.postgresChangePassword({
        data: { currentPassword: "wrong", newPassword: "newpassword1" },
      }),
    ).rejects.toThrow(/not correct/);
    await api.postgresChangePassword({
      data: { currentPassword: "password1", newPassword: "newpassword1" },
    });
    await expect(
      api.postgresSignIn({ data: { username: "owner", password: "password1" } }),
    ).rejects.toThrow(/Incorrect/);
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
  });

  it("rate-limits repeated wrong passwords", async () => {
    clientIp = "10.9.9.9";
    for (let i = 0; i < 8; i++) {
      await expect(
        api.postgresSignIn({ data: { username: "victim", password: "x" } }),
      ).rejects.toThrow(/Incorrect/);
    }
    await expect(
      api.postgresSignIn({ data: { username: "victim", password: "x" } }),
    ).rejects.toThrow(/Too many attempts/);
  });

  it("sessions end on sign-out", async () => {
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    await api.postgresSignOut();
    await expect(api.postgresLoadSchoolData()).rejects.toThrow(/sign in again/);
  });

  it("invites a cashier by link: preview, accept as a new account, and signs them in", async () => {
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    const created = await api.postgresCreateInvitation({
      data: { email: "invitee@test.com", role: "cashier" },
    });
    expect(created.success).toBe(true);
    expect(created.invitationUrl).toContain("/accept-invitation?token=");
    expect(created.emailSent).toBe(false); // no Resend key in the test env
    await api.postgresSignOut();
    const token = new URL(created.invitationUrl).searchParams.get("token") ?? "";
    expect(token.length).toBeGreaterThan(10);
    const preview = await api.postgresInvitationPreview({ data: { token } });
    expect(preview.email).toBe("invitee@test.com");
    expect(preview.role).toBe("cashier");
    expect(preview.schoolName).toBe("Test School");
    const accepted = await api.postgresAcceptInvitation({
      data: { token, fullName: "Invitee Person", password: "password1" },
    });
    expect(accepted.success).toBe(true);
    expect(accepted.signedIn).toBe(true);
    const member = await asSchool(
      "select role, status from school_memberships m join app_users u on u.id = m.user_id where m.school_id = $1 and u.email = $2",
      [schoolId, "invitee@test.com"],
    );
    expect(member.rows[0]).toEqual({ role: "cashier", status: "active" });
    const invite = await asSchool(
      "select accepted_at from school_invitations where school_id = $1 and email = $2",
      [schoolId, "invitee@test.com"],
    );
    expect(invite.rows[0].accepted_at).not.toBeNull();
    // The new account is signed in and can load the school workspace.
    const loaded = await api.postgresLoadSchoolData();
    expect(loaded.version).toBeGreaterThanOrEqual(2);
    // A used invitation no longer previews.
    await expect(api.postgresInvitationPreview({ data: { token } })).rejects.toThrow(
      /expired|already used/,
    );
  });

  it("refuses an invitation opened while signed in as a different account", async () => {
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    const created = await api.postgresCreateInvitation({
      data: { email: "other@test.com", role: "cashier" },
    });
    const token = new URL(created.invitationUrl).searchParams.get("token") ?? "";
    await expect(
      api.postgresAcceptInvitation({
        data: { token, fullName: "Wrong Person", password: "password1" },
      }),
    ).rejects.toThrow(/Sign in using other@test\.com/);
    // The invitation is still unused after the refused attempt.
    const preview = await api.postgresInvitationPreview({ data: { token } });
    expect(preview.email).toBe("other@test.com");
    await api.postgresSignOut();
  });

  it("resends an invitation with a fresh link and cancels it", async () => {
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    const created = await api.postgresCreateInvitation({
      data: { email: "resend@test.com", role: "cashier" },
    });
    const list = await api.postgresListInvitations();
    const row = list.find((r: { email: string }) => r.email === "resend@test.com");
    expect(row).toBeDefined();
    const oldToken = new URL(created.invitationUrl).searchParams.get("token") ?? "";
    const resent = await api.postgresResendInvitation({ data: { id: row.id } });
    expect(resent.success).toBe(true);
    expect(resent.invitationUrl).toContain("/accept-invitation?token=");
    expect(resent.invitationUrl).not.toBe(created.invitationUrl);
    // The old link stops working; the new one previews.
    await expect(api.postgresInvitationPreview({ data: { token: oldToken } })).rejects.toThrow(
      /expired|already used/,
    );
    const newToken = new URL(resent.invitationUrl).searchParams.get("token") ?? "";
    const preview = await api.postgresInvitationPreview({ data: { token: newToken } });
    expect(preview.email).toBe("resend@test.com");
    await api.postgresRevokeInvitation({ data: { id: row.id } });
    await expect(api.postgresInvitationPreview({ data: { token: newToken } })).rejects.toThrow(
      /expired|already used/,
    );
    await api.postgresSignOut();
  });

  it("lets the super admin invite a school admin, who then manages only that school", async () => {
    // A school admin may not invite another school admin.
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    await expect(
      api.postgresCreateSchoolAdminInvitation({
        data: { schoolId, email: "admin2@test.com" },
      }),
    ).rejects.toThrow(/platform administration/);
    await api.postgresSignOut();
    // The platform super admin can.
    await api.postgresSignIn({ data: { username: "root", password: "password1" } });
    const created = await api.postgresCreateSchoolAdminInvitation({
      data: { schoolId, email: "admin2@test.com" },
    });
    expect(created.success).toBe(true);
    expect(created.invitationUrl).toContain("/accept-invitation?token=");
    await api.postgresSignOut();
    const token = new URL(created.invitationUrl).searchParams.get("token") ?? "";
    const preview = await api.postgresInvitationPreview({ data: { token } });
    expect(preview.role).toBe("school_admin");
    expect(preview.schoolName).toBe("Test School");
    const accepted = await api.postgresAcceptInvitation({
      data: { token, fullName: "Second Admin", password: "password1" },
    });
    expect(accepted.success).toBe(true);
    expect(accepted.signedIn).toBe(true);
    const member = await asSchool(
      "select role, status from school_memberships m join app_users u on u.id = m.user_id where m.school_id = $1 and u.email = $2",
      [schoolId, "admin2@test.com"],
    );
    expect(member.rows[0]).toEqual({ role: "school_admin", status: "active" });
    // The new school admin can manage invitations for their school.
    const rows = await api.postgresListInvitations();
    expect(rows.some((r: { email: string }) => r.email === "invitee@test.com")).toBe(true);
    await api.postgresSignOut();
  });

  // Phase 18: the raw token is the last path segment of the link.
  const inviteToken = (url: string) => url.split("/invite/")[1] ?? "";

  it("Phase 18: a super-admin invites a new school by link; accept creates the school, single-use only", async () => {
    // A school admin may not invite a new school.
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    await expect(
      api.postgresCreateInvite({
        data: { email: "newschool@test.com", role: "school_admin", schoolName: "New School" },
      }),
    ).rejects.toThrow(/permission/);
    await api.postgresSignOut();
    // The platform super-admin can.
    await api.postgresSignIn({ data: { username: "root", password: "password1" } });
    const created = await api.postgresCreateInvite({
      data: { email: "newschool@test.com", role: "school_admin", schoolName: "New School" },
    });
    expect(created.success).toBe(true);
    expect(created.invitationUrl).toMatch(/^http:\/\/localhost:5173\/invite\/[0-9a-f]{64}$/);
    const token = inviteToken(created.invitationUrl);
    // Only the hash is stored — the raw token never appears in the database.
    const stored = await pg.query(
      "select token_hash, school_id, school_name from invitations where email = $1",
      ["newschool@test.com"],
    );
    expect(stored.rows[0].school_id).toBeNull();
    expect(stored.rows[0].school_name).toBe("New School");
    expect(stored.rows[0].token_hash).not.toBe(token);
    expect(stored.rows[0].token_hash).toHaveLength(64);
    // A second pending invite for the same email + school is refused.
    await expect(
      api.postgresCreateInvite({
        data: { email: "newschool@test.com", role: "school_admin", schoolName: "New School" },
      }),
    ).rejects.toThrow(/already has a pending invitation/);
    await api.postgresSignOut();
    // Preview works before accept.
    const preview = await api.postgresInvitePreview({ data: { token } });
    expect(preview.email).toBe("newschool@test.com");
    expect(preview.role).toBe("school_admin");
    expect(preview.schoolName).toBe("New School");
    expect(preview.isNewSchool).toBe(true);
    // Accept creates the school (active) + admin user + membership.
    const accepted = await api.postgresAcceptInvite({
      data: { token, fullName: "New Admin", password: "password1" },
    });
    expect(accepted.success).toBe(true);
    expect(accepted.username).toBe("newschool");
    expect(accepted.role).toBe("school_admin");
    const school = await pg.query(
      "select s.id, s.status from schools s join school_memberships m on m.school_id = s.id join app_users u on u.id = m.user_id where u.email = $1",
      ["newschool@test.com"],
    );
    expect(school.rows[0].status).toBe("active");
    const sub = await pg.query(
      "select plan, status from school_subscriptions where school_id = $1",
      [school.rows[0].id],
    );
    expect(sub.rows[0]).toEqual({ plan: "trial", status: "trial" });
    // Single-use: the same link is dead now.
    await expect(api.postgresInvitePreview({ data: { token } })).rejects.toThrow(
      /expired|already used/,
    );
    await expect(
      api.postgresAcceptInvite({ data: { token, fullName: "Again", password: "password1" } }),
    ).rejects.toThrow(/invalid, expired, or already used/);
    // The new admin signs in with their username.
    const login = await api.postgresSignIn({
      data: { username: "newschool", password: "password1" },
    });
    expect(login.user.user_metadata.school_name).toBe("New School");
    expect(login.user.user_metadata.role).toBe("school_admin");
    await api.postgresSignOut();
  });

  it("Phase 18: a school admin invites a teacher; the teacher sees no finance data", async () => {
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    // Put real finance data in the school first, so the projection has
    // something to hide.
    const { version } = await api.postgresLoadSchoolData();
    const invoice = {
      id: "inv-t1",
      number: "INV-0001",
      studentId: "t1",
      address: "",
      reference: "",
      location: "",
      date: "2026-11-27",
      requiredDate: "2026-11-27",
      lines: [
        {
          id: "l1",
          serviceId: null,
          description: "Lacag Bille",
          unit: "month",
          quantity: 1,
          unitPrice: 12,
          taxPct: 0,
        },
      ],
      discount: 0,
      batchId: null,
      createdAt: "2026-11-27",
    };
    const payment = {
      id: "pay-t1",
      number: "PAY-0001",
      invoiceId: "inv-t1",
      amount: 12,
      method: "Cash" as const,
      date: "2026-11-27",
      reference: "",
      note: "",
      createdAt: "2026-11-27",
    };
    const saved = await api.postgresSaveSchoolData({
      data: {
        state: withStudents(["t1"], { invoices: [invoice], payments: [payment] }),
        baseVersion: version,
      },
    });
    expect(saved.ok).toBe(true);
    // The school admin invites a teacher.
    const teacherInvite = await api.postgresCreateInvite({
      data: { email: "teacher1@test.com", role: "teacher" },
    });
    expect(teacherInvite.success).toBe(true);
    expect(teacherInvite.invitationUrl).toMatch(/\/invite\/[0-9a-f]{64}$/);
    // A second pending invite for the same email + role is refused.
    await expect(
      api.postgresCreateInvite({ data: { email: "teacher1@test.com", role: "teacher" } }),
    ).rejects.toThrow(/already has a pending invitation/);
    await api.postgresSignOut();
    const token = inviteToken(teacherInvite.invitationUrl);
    const preview = await api.postgresInvitePreview({ data: { token } });
    expect(preview.role).toBe("teacher");
    expect(preview.schoolName).toBe("Test School");
    expect(preview.isNewSchool).toBe(false);
    const accepted = await api.postgresAcceptInvite({
      data: { token, fullName: "Teacher One", password: "password1" },
    });
    expect(accepted.success).toBe(true);
    expect(accepted.username).toBe("teacher1");
    const member = await asSchool(
      "select role, status from school_memberships m join app_users u on u.id = m.user_id where m.school_id = $1 and u.email = $2",
      [schoolId, "teacher1@test.com"],
    );
    expect(member.rows[0]).toEqual({ role: "teacher", status: "active" });
    // The teacher signs in and loads the workspace: no finance data, no
    // students (no classes linked), even though the school has them.
    const login = await api.postgresSignIn({
      data: { username: "teacher1", password: "password1" },
    });
    expect(login.user.user_metadata.role).toBe("teacher");
    // A teacher may not invite anyone.
    await expect(
      api.postgresCreateInvite({ data: { email: "other@test.com", role: "cashier" } }),
    ).rejects.toThrow(/permission/);
    const loaded = await api.postgresLoadSchoolData();
    expect(loaded.state?.invoices).toEqual([]);
    expect(loaded.state?.payments).toEqual([]);
    expect(loaded.state?.students).toEqual([]);
    // A teacher cannot delete finance data through a direct save either:
    // the server keeps its stored copy and ignores the edit.
    const attempt = await api.postgresSaveSchoolData({
      data: {
        state: withStudents(["t1"], { invoices: [], payments: [] }),
        baseVersion: loaded.version,
      },
    });
    expect(attempt.ok).toBe(true);
    const stored = await asSchool(
      "select app_state->'invoices' as inv from school_workspace_data where school_id = $1",
      [schoolId],
    );
    expect(JSON.stringify(stored.rows[0].inv ?? [])).toContain("INV-0001");
    await api.postgresSignOut();
  });

  it("Phase 18: expired and cancelled invitations are dead, and a cancelled one can be re-created", async () => {
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    const expired = await api.postgresCreateInvite({
      data: { email: "expired@test.com", role: "cashier" },
    });
    const expiredToken = inviteToken(expired.invitationUrl);
    await pg.query(
      "update invitations set expires_at = now() - interval '1 day' where email = $1",
      ["expired@test.com"],
    );
    await expect(api.postgresInvitePreview({ data: { token: expiredToken } })).rejects.toThrow(
      /expired|already used/,
    );
    await expect(
      api.postgresAcceptInvite({
        data: { token: expiredToken, fullName: "Expired", password: "password1" },
      }),
    ).rejects.toThrow(/invalid, expired, or already used/);
    // Cancel a pending invite: the link dies, and a fresh one can be made.
    const toCancel = await api.postgresCreateInvite({
      data: { email: "cancelled@test.com", role: "cashier" },
    });
    const cancelledToken = inviteToken(toCancel.invitationUrl);
    const listed = await api.postgresListInvites();
    const row = listed.find((r: { email: string }) => r.email === "cancelled@test.com");
    expect(row).toBeDefined();
    await api.postgresRevokeInvite({ data: { id: row.id } });
    await expect(api.postgresInvitePreview({ data: { token: cancelledToken } })).rejects.toThrow(
      /expired|already used/,
    );
    const recreated = await api.postgresCreateInvite({
      data: { email: "cancelled@test.com", role: "cashier" },
    });
    expect(recreated.success).toBe(true);
    await api.postgresSignOut();
  });

  it("Phase 18: public signup stays closed unless SIGNUP_ENABLED is set", async () => {
    const saved = process.env["SIGNUP_ENABLED"];
    try {
      delete process.env["SIGNUP_ENABLED"];
      await expect(
        api.postgresSignUp({
          data: {
            email: "closed@test.com",
            password: "password1",
            fullName: "Closed",
            schoolName: "Closed School",
          },
        }),
      ).rejects.toThrow(/Registration is closed/);
      process.env["SIGNUP_ENABLED"] = "true";
      const created = await api.postgresSignUp({
        data: {
          email: "closed@test.com",
          password: "password1",
          fullName: "Closed",
          schoolName: "Closed School",
        },
      });
      expect(created.username).toBe("closed");
    } finally {
      if (saved === undefined) delete process.env["SIGNUP_ENABLED"];
      else process.env["SIGNUP_ENABLED"] = saved;
    }
    await api.postgresSignOut();
  });

  it("backs up, lists, downloads and restores the workspace (Phase 14)", async () => {
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    const v0 = (await api.postgresLoadSchoolData()).version;
    await api.postgresSaveSchoolData({
      data: { state: withStudents(["bk-a", "bk-b"]), baseVersion: v0 },
    });
    const created = await api.postgresCreateBackup();
    expect(created.reason).toBe("manual");
    expect(created.version).toBe(v0 + 1);
    const listed = await api.postgresListBackups();
    expect(listed.some((r: { id: string }) => r.id === created.id)).toBe(true);
    // Download gives a valid backup file for this school.
    const downloaded = await api.postgresDownloadBackup({ data: { id: created.id } });
    expect(downloaded.mime).toBe("application/json");
    expect(downloaded.name).toMatch(/^maamultech-backup-.*\.json$/);
    const parsed = JSON.parse(Buffer.from(downloaded.data, "base64").toString("utf-8"));
    expect(parseBackupFile(parsed, schoolId).students.map((s: Student) => s.id)).toEqual([
      "bk-a",
      "bk-b",
    ]);
    // Change the workspace, then restore the backup.
    await api.postgresSaveSchoolData({
      data: { state: withStudents(["bk-c"]), baseVersion: v0 + 1 },
    });
    const restored = await api.postgresRestoreBackup({ data: { id: created.id } });
    expect(restored).toEqual({ ok: true, version: v0 + 3 });
    const loaded = await api.postgresLoadSchoolData();
    expect(loaded.version).toBe(v0 + 3);
    expect(loaded.state.students.map((s: Student) => s.id)).toEqual(["bk-a", "bk-b"]);
    // The restore took a safety backup of the pre-restore data first.
    const safety = await asSchool(
      "select count(*)::int n from school_workspace_backups where school_id = $1 and reason = 'before-restore'",
      [schoolId],
    );
    expect(safety.rows[0].n).toBeGreaterThanOrEqual(1);
    const audit = await asSchool(
      "select action from school_audit_log where school_id = $1 and action = 'workspace.restore'",
      [schoolId],
    );
    expect(audit.rowCount).toBeGreaterThanOrEqual(1);
    // Restoring the same backup again still works (the safety backup is fresh each time).
    await api.postgresRestoreBackup({ data: { id: created.id } });
    await api.postgresSignOut();
  });

  it("Phase 18.1: the automatic hourly backup worker writes a periodic backup", async () => {
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    // Start from no backups for this school, so the tick must write one.
    await asSchool("delete from school_workspace_backups where school_id = $1", [schoolId]);
    await api.backupWorkerTick();
    const listed = await api.postgresListBackups();
    const periodic = listed.filter((r: { reason: string }) => r.reason === "periodic");
    expect(periodic.length).toBe(1);
    // A second tick within the hour writes nothing new.
    await api.backupWorkerTick();
    const again = await api.postgresListBackups();
    expect(again.filter((r: { reason: string }) => r.reason === "periodic").length).toBe(1);
    // The other school got its own periodic backup too, but it is not listed here.
    await api.postgresSignOut();
    await api.postgresSignIn({ data: { username: "root", password: "password1" } });
    const theirs = await api.postgresListBackups();
    expect(theirs.some((r: { id: string }) => r.id === periodic[0].id)).toBe(false);
    await api.postgresSignOut();
  });

  it("a different school cannot see or restore another school's backup", async () => {
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    const mine = await api.postgresCreateBackup();
    await api.postgresSignOut();
    // Root is the admin of a different school (Root School).
    await api.postgresSignIn({ data: { username: "root", password: "password1" } });
    const theirs = await api.postgresListBackups();
    expect(theirs.some((r: { id: string }) => r.id === mine.id)).toBe(false);
    await expect(api.postgresRestoreBackup({ data: { id: mine.id } })).rejects.toThrow(
      /Backup not found/,
    );
    await expect(api.postgresDownloadBackup({ data: { id: mine.id } })).rejects.toThrow(
      /Backup not found/,
    );
    // A downloaded file from the other school is refused on restore too.
    const foreign = buildBackupFile({
      id: mine.id,
      schoolId,
      version: mine.version,
      reason: mine.reason,
      createdAt: mine.createdAt,
      appState: withStudents(["bk-a", "bk-b"]),
    });
    await expect(
      api.postgresRestoreBackupFile({ data: { file: JSON.stringify(foreign) } }),
    ).rejects.toThrow(/different school/);
    await api.postgresSignOut();
  });

  it("a corrupt backup file changes nothing, and a non-admin cannot use backups", async () => {
    await api.postgresSignIn({ data: { username: "owner", password: "newpassword1" } });
    const before = await api.postgresLoadSchoolData();
    await expect(
      api.postgresRestoreBackupFile({ data: { file: "{not json" } }),
    ).rejects.toThrow(/not valid/);
    await expect(
      api.postgresRestoreBackupFile({ data: { file: JSON.stringify({ format: "nope" }) } }),
    ).rejects.toThrow(/not valid/);
    const after = await api.postgresLoadSchoolData();
    expect(after).toEqual(before);
    await api.postgresSignOut();
    // A cashier may not list, create or restore backups.
    await api.postgresSignIn({ data: { username: "invitee", password: "password1" } });
    await expect(api.postgresListBackups()).rejects.toThrow(/Only the school administrator/);
    await expect(api.postgresCreateBackup()).rejects.toThrow(/Only the school administrator/);
    await expect(api.postgresRestoreBackup({ data: { id: "1" } })).rejects.toThrow(
      /Only the school administrator/,
    );
    await api.postgresSignOut();
  });

  it("Phase 27: super admin deletes a school only with its exact name typed", async () => {
    const created = await api.postgresSignUp({
      data: {
        email: "throwaway@test.com",
        password: "password1",
        fullName: "Throwaway",
        schoolName: "Throwaway School",
      },
    });
    const login = await api.postgresSignIn({
      data: { username: created.username, password: "password1" },
    });
    const throwawayId = login.user.user_metadata.school_id;
    expect(throwawayId).not.toBe("");
    // A school admin (not super admin) may not delete any school.
    await expect(
      api.postgresAdminDeleteSchool({
        data: { schoolId: throwawayId, confirmName: "Throwaway School" },
      }),
    ).rejects.toThrow(/permission/);
    await api.postgresSignOut();
    await api.postgresSignIn({ data: { username: "root", password: "password1" } });
    // Wrong name typed: nothing is deleted.
    await expect(
      api.postgresAdminDeleteSchool({ data: { schoolId: throwawayId, confirmName: "Test School" } }),
    ).rejects.toThrow(/exactly/);
    const before = await api.postgresAdminListSchools();
    expect(before.some((r: { id: string }) => r.id === throwawayId)).toBe(true);
    // Exact name: the school and its memberships/workspace are gone,
    // other schools are untouched.
    const result = await api.postgresAdminDeleteSchool({
      data: { schoolId: throwawayId, confirmName: "Throwaway School" },
    });
    expect(result.deletedName).toBe("Throwaway School");
    const after = await api.postgresAdminListSchools();
    expect(after.some((r: { id: string }) => r.id === throwawayId)).toBe(false);
    expect(after.some((r: { name: string }) => r.name === "Test School")).toBe(true);
    const members = await pg.query(
      "select count(*)::int n from school_memberships where school_id = $1",
      [throwawayId],
    );
    expect(members.rows[0].n).toBe(0);
    await api.postgresSignOut();
  });
});
