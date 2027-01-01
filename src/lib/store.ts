/**
 * School data store — PostgreSQL-backed accounts and school data.
 *
 * How saving works
 *  - Every change is applied locally at once, cached in localStorage and marked
 *    "unsaved" until the server confirms it.
 *  - Saves name the server version they were based on. If another device saved in
 *    the meantime the server refuses to overwrite; this device then merges its
 *    changes into the newer copy (see ./sync) and saves again.
 *  - A failed save is never silent: the status badge shows it, it is retried, and
 *    nothing is thrown away. Local data is only ever replaced by the server copy
 *    when there are no unsaved local changes.
 */
import { useSyncExternalStore } from "react";
import { toast } from "sonner";

import {
  backendConfigured,
  createAccount,
  forgetAuthSession,
  getAuthSession,
  loadSchoolData,
  loginAccount,
  logoutAccount,
  refreshAuthSession,
  saveSchoolData,
  type AuthSession,
} from "./backend";
import { isAuthError, isForbiddenError } from "./errors";
import { createEmptyState } from "./seed";
import { mergeStates } from "./sync";
import type { AppState } from "./types";

const DATA_KEY_PREFIX = "saafi-sms-data-v2:";
const BASE_KEY_PREFIX = "saafi-sms-base-v1:";
const DIRTY_KEY_PREFIX = "saafi-sms-dirty-v1:";
const POSTGRES_SESSION_KEY = "saafi-postgres-user-v1";
const SAVE_DEBOUNCE_MS = 500;
const POLL_MS = 30_000;

export interface Session {
  username: string;
  userId: string;
  email: string;
  schoolId: string;
  schoolName: string;
  role: string;
  platformRole: string;
  /** Phase 33: "school" | "madrasa" (server truth, refreshed on load). */
  orgType: string;
}

export type SyncStatus = "saved" | "saving" | "unsaved" | "error";
export interface SyncInfo {
  status: SyncStatus;
  /** Human-readable reason when status is "error". */
  message: string;
  lastSyncedAt: number | null;
  /** True when the server refused the change because of the person's role. */
  forbidden: boolean;
}

let cache: AppState | null = null;
let serverSnapshot: AppState | null = null;
let sessionCache: Session | null | undefined;
/** The last copy known to match the server, and the server version it had. */
let base: { state: AppState; version: number } | null = null;
let dirty = false;
let syncing = false;
let resyncRequested = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryDelay = 0;
let info: SyncInfo = { status: "saved", message: "", lastSyncedAt: null, forbidden: false };
let storageListening = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}
function setInfo(patch: Partial<SyncInfo>) {
  info = { ...info, ...patch };
  emit();
}

/* ------------------------------ local storage ------------------------------ */

function lsGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function lsSet(key: string, value: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false; // Storage full or blocked — data stays in memory for this session.
  }
}
function lsRemove(key: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function activeSchoolId(): string {
  const auth = getAuthSession();
  return String(auth?.user.user_metadata?.["school_id"] ?? "");
}
/**
 * Phase 29: the cached workspace is scoped to school + user + role. Before,
 * it was keyed by school only, so a teacher signing in on a browser the
 * school admin had used inherited the admin's full cached workspace
 * (invoices, outstanding balances) until sync replaced it.
 */
function cacheScope(): string {
  const auth = getAuthSession();
  const meta = auth?.user.user_metadata ?? {};
  const schoolId = String(meta["school_id"] ?? "");
  if (!auth || !schoolId) return "signed-out";
  return `${schoolId}:${auth.user.id}:${String(meta["role"] ?? "")}`;
}
const dataKey = () => `${DATA_KEY_PREFIX}${cacheScope()}`;
const baseKey = () => `${BASE_KEY_PREFIX}${cacheScope()}`;
const dirtyKey = () => `${DIRTY_KEY_PREFIX}${cacheScope()}`;

/** Forget one scope's cached workspace (previous user/role on this browser). */
function clearScopeCache(schoolId: string, userId: string, role: string) {
  if (!schoolId) return;
  const scope = `${schoolId}:${userId}:${role}`;
  lsRemove(`${DATA_KEY_PREFIX}${scope}`);
  lsRemove(`${BASE_KEY_PREFIX}${scope}`);
  lsRemove(`${DIRTY_KEY_PREFIX}${scope}`);
  // Pre-Phase-29 school-only keys: never leave a full admin workspace behind.
  lsRemove(`${DATA_KEY_PREFIX}${schoolId}`);
  lsRemove(`${BASE_KEY_PREFIX}${schoolId}`);
  lsRemove(`${DIRTY_KEY_PREFIX}${schoolId}`);
}

function normalize(remote: Partial<AppState> | null | undefined): AppState {
  const empty = createEmptyState();
  return { ...empty, ...(remote ?? {}), counters: { ...(remote?.counters ?? {}) } } as AppState;
}

function persistData() {
  if (!cache || !getAuthSession()) return;
  lsSet(dataKey(), JSON.stringify(cache));
}
function persistBase() {
  if (!getAuthSession()) return;
  if (base) lsSet(baseKey(), JSON.stringify({ version: base.version, state: base.state }));
  else lsRemove(baseKey());
}
function persistDirty() {
  if (!getAuthSession()) return;
  if (dirty) lsSet(dirtyKey(), "1");
  else lsRemove(dirtyKey());
}

/** Load this school's cached data, last-synced copy and unsaved flag from the browser. */
function loadFromStorage() {
  cache = null;
  base = null;
  try {
    const raw = lsGet(dataKey());
    if (raw) {
      const parsed = JSON.parse(raw) as AppState;
      if (parsed && parsed.version === 1) cache = normalize(parsed);
    }
  } catch {
    cache = null;
  }
  try {
    const raw = lsGet(baseKey());
    if (raw) {
      const parsed = JSON.parse(raw) as { version: number; state: AppState };
      if (parsed && typeof parsed.version === "number" && parsed.state?.version === 1) {
        base = { version: parsed.version, state: normalize(parsed.state) };
      }
    }
  } catch {
    base = null;
  }
  dirty = lsGet(dirtyKey()) === "1";
  if (!cache) cache = createEmptyState();
}

function resetMemory() {
  cache = null;
  base = null;
  dirty = false;
  sessionCache = undefined;
  resyncRequested = false;
  retryDelay = 0;
  if (saveTimer) clearTimeout(saveTimer);
  if (retryTimer) clearTimeout(retryTimer);
  saveTimer = undefined;
  retryTimer = undefined;
  info = { status: "saved", message: "", lastSyncedAt: null, forbidden: false };
}

function read(): AppState {
  if (cache) return cache;
  if (typeof window === "undefined") return getServerSnapshot();
  loadFromStorage();
  return cache ?? createEmptyState();
}

function getServerSnapshot(): AppState {
  if (!serverSnapshot) serverSnapshot = createEmptyState();
  return serverSnapshot;
}

function onStorage(e: StorageEvent) {
  const key = e.key ?? "";
  if (
    key.startsWith(DATA_KEY_PREFIX) ||
    key.startsWith(BASE_KEY_PREFIX) ||
    key.startsWith(DIRTY_KEY_PREFIX)
  ) {
    // Another tab changed this school's data or sync state: pick it up.
    if (!syncing) {
      cache = null;
      emit();
    }
  }
  if (key === POSTGRES_SESSION_KEY) {
    sessionCache = undefined;
    emit();
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!storageListening && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
    storageListening = true;
  }
  return () => {
    listeners.delete(listener);
  };
}

/* ---------------------------------- sync ---------------------------------- */

function syncPossible(): boolean {
  return (
    backendConfigured && typeof window !== "undefined" && !!getAuthSession() && !!activeSchoolId()
  );
}

/** Save shortly after a change (debounced). */
function queueRemoteSave() {
  if (!syncPossible()) return;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void syncNow(), SAVE_DEBOUNCE_MS);
}

function adoptRemote(remote: AppState, version: number) {
  cache = remote;
  base = { state: remote, version };
  dirty = false;
  persistData();
  persistBase();
  persistDirty();
  emit();
}

