import { AppError, isAppError } from "@/lib/app-error";
import { currentT } from "@/lib/i18n/current-t";
import { RESOURCES } from "@/lib/i18n/resources";
import { HOUSEHOLD_CHANGED } from "@/lib/household-scope";
import { isAuthoredDatabaseMessage, isUpstreamAuthMessage } from "@/lib/supabase-fetch";

/**
 * What a server function's failure becomes before it leaves the server.
 *
 * Passes through unchanged (these are the app's own words or signals):
 *  - AppError (validation, auth, too large) and HouseholdChangedError;
 *  - redirects, not-found and Response objects (framework control flow);
 *  - an Error whose message is one the app wrote: a catalog message in any
 *    language (`currentT()("pantry.errAddItem")`, with its {placeholders}
 *    filled), or a message the database raised on purpose for a person
 *    (`RAISE EXCEPTION`, code P0001, remembered by supabase-fetch.ts).
 *
 * Becomes AUTH_REQUIRED "Please sign in again.": the app's own sign-in
 * messages, and anything a library or API says about a bad JWT or token.
 *
 * Everything else (PostgREST and Postgres errors, fetch failures, HTML
 * bodies, library messages, bugs) is logged here with the server function's
 * name and a reference, and replaced by SERVER_ERROR "Something went wrong.
 * Try again. (ref ABC123)". The log has the message, code, details, hint and
 * the top of the stack, with tokens redacted; never the request body.
 */

const MAX_KNOWN_LENGTH = 2000;
const PLACEHOLDER_RE = /\{\w+\}/g;
const MIN_LITERAL = 8;

type Known = { exact: Set<string>; templates: RegExp[]; auth: Set<string> };
let known: Known | null = null;

/** Keys whose text is a sign-in failure: shown as the one plain auth message. */
const AUTH_KEYS = [
  "common.errors.invalidToken",
  "common.errors.profileNotFound",
  "common.errors.sessionExpired",
  "common.errors.notAuthenticated",
  "common.errors.notSignedIn",
  "common.errors.signInToUse",
  "common.errors.loginFailed",
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function flatten(node: unknown, out: Record<string, string>, prefix = "") {
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[key] = v;
    else if (v && typeof v === "object") flatten(v, out, key);
  }
}

function catalog(): Known {
  if (known) return known;
  const exact = new Set<string>();
  const templates: RegExp[] = [];
  const auth = new Set<string>();
  for (const locale of Object.values(RESOURCES)) {
    const flat: Record<string, string> = {};
    flatten(locale.translation, flat);
    for (const [key, text] of Object.entries(flat)) {
      if (AUTH_KEYS.includes(key)) auth.add(text);
      if (!PLACEHOLDER_RE.test(text)) {
        exact.add(text);
        continue;
      }
      PLACEHOLDER_RE.lastIndex = 0;
      const literal = text.replace(PLACEHOLDER_RE, "");
      if (literal.trim().length < MIN_LITERAL) continue;
      const pattern = text.split(PLACEHOLDER_RE).map(escapeRe).join("[^\\n]{0,400}");
      // The pattern is the app's own catalog text, escaped, with bounded gaps.
      // eslint-disable-next-line security/detect-non-literal-regexp
      templates.push(new RegExp(`^${pattern}$`));
      PLACEHOLDER_RE.lastIndex = 0;
    }
  }
  known = { exact, templates, auth };
  return known;
}

/** True when `message` is text the app wrote (catalog or database-authored). */
export function isKnownMessage(message: string): boolean {
  if (message.length === 0 || message.length > MAX_KNOWN_LENGTH) return false;
  if (isAuthoredDatabaseMessage(message)) return true;
  const k = catalog();
  return k.exact.has(message) || k.templates.some((re) => re.test(message));
}

/**
 * The last resort, for an unknown message no structural signal marked: only
 * wording that can mean nothing but a session token (a JWT library, the auth
 * API's own codes). "token", "code" or "invalid" alone never make a message
 * an auth failure: invite codes and link tokens are the app's own words, and
 * the app's own messages pass through unchanged before this is asked
 * (`toClientError`). The usual signal is structural: supabase-fetch.ts
 * remembers what the API answered with 401, PGRST301-303 or bad_jwt.
 */
