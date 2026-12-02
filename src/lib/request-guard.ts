import { tFor } from "./i18n/instance";
import { LOCALE_COOKIE, parseLocale } from "./i18n/locales";
import { newRef, redact } from "./server-errors.server";

/**
 * The first look at every request, before the framework reads it, and the
 * last look at a server function's answer:
 *
 * - a body declared over MAX_BODY_BYTES is refused with 413 (the biggest
 *   legitimate body is a receipt photo, 3 MB of JPEG, 4 MB as base64);
 * - a server function call whose JSON body does not parse is refused here
 *   with the generic message: the framework's own parser error quotes the
 *   body, and the framework would both log it and send it back;
 * - a server function answer the framework itself failed (status 5xx: a body
 *   it could not decode, an unknown function id after a deploy, which it
 *   answers with an HTML page) is replaced by the generic message. A server
 *   function's own errors never take this path: they arrive with status 200
 *   and went through the error boundary (server-error-boundary.ts);
 * - the per-response script nonce is put on the request in a header the
 *   router reads (router.tsx), replacing any value the client sent.
 *
 * Every refusal is plain text: the browser side of a server function call
 * turns a failed plain-text answer into an Error with exactly that text.
 */

export const NONCE_HEADER = "x-csp-nonce";
export const MAX_BODY_BYTES = 5 * 1024 * 1024;
/** Where TanStack Start serves server functions (TSS_SERVER_FN_BASE). */
export const SERVER_FN_PREFIX = "/_serverFn/";

function localeOf(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  const entry = cookie.split(/;\s*/).find((c) => c.startsWith(`${LOCALE_COOKIE}=`));
  return parseLocale(entry?.slice(LOCALE_COOKIE.length + 1));
}

const plain = (message: string, status: number) =>
  new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });

function refuse(request: Request, status: 413): Response {
  return plain(tFor(localeOf(request))("common.errors.requestTooLarge"), status);
}

/** The generic message with a fresh reference, logged with `what` (never a body). */
function generic(request: Request, status: number, what: string, detail: object = {}): Response {
  const ref = newRef();
  console.error(`[server function] ${what} (ref ${ref})`, {
    path: pathOf(request).slice(0, 200),
    ...detail,
  });
  return plain(tFor(localeOf(request))("common.errors.serverError", { ref }), status);
}

function pathOf(request: Request): string {
  try {
    return new URL(request.url).pathname;
  } catch {
    return "";
  }
}

export const isServerFnRequest = (request: Request): boolean =>
  pathOf(request).startsWith(SERVER_FN_PREFIX);

/** True when a server function call says it sends JSON and what it sends does not parse. */
async function hasMalformedJson(request: Request): Promise<boolean> {
  if (request.method !== "POST" || !isServerFnRequest(request)) return false;
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return false;
  let body: string;
  try {
    body = await request.clone().text();
  } catch {
    return false; // unreadable here: the framework's own handling applies
  }
  try {
    JSON.parse(body);
    return false;
  } catch {
    return true;
  }
}

/**
 * The request to handle, or the refusal to send. The request is not rebuilt
 * (the server's own Request class cannot be copied): its headers are changed
 * in place, its size is judged by Content-Length, and a JSON body is read
 * from a clone. A body sent without a length is left to the platform's own
 * limit (Vercel: 4.5 MB).
 */
export async function guardRequestBody(
  request: Request,
  nonce: string,
  limit: number = MAX_BODY_BYTES,
): Promise<Request | Response> {
  try {
    request.headers.delete(NONCE_HEADER);
    request.headers.set(NONCE_HEADER, nonce);
  } catch {
    // A runtime whose request headers are read-only: the page renders without
    // the nonce, and server.ts reports scripts instead of blocking them.
  }

  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return refuse(request, 413);
  if (await hasMalformedJson(request)) {
    return generic(request, 400, "malformed JSON body", {
      bytes: Number.isFinite(declared) ? declared : undefined,
    });
  }
  return request;
}

/** A server function answer the framework failed becomes the generic message; any other passes. */
export async function guardServerFnResponse(
  request: Request,
  response: Response,
): Promise<Response> {
  if (response.status < 500 || !isServerFnRequest(request)) return response;
  // The browser left (a navigation cancelled the call): nobody reads this answer.
  if (request.signal?.aborted) return response;
  const type = response.headers.get("content-type") ?? "";
  let snippet = "";
  try {
    // The framework's error text (a decoder message), never the request body.
    if (!type.includes("html")) snippet = redact((await response.clone().text()).slice(0, 300));
  } catch {
    snippet = "";
  }
  return generic(request, 500, "failed before it ran", {
    status: response.status,
    type: type.slice(0, 60),
    snippet,
  });
}
