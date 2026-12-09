/**
 * The Tawk.to support chat widget (free plan; "Powered by tawk.to" stays).
 *
 * Set up by two public ids from the Tawk dashboard (Administration, Chat
 * Widget): VITE_TAWK_PROPERTY_ID and VITE_TAWK_WIDGET_ID. Without both, or
 * with anything that isn't a plain id, there is no widget and the page's
 * Content-Security-Policy names no Tawk host (lib/security-headers.ts).
 *
 * A signed-in manager is named to the support team with Tawk's secure mode:
 * the server signs the account's own email (support-visitor.server.ts), so a
 * visitor can't claim someone else's address. Signed out, the chat is
 * anonymous. Nothing about members or their notes is ever sent.
 */

export type TawkConfig = { propertyId: string; widgetId: string; embedUrl: string };

/** What Tawk shows the support team about the person chatting. */
export type TawkVisitor = { name?: string | null; email?: string | null; hash?: string | null };

type TawkAttrs = { name?: string; email?: string; hash?: string };
type TawkApi = {
  visitor?: TawkAttrs;
  setAttributes?: (attrs: TawkAttrs, done?: (error?: unknown) => void) => void;
};
export type TawkWindow = Window & { Tawk_API?: TawkApi; Tawk_LoadStart?: Date };

/** Tawk ids are short letters and numbers; anything else (a path, a URL, a quote) is refused. */
const ID = /^[A-Za-z0-9]{6,40}$/;

export function readTawkConfig(
  propertyId: string | undefined | null,
  widgetId: string | undefined | null,
): TawkConfig | null {
  const p = propertyId?.trim() ?? "";
  const w = widgetId?.trim() ?? "";
  if (!ID.test(p) || !ID.test(w)) return null;
  return { propertyId: p, widgetId: w, embedUrl: `https://embed.tawk.to/${p}/${w}` };
}

/** The ids this build was given (Vercel environment variables, read at build time). */
export function buildTawkConfig(): TawkConfig | null {
  return readTawkConfig(import.meta.env.VITE_TAWK_PROPERTY_ID, import.meta.env.VITE_TAWK_WIDGET_ID);
}

const MARK = "data-linara-chat";

/**
 * Adds Tawk's script once. The visitor is set first: Tawk reads it only when
 * its script starts. An email goes only with its signature; without one Tawk
 * (in secure mode) would refuse it, so just the name is sent.
 * Returns whether the widget is (now) on the page.
 */
export function loadTawk(
  win: Window,
  doc: Document,
  config: TawkConfig | null,
  visitor?: TawkVisitor,
): boolean {
  if (!config) return false;
  const w = win as TawkWindow;
  const v: TawkAttrs = {};
  if (visitor?.name?.trim()) v.name = visitor.name.trim();
  if (visitor?.email && visitor.hash) {
    v.email = visitor.email;
    v.hash = visitor.hash;
  }

  // Already on the page (the landing page loaded it, then the manager signed
  // in): name them through the live widget instead of adding a second script.
  if (doc.querySelector(`script[${MARK}]`)) {
    if (v.hash) w.Tawk_API?.setAttributes?.(v, () => {});
    return true;
  }

  const api: TawkApi = w.Tawk_API ?? {};
  if (Object.keys(v).length > 0) api.visitor = v;
  w.Tawk_API = api;
  w.Tawk_LoadStart = new Date();

  const s = doc.createElement("script");
  s.async = true;
  s.src = config.embedUrl;
  s.charset = "UTF-8";
  s.setAttribute("crossorigin", "*");
  s.setAttribute(MARK, "");
  const nonce = (doc.querySelector("script[nonce]") as HTMLScriptElement | null)?.nonce;
  if (nonce) s.nonce = nonce;
  doc.head.appendChild(s);
  return true;
}
