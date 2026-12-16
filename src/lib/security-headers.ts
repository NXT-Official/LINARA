/**
 * Headers every response the server makes carries (QA LM-A8, 2026-10-07;
 * security test SEC-01, 2026-12-02).
 *
 * The Content-Security-Policy is built per request: its script nonce is made
 * for that request (server.ts), the framework puts it on every inline script
 * it writes (TanStack Start `ssr.nonce`, router.tsx), and the Supabase hosts
 * come from the same `SUPABASE_URL` the app is built with.
 *
 * What the app loads, and so what is allowed (checked against the source):
 *  - scripts: its own bundles and the framework's inline hydration scripts,
 *    which carry the nonce. Nothing else; no eval.
 *  - styles: its own stylesheet and Google Fonts' CSS. Inline `style`
 *    attributes and injected `<style>` elements (Radix, sonner and vaul write
 *    them, with no nonce to give) need 'unsafe-inline' for styles; scripts
 *    stay strict.
 *  - fonts: fonts.gstatic.com.
 *  - images: itself, `data:` and `blob:` (receipt previews, the shrunk photo),
 *    and the Supabase storage host (signed photo links).
 *  - connect: itself (server functions), and the Supabase host over https and
 *    wss (sign-in, realtime, signed photo downloads). Xendit is never called
 *    from the browser: the server makes the invoice, and the browser leaves
 *    for it by navigation (`location.assign`), which no connect or form rule
 *    covers.
 *  - forms post to itself; nothing frames the app; no plugins; `<base>` fixed.
 *
 * Script enforcement switch (server.ts): CSP_SCRIPT_MODE=report-only, a
 * run-time environment variable, sends the strict script-src as
 * Content-Security-Policy-Report-Only and enforces only 'self' plus inline
 * scripts; every other directive stays enforced. Unset (the default), the
 * strict script-src is enforced. A response whose nonce could not reach the
 * renderer is always sent in report-only mode.
 *
 * Android WebView (LINARA_MOBILE/app/manager.tsx): its script is injected
 * natively (`injectedJavaScript...`), which CSP does not apply to, and it
 * talks to the app through `window.ReactNativeWebView.postMessage`, a native
 * object, not a network request or a frame. Nothing in this policy touches
 * either. The page is the top-level document, so `frame-ancestors 'none'` and
 * Cross-Origin-Opener-Policy do not affect it, and it opens no popups
 * (`setSupportMultipleWindows={false}`).
 */

export type HeaderOptions = {
  /** A fresh base64 value for this response; absent: no inline script is allowed. */
  nonce?: string;
  /** The Supabase project URL the app talks to. */
  supabaseUrl?: string;
  /** Vite dev server: HMR sockets, http. Never true in a production build. */
  dev?: boolean;
  /**
   * "enforce" (default): script-src is in the enforced policy.
   * "report-only": script-src is only reported (Content-Security-Policy-Report-Only),
   * everything else is still enforced.
   */
  scriptMode?: "enforce" | "report-only";
  /**
   * The Tawk.to support chat is set up (lib/support-chat/tawk.ts): its widget
   * script, live connection, frames, images, styles, fonts and sounds come
   * from tawk.to hosts. Off, the policy names no Tawk host at all.
   */
  supportChat?: boolean;
};

/** Where the Tawk.to widget loads from: its embed script, then its app, sockets and assets. */
const TAWK = "https://*.tawk.to";
const TAWK_WS = "wss://*.tawk.to";
/** The chat window pulls in its emoji library (script and images) from this one CDN folder. */
const TAWK_EMOJI = "https://cdn.jsdelivr.net/emojione/";

