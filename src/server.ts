import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { NONCE_HEADER, guardRequestBody, guardServerFnResponse } from "./lib/request-guard";
import { newNonce, withSecurityHeaders, type HeaderOptions } from "./lib/security-headers";
import { signedOutRedirect } from "./lib/signed-in-cookie";
import { readTawkConfig } from "./lib/support-chat/tawk";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

async function respond(request: Request, env: unknown, ctx: unknown): Promise<Response> {
  // Signed out: straight to /login, before a manager page renders (QA LM-4).
  const redirect = signedOutRedirect(request);
  if (redirect) return redirect;
  try {
    const handler = await getServerEntry();
    const response = await handler.fetch(request, env, ctx);
    return await normalizeCatastrophicSsrResponse(response);
  } catch (error) {
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
}

/**
 * What the policy needs from the environment. Read per request: cheap, and
 * tests can change it.
 *
 * CSP_SCRIPT_MODE=report-only (a Vercel environment variable, read at run
 * time, no rebuild) moves script-src to Content-Security-Policy-Report-Only:
 * the escape hatch if a script is ever blocked in production. Unset, scripts
 * are enforced. Whatever the setting, a response whose request could not
 * carry the nonce to the renderer only reports, so a runtime difference can
 * never blank the app.
 */
function headerOptions(nonce: string, nonceReachedRenderer: boolean): HeaderOptions {
  const reportOnly = process.env.CSP_SCRIPT_MODE === "report-only" || !nonceReachedRenderer;
  return {
    nonce,
    supabaseUrl: process.env.SUPABASE_URL,
    dev: process.env.NODE_ENV !== "production",
    scriptMode: reportOnly ? "report-only" : "enforce",
    // The Tawk.to chat's hosts, only when this deployment has its two ids.
    supportChat:
      readTawkConfig(process.env.VITE_TAWK_PROPERTY_ID, process.env.VITE_TAWK_WIDGET_ID) !== null,
  };
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const nonce = newNonce();
    // An oversized or malformed body is refused here, before any server
    // function reads it (lib/request-guard.ts). The nonce travels to the
    // router in a header the client can never set: it is replaced on every request.
    const guarded = await guardRequestBody(request, nonce);
    // Every response, error pages and redirects too (QA LM-A8).
    const response =
      guarded instanceof Response
        ? guarded
        : await guardServerFnResponse(guarded, await respond(guarded, env, ctx));
    const nonceReachedRenderer =
      guarded instanceof Response || guarded.headers.get(NONCE_HEADER) === nonce;
    return withSecurityHeaders(response, headerOptions(nonce, nonceReachedRenderer));
  },
};