/** Push local changes, merging with a newer server copy when another device saved first. */
async function push(): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (!base) throw new Error("Sync has not started.");
    const snapshot = read();
    setInfo({ status: "saving", message: "" });
    const res = await saveSchoolData(snapshot, base.version);
    if (res.ok) {
      base = { state: snapshot, version: res.version };
      persistBase();
      if (cache === snapshot) {
        dirty = false;
        persistDirty();
      } else {
        resyncRequested = true; // edited while saving
      }
      return;
    }
    // Another device saved first. Merge our changes into its copy and try again.
    const remote = normalize(res.state);
    const { state: merged, renumbered } = mergeStates(base.state, read(), remote);
    cache = merged;
    base = { state: remote, version: res.version };
    dirty = true;
    persistData();
    persistBase();
    persistDirty();
    emit();
    if (renumbered.length > 0 && typeof window !== "undefined") {
      toast.info(
        `Another device used the same number at the same time. Renumbered: ${renumbered.map((r) => `${r.from} → ${r.to}`).join(", ")}`,
      );
    }
  }
  throw new Error("The school data kept changing on another device. Will try again shortly.");
}

/** First sync after sign-in or reload: learn the server's version without losing local work. */
async function initialSync(): Promise<void> {
  const r = await loadSchoolData();
  const remote = r.state ? normalize(r.state) : null;
  if (dirty) {
    // Unsaved edits survived a reload but their base copy did not: merge by id.
    if (remote) {
      cache = mergeStates(null, read(), remote).state;
      base = { state: remote, version: r.version };
    } else {
      base = { state: createEmptyState(), version: 0 };
    }
    persistData();
    persistBase();
    emit();
    resyncRequested = true;
  } else if (remote) {
    adoptRemote(remote, r.version);
  } else {
    // A brand-new school: create its row from the local data.
    base = { state: createEmptyState(), version: 0 };
    dirty = true;
    persistBase();
    persistDirty();
    resyncRequested = true;
  }
}

/** Fetch the server copy and adopt it when it is newer and we have nothing unsaved. */
async function pull(): Promise<void> {
  if (!base) return;
  const r = await loadSchoolData();
  if (r.version === base.version) return;
  if (dirty) {
    resyncRequested = true; // edited while loading — push (and merge) instead of overwriting
    return;
  }
  adoptRemote(normalize(r.state), r.version);
}

async function syncOnceRaw(): Promise<void> {
  if (!base) await initialSync();
  else if (dirty) await push();
  else await pull();
}

function handleSyncError(error: unknown) {
  if (isAuthError(error)) {
    // The login ended. Keep the unsaved data on this device; it is merged after the next sign-in.
    forgetAuthSession();
    sessionCache = null;
    setInfo({
      status: "error",
      message: "Your session ended. Sign in again — unsaved changes are kept on this device.",
    });
    return;
  }
  if (isForbiddenError(error)) {
    setInfo({
      status: "error",
      message: error instanceof Error ? error.message : "Not allowed.",
      forbidden: true,
    });
    return;
  }
  const message = error instanceof Error ? error.message : "Could not reach the database.";
  setInfo({ status: "error", message: `Not saved: ${message}`, forbidden: false });
  retryDelay = Math.min(retryDelay ? retryDelay * 2 : 5_000, 60_000);
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => void syncNow(), retryDelay);
}

/** Save/refresh now. Never throws; problems are shown in the sync status. */
export async function syncNow(): Promise<void> {
  if (!syncPossible()) return;
  read(); // make sure this school's saved data, last-synced copy and unsaved flag are loaded
  if (syncing) {
    resyncRequested = true;
    return;
  }
  syncing = true;
  try {
    do {
      resyncRequested = false;
      await syncOnceRaw();
    } while (resyncRequested);
    retryDelay = 0;
    setInfo({
      status: dirty ? "unsaved" : "saved",
      message: "",
      forbidden: false,
      lastSyncedAt: Date.now(),
    });
  } catch (error) {
    handleSyncError(error);
  } finally {
    syncing = false;
  }
}