/** Origins to allow for the Supabase project: https for requests and images, wss for realtime. */
export function supabaseOrigins(
  supabaseUrl: string | undefined,
): { http: string; ws: string } | null {
  if (!supabaseUrl) return null;
  try {
    const url = new URL(supabaseUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const secure = url.protocol === "https:";
    return { http: url.origin, ws: `${secure ? "wss" : "ws"}://${url.host}` };
  } catch {
    return null;
  }
}

/** A fresh nonce: 16 random bytes, base64. */
export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/** The CSP as separate directives, name to sources, so a test (and a person) can read them. */
export function cspDirectives(opts: HeaderOptions = {}): Record<string, string[]> {
  const { nonce, supabaseUrl, dev = false, supportChat = false } = opts;
  const supabase = supabaseOrigins(supabaseUrl);

  const script = ["'self'"];
  if (nonce) script.push(`'nonce-${nonce}'`);

  const connect = ["'self'"];
  const img = ["'self'", "data:", "blob:"];
  if (supabase) {
    connect.push(supabase.http, supabase.ws);
    img.push(supabase.http);
  }
  if (dev) connect.push("ws://localhost:*", "ws://127.0.0.1:*", "http://localhost:*");
  const chat = supportChat ? [TAWK] : [];
  if (supportChat) {
    script.push(TAWK, TAWK_EMOJI);
    connect.push(TAWK, TAWK_WS);
    img.push(TAWK, TAWK_EMOJI);
  }

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": script,
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", ...chat],
    "font-src": ["'self'", "https://fonts.gstatic.com", ...chat],
    "img-src": img,
    "connect-src": connect,
    "manifest-src": ["'self'"],
    "media-src": ["'self'", ...chat],
    "worker-src": ["'self'", "blob:"],
    "frame-src": supportChat ? chat : ["'none'"],
    "frame-ancestors": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "object-src": ["'none'"],
  };
  if (!dev) directives["upgrade-insecure-requests"] = [];
  return directives;
}

const serialize = (directives: Record<string, string[]>): string =>
  Object.entries(directives)
    .map(([name, sources]) => [name, ...sources].join(" "))
    .join("; ");

/**
 * Content-Security-Policy value (the enforced one). In report-only mode its
 * script-src lets the page's own and inline scripts run: leaving script-src
 * out would not do that (scripts would fall back to default-src 'self' and
 * every inline script would still be blocked), and it carries no nonce, since
 * a nonce makes browsers ignore 'unsafe-inline'. The strict rule is then only
 * reported (scriptReportOnlyPolicy).
 */
export function contentSecurityPolicy(opts: HeaderOptions = {}): string {
  const directives = cspDirectives(opts);
  if (opts.scriptMode === "report-only") {
    directives["script-src"] = [
      "'self'",
      "'unsafe-inline'",
      ...(opts.supportChat ? [TAWK, TAWK_EMOJI] : []),
    ];
  }
  return serialize(directives);
}

/** The Report-Only policy: script-src alone, when scripts are not enforced yet. */
export function scriptReportOnlyPolicy(opts: HeaderOptions = {}): string | null {
  if (opts.scriptMode !== "report-only") return null;
  return serialize({ "script-src": cspDirectives(opts)["script-src"] });
}

/** Denies what the app never uses. Clipboard write (the copy buttons) stays at its default. */
export const PERMISSIONS_POLICY = [
  "accelerometer=()",
  "autoplay=()",
  "bluetooth=()",
  "browsing-topics=()",
  "camera=()",
  "display-capture=()",
  "geolocation=()",
  "gyroscope=()",
  "hid=()",
  "magnetometer=()",
  "microphone=()",
  "midi=()",
  "payment=()",
  "publickey-credentials-get=()",
  "serial=()",
  "usb=()",
  "xr-spatial-tracking=()",
].join(", ");

/** The headers for one response. */
export function securityHeaders(opts: HeaderOptions = {}): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Security-Policy": contentSecurityPolicy(opts),
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": PERMISSIONS_POLICY,
    // No window.opener either way. Nothing here opens a popup that needs one:
    // plan checkout leaves by navigation, the other links open with noreferrer.
    "Cross-Origin-Opener-Policy": "same-origin",
    // What this server sends is for this site's pages only.
    "Cross-Origin-Resource-Policy": "same-origin",
  };
  const reportOnly = scriptReportOnlyPolicy(opts);
  if (reportOnly) headers["Content-Security-Policy-Report-Only"] = reportOnly;
  return headers;
}

/** The same response with the headers added (a header it already sets wins). */
export function withSecurityHeaders(response: Response, opts: HeaderOptions = {}): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders(opts))) {
    if (!headers.has(name)) headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
