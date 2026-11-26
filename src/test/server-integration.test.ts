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
    api = await import("@/lib/backend.server");
    pg = new (await import("pg")).Pool({ connectionString: url });
    // Start clean: remove anything a previous run left behind.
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
});
