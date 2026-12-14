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
/** Tawk calls these when its script has started and when its chat window closes. */
export type TawkHooks = {
  onLoad?: () => void;
  onChatMinimized?: () => void;
  /** The script never arrived: an ad blocker, or the connection. It is off the page again. */
  onBlocked?: () => void;
};

export type TawkApi = {
  visitor?: TawkAttrs;
  setAttributes?: (attrs: TawkAttrs, done?: (error?: unknown) => void) => void;
  // Added by Tawk once its script has started; until then only the hooks below exist.
  showWidget?: () => void;
  hideWidget?: () => void;
  maximize?: () => void;
  onLoad?: () => void;
  onChatMinimized?: () => void;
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
  hooks?: TawkHooks,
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
  // Tawk reads these once, when its script starts.
  if (hooks?.onLoad) api.onLoad = hooks.onLoad;
  if (hooks?.onChatMinimized) api.onChatMinimized = hooks.onChatMinimized;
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
  s.onerror = () => {
    // Off the page, so the next try loads it afresh instead of finding a dead one.
    s.remove();
    hooks?.onBlocked?.();
  };
  doc.head.appendChild(s);
  return true;
}

/**
 * Where the chat shows. The bubble is for the landing page only; on manager
 * screens the chat opens from "Chat with support" in the account sheet and
 * hides again when closed. One Tawk script serves the whole app, so these say
 * what the current page wants and apply it now, or on load if Tawk is still
 * starting.
 */
const wanted: { bubble: boolean; open: boolean; onFail?: () => void } = {
  bubble: true,
  open: false,
};

/** How long a chat someone asked for may take to start before they are told. */
export const CHAT_START_MS = 15_000;
let startTimer: ReturnType<typeof setTimeout> | undefined;

/** The chat someone asked for won't open: say so once, and don't pop it up later. */
function failOpen() {
  clearTimeout(startTimer);
  if (!wanted.open) return;
  wanted.open = false;
  wanted.onFail?.();
}

/** For Tawk on the page itself (desktop): show, hide or open as `wanted` says. */
function pageHooks(win: Window): TawkHooks {
  const api = () => (win as TawkWindow).Tawk_API;
  return {
    onLoad: () => {
      const a = api();
      if (a) applyWanted(a);
    },
    onChatMinimized: () => {
      if (!wanted.bubble) api()?.hideWidget?.();
    },
    onBlocked: failOpen,
  };
}

function applyWanted(api: TawkApi) {
  if (typeof api.hideWidget !== "function") return; // still loading: onLoad applies it
  if (wanted.open) {
    wanted.open = false;
    clearTimeout(startTimer);
    api.showWidget?.();
    api.maximize?.();
    return;
  }
  if (wanted.bubble) api.showWidget?.();
  else api.hideWidget();
}

/** Landing page: the bubble shows. */
export function showChatBubble(win: Window, doc: Document, config: TawkConfig | null) {
  if (!config) return;
  wanted.bubble = true;
  loadTawk(win, doc, config, undefined, pageHooks(win));
  applyWanted((win as TawkWindow).Tawk_API!);
}

/** Manager screens: no bubble. Loads nothing if the chat isn't on the page. */
export function hideChatBubble(win: Window) {
  wanted.bubble = false;
  const api = (win as TawkWindow).Tawk_API;
  if (api) applyWanted(api);
}

/**
 * "Chat with support": opens the chat window, naming the manager when signed.
 * `onFail` runs once if the chat is blocked or doesn't start in time.
 */
export function openSupportChat(
  win: Window,
  doc: Document,
  config: TawkConfig | null,
  visitor?: TawkVisitor,
  onFail?: () => void,
) {
  if (!config) return;
  wanted.bubble = false;
  wanted.open = true;
  wanted.onFail = onFail;
  clearTimeout(startTimer);
  startTimer = setTimeout(failOpen, CHAT_START_MS);
  loadTawk(win, doc, config, visitor, pageHooks(win));
  applyWanted((win as TawkWindow).Tawk_API!);
}

/**
 * Phones and older iPads. Tawk on the page itself goes full screen there and
 * locks the page behind it (position: fixed on <body>), so phones get
 * Linara's own chat window instead (chat-panel.ts), with Tawk inside a frame.
 * Desktops keep Tawk's small window. Phone browsers are told apart by the
 * usual user-agent signs, the ones Tawk's full-screen mode was seen to follow.
 */
export function isPhoneBrowser(
  userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent,
): boolean {
  return /Android|iPhone|iPad|iPod|webOS|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
}

/** Tests only: forget what earlier pages wanted. */
export function resetChatForTests() {
  wanted.bubble = true;
  wanted.open = false;
  wanted.onFail = undefined;
  clearTimeout(startTimer);
}
