/**
 * The fetch every server-side Supabase client uses (createAuthedClient).
 *
 * It does two things with an error answer, so the server-function error
 * boundary (server-error-boundary.ts) can tell what may reach a screen:
 *
 * 1. PostgREST errors the database itself raised on purpose (`RAISE
 *    EXCEPTION`, code P0001: "Your plan allows 3 teams", written for a
 *    person) are remembered by their text. They are the app's own words and
 *    pass through the boundary. Tokens the API refused (401, PGRST301/303,
 *    "JWT ...") are remembered as auth failures.
 * 2. An answer that is not JSON (a gateway's HTML "414 Request-URI Too
 *    Large", a proxy's 502 page) is swapped for a short JSON error, so no
 *    HTML page can end up as an error message anywhere downstream. The
 *    original is logged here, truncated.
 *
 * Isomorphic file (supabase.ts is bundled for the browser too) but only ever
 * given to the server-side client; it uses nothing but `fetch` and `Response`.
 */

const REMEMBER = 500;
const MAX_MESSAGE = 300;

const authored = new Map<string, true>();
const authFailures = new Map<string, true>();

function remember(map: Map<string, true>, message: string) {
  if (map.size >= REMEMBER) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(message, true);
}

/** True when the database raised this exact text on purpose, for a person to read. */
export const isAuthoredDatabaseMessage = (message: string): boolean => authored.has(message);

/** True when an upstream API refused the token with exactly this text. */
export const isUpstreamAuthMessage = (message: string): boolean => authFailures.has(message);

/** Test helper: forget everything remembered. */
export function resetObservedErrors() {
  authored.clear();
  authFailures.clear();
}

const AUTH_CODES = new Set(["PGRST301", "PGRST302", "PGRST303", "bad_jwt", "no_authorization"]);

/**
 * Messages the database raises on purpose with another code than P0001
 * (supabase/*.sql: `RAISE EXCEPTION ... USING ERRCODE`). The code alone can't
 * say "written for a person" (a real unique or check violation has the same
 * code and Postgres's own words), so these are listed by their exact text.
 */
const AUTHORED_WITH_CODE: Record<string, readonly string[]> = {
  "23505": ["A payslip already exists for this cutoff"],
  "23514": ["A notice needs a reason"],
  "42501": ["A quick request can only be moved into the household you are in"],
};

export const observingFetch: typeof fetch = async (input, init) => {
  const response = await fetch(input, init);
  if (response.ok) return response;

  const type = response.headers.get("content-type") ?? "";
  let body = "";
  try {
    body = (await response.clone().text()).slice(0, 4000);
  } catch {
    return response;
  }

  if (!type.includes("json")) {
    // Not ours to show: keep the status, drop the page.
    console.error(
      `[supabase] ${response.status} answered with ${type || "no content type"}:`,
      body.replace(/\s+/g, " ").slice(0, 300),
    );
    return new Response(
      JSON.stringify({ code: "UPSTREAM", message: `upstream ${response.status}` }),
      { status: response.status, headers: { "content-type": "application/json" } },
    );
  }

  try {
    const parsed = JSON.parse(body) as { code?: unknown; message?: unknown; msg?: unknown };
    const message =
      typeof parsed.message === "string"
        ? parsed.message
        : typeof parsed.msg === "string"
          ? parsed.msg
          : "";
    const code = typeof parsed.code === "string" ? parsed.code : "";
    if (message) {
      if (
        (code === "P0001" && message.length <= MAX_MESSAGE) ||
        AUTHORED_WITH_CODE[code]?.includes(message)
      )
        remember(authored, message);
      else if (response.status === 401 || AUTH_CODES.has(code) || /\b(jwt|jws)\b/i.test(message)) {
        remember(authFailures, message);
      }
    }
  } catch {
    // Truncated or odd JSON: nothing remembered, the boundary treats it as unknown.
  }
  return response;
};
