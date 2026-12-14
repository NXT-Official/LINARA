import {
  CHAT_START_MS,
  loadTawk,
  type TawkConfig,
  type TawkVisitor,
  type TawkWindow,
} from "./tawk";

/**
 * Linara's own chat window for phones, with Tawk running inside a frame.
 *
 * Tawk on the page itself goes full screen on a phone and locks the page
 * behind it (position: fixed on <body>, a #max-widget history entry), which
 * left the dashboard misplaced. Inside this frame Tawk fills the window it is
 * given and the page is never touched. On a phone the window is large but not
 * the whole screen; from the sm breakpoint (tablets) it is a small window in
 * the bottom right corner.
 *
 * The frame is an empty same-origin document, so Tawk keeps the visitor it
 * already knows, and stays alive while closed: reopening shows the same chat.
 */

const PANEL = "data-linara-chat-panel";
const SCRIM = "data-linara-chat-scrim";
/** A little longer than the closing transition, so it finishes before the window is hidden. */
const HIDE_AFTER_MS = 240;

const SCRIM_CLASS =
  "fixed inset-0 z-[69] bg-[rgb(20_28_22/0.32)] opacity-0 pointer-events-none transition-opacity duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] data-[state=open]:opacity-100 data-[state=open]:pointer-events-auto motion-reduce:transition-none sm:hidden";

const PANEL_CLASS =
  "fixed z-[70] inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] h-[min(85dvh,44rem)] overflow-hidden rounded-[20px] border border-neutral-tint bg-white shadow-lift origin-bottom-right opacity-0 translate-y-4 scale-[0.98] pointer-events-none transition-[opacity,translate,scale] duration-[180ms] ease-[cubic-bezier(0.4,0,1,1)] data-[state=open]:opacity-100 data-[state=open]:translate-y-0 data-[state=open]:scale-100 data-[state=open]:pointer-events-auto data-[state=open]:duration-[260ms] data-[state=open]:ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:translate-y-0 motion-reduce:scale-100 motion-reduce:transition-opacity sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[24rem] sm:h-[min(80dvh,38rem)]";

type Panel = {
  win: Window;
  doc: Document;
  root: HTMLElement;
  scrim: HTMLElement;
  frame: HTMLIFrameElement;
  config: TawkConfig;
  visitor?: TawkVisitor;
  returnFocus: HTMLElement | null;
  hideTimer?: number;
  /** Tawk is running inside the frame. */
  started?: boolean;
  startTimer?: number;
  onFail?: () => void;
  onKey: (e: KeyboardEvent) => void;
};

let panel: Panel | null = null;

/**
 * Opens the chat window (building it the first time), with Tawk's chat open inside.
 * If the chat is blocked or doesn't start in time, the empty window closes and
 * `onFail` says so.
 */
export function openChatPanel(
  win: Window,
  doc: Document,
  config: TawkConfig | null,
  visitor: TawkVisitor | undefined,
  label: string,
  onFail?: () => void,
): void {
  if (!config) return;
  const p = panel ?? (panel = build(win, doc, config, label));
  p.config = config;
  if (visitor) p.visitor = visitor;
  p.onFail = onFail;
  win.clearTimeout(p.startTimer);
  if (!p.started) p.startTimer = win.setTimeout(() => failOpen(p), CHAT_START_MS);

  const active = doc.activeElement;
  p.returnFocus = active instanceof HTMLElement && !p.root.contains(active) ? active : null;
  if (p.hideTimer !== undefined) {
    win.clearTimeout(p.hideTimer);
    p.hideTimer = undefined;
  }
  p.root.hidden = false;
  p.scrim.hidden = false;
  void p.root.offsetWidth; // start the transition from the closed state
  p.root.dataset.state = "open";
  p.scrim.dataset.state = "open";
  doc.removeEventListener("keydown", p.onKey);
  doc.addEventListener("keydown", p.onKey);

  startTawk(p);
  // Already loaded (a reopen): Tawk's own onLoad won't run again.
  const api = (p.frame.contentWindow as TawkWindow | null)?.Tawk_API;
  if (typeof api?.maximize === "function") api.maximize();
  p.frame.focus();
}

/** Only while it is open: someone who already closed it isn't waiting for it. */
function failOpen(p: Panel) {
  p.win.clearTimeout(p.startTimer);
  if (p.started || p.root.dataset.state !== "open") return;
  closeChatPanel(p.doc);
  p.onFail?.();
}

/** Slides the window away, then hides it. The chat inside keeps running. */
export function closeChatPanel(doc: Document): void {
  const p = panel;
  if (!p || p.doc !== doc || p.root.dataset.state !== "open") return;
  p.root.dataset.state = "closed";
  p.scrim.dataset.state = "closed";
  doc.removeEventListener("keydown", p.onKey);
  p.hideTimer = p.win.setTimeout(() => {
    p.root.hidden = true;
    p.scrim.hidden = true;
    p.hideTimer = undefined;
  }, HIDE_AFTER_MS);
  p.returnFocus?.focus();
  p.returnFocus = null;
}

function build(win: Window, doc: Document, config: TawkConfig, label: string): Panel {
  const scrim = doc.createElement("div");
  scrim.setAttribute(SCRIM, "");
  scrim.setAttribute("aria-hidden", "true");
  scrim.className = SCRIM_CLASS;
  scrim.dataset.state = "closed";
  scrim.addEventListener("click", () => closeChatPanel(doc));

  const root = doc.createElement("div");
  root.setAttribute(PANEL, "");
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", label);
  root.className = PANEL_CLASS;
  root.dataset.state = "closed";

  const frame = doc.createElement("iframe");
  frame.title = label;
  frame.className = "block h-full w-full border-0 bg-white";
  root.appendChild(frame);
  doc.body.append(scrim, root);

  const p: Panel = {
    win,
    doc,
    root,
    scrim,
    frame,
    config,
    returnFocus: null,
    onKey: (e) => {
      if (e.key === "Escape") closeChatPanel(doc);
    },
  };
  // Some browsers swap the frame's first empty document for a fresh one when
  // it finishes "loading": start Tawk again in the new one.
  frame.addEventListener("load", () => {
    if (panel === p && p.root.dataset.state === "open") startTawk(p);
  });
  return p;
}

/** Puts Tawk into the frame's document (once per document). */
function startTawk(p: Panel) {
  const fwin = p.frame.contentWindow as TawkWindow | null;
  const fdoc = p.frame.contentDocument;
  if (!fwin || !fdoc?.head) return;
  if (!fdoc.querySelector('meta[name="viewport"]')) {
    const meta = fdoc.createElement("meta");
    meta.name = "viewport";
    meta.content = "width=device-width, initial-scale=1";
    fdoc.head.appendChild(meta);
  }
  loadTawk(fwin, fdoc, p.config, p.visitor, {
    onLoad: () => {
      p.started = true;
      p.win.clearTimeout(p.startTimer);
      fwin.Tawk_API?.maximize?.();
    },
    onBlocked: () => failOpen(p),
    onChatMinimized: () => closeChatPanel(p.doc),
  });
}

/** Tests only: drop the window so each test builds its own. */
export function resetChatPanelForTests(): void {
  if (panel) {
    panel.doc.removeEventListener("keydown", panel.onKey);
    if (panel.hideTimer !== undefined) panel.win.clearTimeout(panel.hideTimer);
    panel.win.clearTimeout(panel.startTimer);
  }
  panel = null;
}
