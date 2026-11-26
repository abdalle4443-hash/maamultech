import { createEmptyState } from "./seed";
import type { AppState } from "./types";

export const MAX_STATE_BYTES = 8 * 1024 * 1024;

const EMPTY = createEmptyState() as unknown as Record<string, unknown>;

/**
 * Checks that data sent by a browser has the shape of a school workspace before
 * it is stored. Throws a readable error; returns the same object when valid.
 */
export function validateState(input: unknown): AppState {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Invalid school data.");
  const s = input as Record<string, unknown>;
  if (s["version"] !== 1) throw new Error("Invalid school data version.");
  for (const [key, empty] of Object.entries(EMPTY)) {
    if (key === "version") continue;
    const value = s[key];
    if (Array.isArray(empty)) {
      if (!Array.isArray(value)) throw new Error(`Invalid school data: "${key}" must be a list.`);
      for (const item of value) {
        if (
          !item ||
          typeof item !== "object" ||
          typeof (item as { id?: unknown }).id !== "string"
        ) {
          throw new Error(`Invalid school data: every record in "${key}" needs an id.`);
        }
      }
    } else if (typeof value !== typeof empty || value === null) {
      throw new Error(`Invalid school data: "${key}" is missing.`);
    }
  }
  const size = JSON.stringify(input).length;
  if (size > MAX_STATE_BYTES) throw new Error("School data is too large to save.");
  return input as AppState;
}
