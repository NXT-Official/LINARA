/**
 * The errors the server deliberately sends to the browser, as themselves.
 * Anything else a server function throws (a database or library message, an
 * HTML page from a gateway, a bug) is replaced by one of these before it
 * leaves the server (server-error-boundary.ts), so no raw upstream text
 * reaches a screen.
 *
 * - SERVER_ERROR: something unexpected; `ref` ties the message to the server log.
 * - AUTH_REQUIRED: the token is missing, malformed, expired or refused.
 * - INVALID_INPUT: a field failed validation; `field` names it for the form.
 * - REQUEST_TOO_LARGE: the request body is over the limit.
 * - CONFLICT: the row changed since the client read it (an edit from a stale
 *   screen); the message says so, and the client reloads.
 *
 * HouseholdChangedError (household-scope.ts) is the one other error that
 * crosses as itself, with its own serialization adapter.
 *
 * No imports on purpose: client components reach this file through the
 * validation rules, so it must not pull router or server code into the
 * browser bundle. The serialization adapter is in app-error.adapter.ts,
 * imported by start.ts only.
 */
export const APP_ERROR_CODES = [
  "SERVER_ERROR",
  "AUTH_REQUIRED",
  "INVALID_INPUT",
  "REQUEST_TOO_LARGE",
  "CONFLICT",
] as const;
export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export class AppError extends Error {
  readonly code: AppErrorCode;
  /** The input field a validation message is about (the name the client sent). */
  readonly field?: string;
  /** Short reference printed in the message and in the server log. */
  readonly ref?: string;

  constructor(code: AppErrorCode, message: string, extra: { field?: string; ref?: string } = {}) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.field = extra.field;
    this.ref = extra.ref;
  }
}

export const isAppError = (value: unknown): value is AppError => value instanceof AppError;

/** The stable code of an error that crossed from the server, or null. */
export function appErrorCodeOf(error: unknown): AppErrorCode | null {
  return isAppError(error) ? error.code : null;
}