/** Like syncNow but throws, so sign-in/sign-out can react to a failure. */
async function syncStrict(): Promise<void> {
  read();
  while (syncing) await new Promise((r) => setTimeout(r, 50));
  syncing = true;
  try {
    do {
      resyncRequested = false;
      await syncOnceRaw();
    } while (resyncRequested);
    retryDelay = 0;
    setInfo({
      status: dirty ? "unsaved" : "saved",
      message: "",
      forbidden: false,
      lastSyncedAt: Date.now(),
    });
  } finally {
    syncing = false;
  }
}

/**
 * Keep the data in step while the app is open: sync now, then on a timer, when the
 * tab becomes visible or the network returns, and warn before closing with unsaved
 * changes. Returns a cleanup function.
 */
export function startSyncLoop(): () => void {
  if (typeof window === "undefined") return () => {};
  const onVisibility = () => void syncNow();
  const onOnline = () => void syncNow();
  const onPageHide = () => {
    if (dirty) void syncNow();
  };
  const onBeforeUnload = (e: BeforeUnloadEvent) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = "";
    }
  };
  const timer = window.setInterval(() => {
    if (document.visibilityState === "visible") void syncNow();
  }, POLL_MS);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", onOnline);
  window.addEventListener("pagehide", onPageHide);
  window.addEventListener("beforeunload", onBeforeUnload);
  void syncNow();
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener("online", onOnline);
    window.removeEventListener("pagehide", onPageHide);
    window.removeEventListener("beforeunload", onBeforeUnload);
  };
}

/** Throw away unsaved local changes and go back to the last copy the server accepted. */
export function discardUnsavedChanges() {
  if (!base) return;
  cache = base.state;
  dirty = false;
  persistData();
  persistDirty();
  setInfo({ status: "saved", message: "", forbidden: false });
}

/**
 * Phase 7 (item 9): forget this device's cached copy of the current school's
 * data. Used when the super admin enters or exits a school, so one school's
 * unsaved edits can never be merged into another school.
 */
export function clearLocalSchoolData() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = undefined;
  }
  lsRemove(dataKey());
  lsRemove(baseKey());
  lsRemove(dirtyKey());
  resetMemory();
  cache = createEmptyState();
  emit();
}

/* ------------------------------- public API ------------------------------- */

export function getState(): AppState {
  return read();
}

export function update(fn: (s: AppState) => AppState) {
  cache = fn(read());
  dirty = true;
  persistData();
  persistDirty();
  info = { ...info, status: "unsaved" };
  queueRemoteSave();
  emit();
}

export function useAppState(): AppState {
  return useSyncExternalStore(subscribe, read, getServerSnapshot);
}

export function useSyncInfo(): SyncInfo {
  return useSyncExternalStore(
    subscribe,
    () => info,
    () => info,
  );
}

export function hasUnsavedChanges(): boolean {
  read();
  return dirty;
}

/* ---------------------------- account session ---------------------------- */

function sessionFrom(auth: AuthSession): Session {
  const meta = auth.user.user_metadata ?? {};
  return {
    username: String(meta["username"] || meta["full_name"] || auth.user.email.split("@")[0]),
    userId: auth.user.id,
    email: auth.user.email,
    schoolId: String(meta["school_id"] ?? ""),
    schoolName: String(meta["school_name"] ?? ""),
    role: String(meta["role"] ?? "user"),
    platformRole: String(meta["platform_role"] ?? "user"),
    orgType: meta["school_type"] === "madrasa" ? "madrasa" : "school",
  };
}

function readSession(): Session | null {
  if (sessionCache !== undefined) return sessionCache;
  if (typeof window === "undefined") return null;
  const auth = getAuthSession();
  sessionCache = auth ? sessionFrom(auth) : null;
  return sessionCache;
}

export function useSession(): Session | null {
  return useSyncExternalStore(subscribe, readSession, () => null);
}

