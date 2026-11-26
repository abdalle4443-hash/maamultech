/**
 * Error messages shared by the server functions and the browser, so the browser
 * can tell "your session ended" apart from "the network hiccuped".
 */
export const ERR_NO_SESSION = "Please sign in again.";
export const ERR_SESSION_EXPIRED = "Your session has expired. Please sign in again.";
export const ERR_AWAITING_APPROVAL =
  "Your school account is awaiting approval. Please contact MaamulTech support or your school administrator.";
export const ERR_FORBIDDEN_PREFIX = "You do not have permission";

const AUTH_MESSAGES = [ERR_NO_SESSION, ERR_SESSION_EXPIRED, ERR_AWAITING_APPROVAL];

/** True when the error means the login session is no longer valid. */
export function isAuthError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return AUTH_MESSAGES.some((m) => message.includes(m));
}

/** True when the server refused the change because of the person's role. */
export function isForbiddenError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return message.includes(ERR_FORBIDDEN_PREFIX);
}