const AUTH_TEXT =
  /\b(jwt|jwk)\b|\bjws(error|invalid\w*)?\b|\bbad_jwt\b|\bPGRST30[123]\b|^auth session missing!?$/i;

export function isAuthMessage(message: string): boolean {
  return catalog().auth.has(message) || isUpstreamAuthMessage(message) || AUTH_TEXT.test(message);
}

/** Tokens and keys never go to a log line. */
export function redact(text: string): string {
  return (
    text
      // eslint-disable-next-line security/detect-unsafe-regex
      .replace(/eyJ[A-Za-z0-9_-]{8,}(\.[A-Za-z0-9_-]*){0,2}/g, "[jwt]")
      .replace(
        /(bearer|apikey|authorization|password|secret|token)(["'\s:=]+)[^\s"',}]{6,}/gi,
        "$1$2[redacted]",
      )
      .replace(/sb_(secret|publishable)_[A-Za-z0-9_-]+/g, "[key]")
  );
}

/** A constraint error's copy of the row (what the person typed) stays out of the log. */
const redactRow = (text: string) => text.replace(/(Failing row contains|Key) \(.*$/s, "$1 [row]");

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Six characters from an alphabet with no look-alikes. */
export function newRef(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => REF_ALPHABET[b % REF_ALPHABET.length]).join("");
}

export function serverError(ref: string): AppError {
  return new AppError("SERVER_ERROR", currentT()("common.errors.serverError", { ref }), { ref });
}

export function authError(): AppError {
  return new AppError("AUTH_REQUIRED", currentT()("common.errors.signInAgain"));
}

function describe(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    const extra = error as Error & {
      code?: unknown;
      details?: unknown;
      hint?: unknown;
      status?: unknown;
    };
    return {
      name: error.name,
      message: redact(error.message).slice(0, 600),
      code: typeof extra.code === "string" ? extra.code : undefined,
      status: typeof extra.status === "number" ? extra.status : undefined,
      details:
        typeof extra.details === "string"
          ? redactRow(redact(extra.details)).slice(0, 300)
          : undefined,
      hint: typeof extra.hint === "string" ? redact(extra.hint).slice(0, 200) : undefined,
      stack: redact(error.stack ?? "")
        .split("\n")
        .slice(0, 6)
        .join("\n"),
    };
  }
  return { message: redact(String(error)).slice(0, 600) };
}

function isControlFlow(error: unknown): boolean {
  if (error instanceof Response) return true;
  if (error === null || typeof error !== "object") return false;
  const o = error as Record<string, unknown>;
  return o.isNotFound === true || o.isRedirect === true;
}

/**
 * The error to send in place of `error`; `fn` names the server function for
 * the log. Pure apart from the log line.
 */
export function toClientError(error: unknown, fn = "server function"): unknown {
  if (isAppError(error)) return error;
  if (isControlFlow(error)) return error;
  if (error instanceof Error && (error as { code?: unknown }).code === HOUSEHOLD_CHANGED) {
    return error;
  }

  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : error &&
            typeof error === "object" &&
            typeof (error as { message?: unknown }).message === "string"
          ? (error as { message: string }).message
          : undefined;

  if (message !== undefined) {
    if (isAuthMessage(message) && !isKnownNonAuth(message)) return authError();
    if (isKnownMessage(message)) return error instanceof Error ? error : new Error(message);
  }

  const ref = newRef();
  console.error(`[${fn}] failed (ref ${ref})`, describe(error));
  return serverError(ref);
}

/**
 * For an answer that carries a message as data instead of throwing (billing's
 * `{ ok: false, message }`): the message when it is the app's or the
 * database's own words, else a logged, generic one with a reference.
 */
export function safeMessage(message: string | null | undefined, fn: string): string {
  if (message && isKnownMessage(message)) return message;
  const ref = newRef();
  console.error(`[${fn}] failed (ref ${ref})`, { message: redact(message ?? "").slice(0, 600) });
  return currentT()("common.errors.serverError", { ref });
}

/** A catalog message that merely contains a word AUTH_TEXT looks for. */
function isKnownNonAuth(message: string): boolean {
  const k = catalog();
  return !k.auth.has(message) && !isUpstreamAuthMessage(message) && isKnownMessage(message);
}
