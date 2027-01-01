/**
 * Three-way merge of school workspaces.
 *
 * The whole school is stored as one document, so two devices that edit at the
 * same time used to overwrite each other ("last write wins") and silently lose
 * payments. Instead of overwriting, a device that finds the server copy has
 * moved on merges its own changes (relative to the last copy it synced, `base`)
 * on top of the newer server copy (`remote`).
 *
 * Rules, per list of records (matched by `id`):
 *  - added locally            -> kept
 *  - changed locally          -> the local version wins
 *  - deleted locally          -> removed
 *  - added/changed remotely and untouched locally -> the remote version is kept
 *  - deleted remotely and untouched locally        -> stays deleted
 * Counters take the highest value, so an issued number is never reused.
 * Numbers that two devices issued at the same time are renumbered afterwards.
 */
import { issueNumber } from "./school";
import { preserveSchoolBranding } from "./school-branding";
import { createEmptyState } from "./seed";
import type { AppState } from "./types";

type Rec = { id: string };
type Loose = Record<string, unknown>;

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  const ao = a as Loose;
  const bo = b as Loose;
  const ak = Object.keys(ao);
  const bk = Object.keys(bo);
  return ak.length === bk.length && ak.every((k) => k in bo && deepEqual(ao[k], bo[k]));
}

const EMPTY = createEmptyState() as unknown as Loose;
/** Top-level keys of AppState that hold a list of records. */
export const LIST_KEYS = Object.keys(EMPTY).filter((k) => Array.isArray(EMPTY[k]));
/** Top-level keys that hold a single value (school info, flags…). */
export const VALUE_KEYS = Object.keys(EMPTY).filter(
  (k) => !Array.isArray(EMPTY[k]) && k !== "counters" && k !== "version",
);

function byId(list: unknown): Map<string, Rec> {
  const map = new Map<string, Rec>();
  if (Array.isArray(list))
    for (const item of list as Rec[])
      if (item && typeof item.id === "string") map.set(item.id, item);
  return map;
}

function mergeList(
  baseList: unknown,
  localList: unknown,
  remoteList: unknown,
): { merged: Rec[]; localAdded: Rec[] } {
  const base = byId(baseList);
  const local = byId(localList);
  const remote = byId(remoteList);
  const out = new Map<string, Rec>();
  const localAdded: Rec[] = [];

  // Start from the server copy, in its order.
  for (const [id, item] of remote) {
    const inBase = base.get(id);
    const mine = local.get(id);
    if (inBase && !mine) continue; // deleted locally
    if (mine && inBase && !deepEqual(mine, inBase))
      out.set(id, mine); // changed locally: local wins
    else if (mine && !inBase)
      out.set(id, mine); // same id created on both sides: keep local
    else out.set(id, item);
  }
  // Records only this device has.
  for (const [id, mine] of local) {
    if (out.has(id)) continue;
    const inBase = base.get(id);
    if (!inBase) {
      out.set(id, mine); // created locally
      localAdded.push(mine);
    } else if (!deepEqual(mine, inBase)) {
      out.set(id, mine); // deleted remotely but edited locally: keep the edit
    }
    // else: deleted remotely and untouched here -> stays deleted
  }
  return { merged: [...out.values()], localAdded };
}

/** Keep one record per key (used where two devices may create "the same" record). */
function dedupe<T>(list: T[], keyOf: (item: T) => string, prefer: (a: T, b: T) => T): T[] {
  const seen = new Map<string, T>();
  const order: string[] = [];
  for (const item of list) {
    const k = keyOf(item);
    const prev = seen.get(k);
    if (prev === undefined) {
      seen.set(k, item);
      order.push(k);
    } else seen.set(k, prefer(prev, item));
  }
  return order.map((k) => seen.get(k) as T);
}

const NUMBERED: {
  key: "invoices" | "payments" | "purchaseOrders" | "students";
  field: "number" | "admissionNo";
  prefix: string;
  width: number;
}[] = [
  { key: "invoices", field: "number", prefix: "INV", width: 4 },
  { key: "payments", field: "number", prefix: "PAY", width: 4 },
  { key: "purchaseOrders", field: "number", prefix: "PO", width: 4 },
  { key: "students", field: "admissionNo", prefix: "S", width: 3 },
];

export interface MergeResult {
  state: AppState;
  /** Records that were given a new number because another device issued the same one. */
  renumbered: { list: string; from: string; to: string }[];
}

export function mergeStates(base: AppState | null, local: AppState, remote: AppState): MergeResult {
  const b = (base ?? createEmptyState()) as unknown as Loose;
  const l = local as unknown as Loose;
  const r = remote as unknown as Loose;
  const out: Loose = { ...r, version: 1 };
  const added: Record<string, Rec[]> = {};

  for (const key of LIST_KEYS) {
    const { merged, localAdded } = mergeList(b[key], l[key], r[key]);
    out[key] = merged;
    added[key] = localAdded;
  }
  for (const key of VALUE_KEYS) {
    out[key] = deepEqual(l[key], b[key]) ? r[key] : l[key];
  }
  // A stale/empty local `school` object must not wipe the saved name/logo
  // during a merge; only an explicit logo removal (logoRemoved) clears it.
  out["school"] = preserveSchoolBranding(
    (r["school"] ?? b["school"]) as AppState["school"],
    out["school"] as AppState["school"],
  );

  const counters: Record<string, number> = {};
  for (const src of [b["counters"], l["counters"], r["counters"]]) {
    if (src && typeof src === "object") {
      for (const [k, v] of Object.entries(src as Record<string, number>))
        counters[k] = Math.max(counters[k] ?? 0, Number(v) || 0);
    }
  }
  out["counters"] = counters;

  // One attendance record per class and day; one salary per person and month.
  out["attendance"] = dedupe(
    out["attendance"] as { classId: string; date: string; savedAt: string }[],
    (a) => `${a.classId}|${a.date}`,
    (a, c) => (c.savedAt > a.savedAt ? c : a),
  );
  out["payrollRecords"] = dedupe(
    out["payrollRecords"] as { employeeId: string; month: string }[],
    (p) => `${p.employeeId}|${p.month}`,
    (a) => a,
  );

  // Two devices may have issued the same number at the same time.
  const renumbered: MergeResult["renumbered"] = [];
  for (const { key, field, prefix, width } of NUMBERED) {
    const list = out[key] as (Rec & Record<string, string>)[];
    const mine = new Set((added[key] ?? []).map((x) => x.id));
    const taken = new Map<string, string>(); // number -> id that owns it
    for (const item of list)
      if (!mine.has(item.id) && item[field]) taken.set(item[field] as string, item.id);
    for (const item of list) {
      if (!mine.has(item.id)) continue;
      const current = item[field] as string;
      if (!current) continue;
      const owner = taken.get(current);
      if (owner === undefined || owner === item.id) {
        taken.set(current, item.id);
        continue;
      }
      const issued = issueNumber(
        out["counters"] as Record<string, number>,
        prefix,
        [...taken.keys()],
        width,
      );
      out["counters"] = issued.counters;
      item[field] = issued.number;
      taken.set(issued.number, item.id);
      renumbered.push({ list: key, from: current, to: issued.number });
    }
  }

  return { state: out as unknown as AppState, renumbered };
}