/**
 * Phase 29: refresh the local session from the server (cookie is truth).
 * Called by the school layout on load, before sync starts or any module
 * renders. When the person, school, or role differs from the local copy,
 * the old scope's cached workspace is cleared and memory reset, so a stale
 * admin session can never paint admin modules for a teacher. Returns the
 * fresh session, or null when the server says there is no session (local
 * copy forgotten). Network errors are rethrown and the local copy kept.
 */
export async function refreshSession(): Promise<Session | null> {
  const previous = readSession();
  let auth: AuthSession;
  try {
    auth = await refreshAuthSession();
  } catch (error) {
    if (isAuthError(error)) {
      if (previous) clearScopeCache(previous.schoolId, previous.userId, previous.role);
      forgetAuthSession();
      resetMemory();
      sessionCache = null;
      cache = createEmptyState();
      emit();
      return null;
    }
    throw error;
  }
  const next = sessionFrom(auth);
  // Keep the super-admin "viewing school" marker in step with the server.
  if (typeof window !== "undefined") {
    try {
      if (next.platformRole === "super_admin" && next.schoolId) {
        window.localStorage.setItem(
          "saafi-admin-viewing-school",
          JSON.stringify({ schoolId: next.schoolId, schoolName: next.schoolName }),
        );
      } else if (next.platformRole === "super_admin") {
        window.localStorage.removeItem("saafi-admin-viewing-school");
      }
    } catch {
      /* ignore */
    }
  }
  const changed =
    !previous ||
    previous.userId !== next.userId ||
    previous.schoolId !== next.schoolId ||
    previous.role !== next.role ||
    previous.platformRole !== next.platformRole ||
    previous.orgType !== next.orgType;
  if (changed && previous) {
    clearScopeCache(previous.schoolId, previous.userId, previous.role);
  }
  if (changed) {
    resetMemory();
    cache = createEmptyState();
  }
  sessionCache = next;
  emit();
  return next;
}

/** Create a real PostgreSQL-backed account. */
export async function signUp(
  username: string,
  password: string,
  fullName: string,
  schoolName: string,
) {
  return createAccount(username, password, fullName, schoolName);
}

/**
 * Sign in with username + password (Phase 7: email is no longer a login).
 * Loads the school's data from the server, merging any changes that
 * were left unsaved on this device (for example after a session expired).
 */
export async function signIn(username: string, password: string) {
  const previous = readSession();
  const auth: AuthSession = await loginAccount(username, password);
  resetMemory();
  sessionCache = sessionFrom(auth);
  if (
    previous &&
    (previous.userId !== sessionCache.userId ||
      previous.schoolId !== sessionCache.schoolId ||
      previous.role !== sessionCache.role)
  ) {
    // A different person (or the same person with a new role) on this
    // browser: their predecessor's cached workspace must not leak across.
    clearScopeCache(previous.schoolId, previous.userId, previous.role);
  }
  if (!activeSchoolId()) {
    // A platform administrator without a school: nothing to sync.
    cache = createEmptyState();
    emit();
    return;
  }
  loadFromStorage();
  try {
    await syncStrict();
  } catch (error) {
    // Keep any local data; only end the login.
    try {
      await logoutAccount();
    } catch {
      forgetAuthSession();
    }
    resetMemory();
    emit();
    throw error;
  }
  emit();
}

/**
 * Sign out. Unsaved changes are saved first. If they cannot be saved, nothing is
 * discarded unless the caller passes `force` (after asking the person).
 */
export async function signOut(options?: {
  force?: boolean;
}): Promise<{ ok: boolean; unsaved: boolean }> {
  read();
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
  }
  if (syncPossible() && dirty) {
    try {
      await syncStrict();
    } catch (error) {
      console.error("Could not save the latest changes before sign out:", error);
    }
    if (dirty && !options?.force) return { ok: false, unsaved: true };
  }
  const keys = [dataKey(), baseKey(), dirtyKey()];
  try {
    if (backendConfigured) await logoutAccount();
  } catch {
    forgetAuthSession();
  }
  // Do not leave this school's data in the browser for the next person.
  keys.forEach(lsRemove);
  resetMemory();
  sessionCache = null;
  cache = createEmptyState();
  emit();
  return { ok: true, unsaved: false };
}
