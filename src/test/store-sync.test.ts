import { beforeEach, describe, expect, it, vi } from "vitest";

import { createEmptyState } from "@/lib/seed";
import type { AppState, Student } from "@/lib/types";

// A tiny fake "server" so the real store logic can be exercised without a database.
const server = {
  state: null as AppState | null,
  version: 0,
  failLoad: null as Error | null,
  failSave: null as Error | null,
  saves: 0,
};
const authUser = {
  id: "u1",
  email: "a@b.c",
  user_metadata: { school_id: "sch1", school_name: "S", role: "school_admin", full_name: "Admin" },
};
// Phase 29: what the server says the cookie session is, for refreshSession.
const serverSession = { user: authUser as typeof authUser };

vi.mock("sonner", () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/backend", () => ({
  backendConfigured: true,
  createAccount: vi.fn(),
  getAuthSession: () => {
    const raw = window.localStorage.getItem("saafi-postgres-user-v1");
    return raw ? JSON.parse(raw) : null;
  },
  forgetAuthSession: () => window.localStorage.removeItem("saafi-postgres-user-v1"),
  loginAccount: vi.fn(async () => {
    const session = { user: authUser };
    window.localStorage.setItem("saafi-postgres-user-v1", JSON.stringify(session));
    return session;
  }),
  logoutAccount: vi.fn(async () => window.localStorage.removeItem("saafi-postgres-user-v1")),
  refreshAuthSession: vi.fn(async () => {
    window.localStorage.setItem("saafi-postgres-user-v1", JSON.stringify(serverSession));
    return serverSession;
  }),
  loadSchoolData: vi.fn(async () => {
    if (server.failLoad) throw server.failLoad;
    return { state: server.state, version: server.version };
  }),
  saveSchoolData: vi.fn(async (state: AppState, baseVersion: number) => {
    if (server.failSave) throw server.failSave;
    server.saves++;
    if (baseVersion !== server.version)
      return {
        ok: false as const,
        conflict: true as const,
        state: server.state,
        version: server.version,
      };
    server.state = structuredClone(state);
    server.version += 1;
    return { ok: true as const, version: server.version };
  }),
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

async function freshStore() {
  vi.resetModules();
  return import("@/lib/store");
}

beforeEach(() => {
  window.localStorage.clear();
  server.state = null;
  server.version = 0;
  server.failLoad = null;
  server.failSave = null;
  server.saves = 0;
  serverSession.user = authUser;
});

describe("store sync", () => {
  it("signOut no longer throws (the old DATA_KEY ReferenceError) and clears the school data", async () => {
    server.state = { ...createEmptyState(), students: [student("a")] };
    server.version = 1;
    const store = await freshStore();
    await store.signIn("a@b.c", "password1");
    expect(store.getState().students).toHaveLength(1);
    const result = await store.signOut();
    expect(result).toEqual({ ok: true, unsaved: false });
    expect(store.getState().students).toHaveLength(0);
    expect(window.localStorage.getItem("saafi-postgres-user-v1")).toBeNull();
  });

  it("saves a change with the version it was based on", async () => {
    server.state = createEmptyState();
    server.version = 1;
    const store = await freshStore();
    await store.signIn("a@b.c", "password1");
    store.update((s) => ({ ...s, students: [student("x")] }));
    await store.syncNow();
    expect(server.version).toBe(2);
    expect(server.state?.students).toHaveLength(1);
    expect(store.hasUnsavedChanges()).toBe(false);
  });

  it("merges instead of overwriting when another device saved first", async () => {
    server.state = createEmptyState();
    server.version = 1;
    const store = await freshStore();
    await store.signIn("a@b.c", "password1");
    // Another device adds student "other" and saves.
    server.state = { ...createEmptyState(), students: [student("other")] };
    server.version = 2;
    // This device adds "mine" without knowing.
    store.update((s) => ({ ...s, students: [student("mine")] }));
    await store.syncNow();
    expect(server.state?.students.map((s) => s.id).sort()).toEqual(["mine", "other"]);
    expect(
      store
        .getState()
        .students.map((s) => s.id)
        .sort(),
    ).toEqual(["mine", "other"]);
    expect(store.hasUnsavedChanges()).toBe(false);
  });

  it("a failed save is reported and the change is kept, not thrown away", async () => {
    server.state = createEmptyState();
    server.version = 1;
    const store = await freshStore();
    await store.signIn("a@b.c", "password1");
    server.failSave = new Error("connection reset");
    store.update((s) => ({ ...s, students: [student("kept")] }));
    await store.syncNow();
    expect(store.hasUnsavedChanges()).toBe(true);
    expect(store.getState().students).toHaveLength(1);
    // The server is back: the next sync saves it.
    server.failSave = null;
    await store.syncNow();
    expect(server.state?.students).toHaveLength(1);
    expect(store.hasUnsavedChanges()).toBe(false);
  });

  it("a network error while loading does not log out or wipe local changes", async () => {
    server.state = createEmptyState();
    server.version = 1;
    let store = await freshStore();
    await store.signIn("a@b.c", "password1");
    server.failSave = new Error("offline");
    store.update((s) => ({ ...s, students: [student("offline-edit")] }));
    await store.syncNow(); // fails, stays unsaved
    // The page is reloaded while the network is still bad.
    server.failLoad = new Error("offline");
    store = await freshStore();
    expect(store.getState().students.map((s) => s.id)).toEqual(["offline-edit"]);
    await store.syncNow();
    expect(window.localStorage.getItem("saafi-postgres-user-v1")).not.toBeNull(); // still signed in
    expect(store.getState().students.map((s) => s.id)).toEqual(["offline-edit"]);
  });

  it("after reload, unsaved local edits are merged with the server copy, not overwritten", async () => {
    server.state = createEmptyState();
    server.version = 1;
    let store = await freshStore();
    await store.signIn("a@b.c", "password1");
    server.failSave = new Error("offline");
    store.update((s) => ({ ...s, students: [student("local")] }));
    await store.syncNow();
    server.failSave = null;
    server.state = { ...createEmptyState(), students: [student("remote")] };
    server.version = 2;
    store = await freshStore(); // reload
    await store.syncNow();
    expect(server.state?.students.map((s) => s.id).sort()).toEqual(["local", "remote"]);
  });

  it("signOut refuses to discard unsaved changes unless forced", async () => {
    server.state = createEmptyState();
    server.version = 1;
    const store = await freshStore();
    await store.signIn("a@b.c", "password1");
    server.failSave = new Error("offline");
    store.update((s) => ({ ...s, students: [student("precious")] }));
    const blocked = await store.signOut();
    expect(blocked).toEqual({ ok: false, unsaved: true });
    expect(window.localStorage.getItem("saafi-postgres-user-v1")).not.toBeNull();
    const forced = await store.signOut({ force: true });
    expect(forced.ok).toBe(true);
  });

  it("an expired session keeps the unsaved data on the device", async () => {
    server.state = createEmptyState();
    server.version = 1;
    const store = await freshStore();
    await store.signIn("a@b.c", "password1");
    server.failSave = new Error("Your session has expired. Please sign in again.");
    store.update((s) => ({ ...s, students: [student("keep")] }));
    await store.syncNow();
    expect(window.localStorage.getItem("saafi-postgres-user-v1")).toBeNull(); // logged out
    expect(window.localStorage.getItem("saafi-sms-data-v2:sch1:u1:school_admin")).toContain("keep"); // data kept
    expect(window.localStorage.getItem("saafi-sms-dirty-v1:sch1:u1:school_admin")).toBe("1");
  });

  it("refreshSession replaces a stale admin session with the server's teacher role and clears the admin cache (Phase 29)", async () => {
    server.state = { ...createEmptyState(), students: [student("a")] };
    server.version = 1;
    const store = await freshStore();
    await store.signIn("a@b.c", "password1");
    expect(store.getState().students).toHaveLength(1);
    expect(
      window.localStorage.getItem("saafi-sms-data-v2:sch1:u1:school_admin"),
    ).not.toBeNull();

    // The cookie session actually belongs to a teacher now (previous admin
    // left their localStorage session on this browser).
    serverSession.user = {
      id: "u2",
      email: "t@b.c",
      user_metadata: {
        school_id: "sch1",
        school_name: "S",
        role: "teacher",
        full_name: "Teacher",
      },
    } as typeof authUser;
    const refreshed = await store.refreshSession();
    expect(refreshed?.role).toBe("teacher");
    expect(refreshed?.userId).toBe("u2");
    // Admin's cached workspace is gone; nothing of it paints for the teacher.
    expect(window.localStorage.getItem("saafi-sms-data-v2:sch1:u1:school_admin")).toBeNull();
    expect(window.localStorage.getItem("saafi-sms-data-v2:sch1")).toBeNull();
    expect(store.getState().students).toHaveLength(0);
  });
});
