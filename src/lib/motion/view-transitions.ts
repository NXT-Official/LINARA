import { flushSync } from "react-dom";

import { arriveStill, leavePublicPage } from "./public-motion";

/**
 * Page and view changes with the View Transitions API. Feature-detected: where
 * `document.startViewTransition` is missing, or throws, the change happens at
 * once, exactly as it would without this module. styles.css ("View
 * transitions") holds the animations; this file only decides the kind and
 * the direction, written on <html> as `data-vt` and `--vt-dir` for the
 * duration of one transition.
 *
 * Kinds: "page" (one of the five pages to another), "push"/"pop" (a detail
 * page such as a member's money page, and back), "swap" (sub-tabs, Segmented),
 * "day" (previous/next day or month), "step" (sign-up steps), "slide" (the
 * landing page's phones). The public pages' own comings and goings are in
 * public-motion.ts.
 *
 * Browser back/forward (popstate, a "traverse") never animates: on iOS the
 * system swipe-back already animates the page, and a second animation would
 * play on top of it.
 */
export type VtKind = "page" | "push" | "pop" | "swap" | "day" | "step" | "slide";

export interface VtOptions {
  kind: VtKind;
  /** 1: forward (content enters from the right), -1: back. */
  dir?: 1 | -1;
  /** Only this element moves (it gets `view-transition-name: swap-panel`); the page stays put. */
  panel?: HTMLElement | null;
  /** The control that started it stays put and live (its indicator glides). */
  control?: HTMLElement | null;
  /** A route change: the new page starts at the top (set by the router hook). */
  resetScroll?: boolean;
}

type Doc = Document & {
  startViewTransition?: (update: () => unknown) => {
    finished: Promise<unknown>;
    ready: Promise<unknown>;
    updateCallbackDone: Promise<unknown>;
  };
};

let seq = 0;

function pageElement(): HTMLElement | null {
  // The sign-up frame names one element for the phone and another for lg.
  const wide = typeof matchMedia === "function" && matchMedia("(min-width: 1024px)").matches;
  const skip = wide ? "phone" : "desktop";
  for (const el of document.querySelectorAll<HTMLElement>('[data-vt-name="page"]')) {
    if (el.dataset.vtScope !== skip) return el;
  }
  return null;
}

/** Top of the page element in the document (independent of scrolling). */
function pageTop(): number | null {
  const el = pageElement();
  if (!el) return null;
  return el.getBoundingClientRect().top + window.scrollY;
}

/**
 * Runs `update` inside a view transition of `kind`. Returns a promise that
 * settles when the update has run (with or without a transition). Never
 * throws because of the API: if it is missing or throws, `update` runs alone.
 */
export function runViewTransition(
  update: () => unknown,
  { kind, dir = 1, panel, control, resetScroll = false }: VtOptions,
): Promise<void> {
  const doc = (typeof document !== "undefined" ? document : null) as Doc | null;
  if (!doc || typeof doc.startViewTransition !== "function" || doc.hidden) {
    return Promise.resolve(update()).then(() => undefined);
  }
  const root = doc.documentElement;
  const run = ++seq;
  // Where the old page is on screen now, so its picture can start from there.
  const viewTop = pageElement()?.getBoundingClientRect().top ?? null;
  root.dataset.vt = kind;
  root.style.setProperty("--vt-dir", String(dir));
  root.style.setProperty("--vt-dy", "0px");
  panel?.setAttribute("data-vt-swap", "");
  control?.setAttribute("data-vt-control", "");
  const cleanup = () => {
    if (run !== seq) return;
    delete root.dataset.vt;
    root.style.removeProperty("--vt-dir");
    root.style.removeProperty("--vt-dy");
    panel?.removeAttribute("data-vt-swap");
    control?.removeAttribute("data-vt-control");
  };
  let ran = false;
  const wrapped = async () => {
    ran = true;
    await update();
    if (run !== seq || !resetScroll) return;
    // A new page starts at the top (the router resets the scroll after this;
    // doing it here means the picture is taken where the page will be).
    window.scrollTo(0, 0);
    const top = pageTop();
    if (viewTop !== null && top !== null) {
      root.style.setProperty("--vt-dy", `${Math.round(viewTop - top)}px`);
    }
  };
  let vt: ReturnType<NonNullable<Doc["startViewTransition"]>>;
  try {
    vt = doc.startViewTransition(wrapped);
  } catch {
    cleanup();
    return ran ? Promise.resolve() : Promise.resolve(update()).then(() => undefined);
  }
  // A transition that is skipped (another one started, the tab hid) rejects
  // `ready`; that is not an error for the app.
  vt.ready.catch(() => {});
  vt.finished.then(cleanup, cleanup);
  return vt.updateCallbackDone.then(() => undefined);
}

/* ------------------------------------------------------------ In-page swaps */

/**
 * A view switched in place by state (Segmented, the day and month arrows):
 * the React update runs synchronously inside the transition. Without the API
 * it is a plain call.
 */
export function swapView(update: () => void, opts: VtOptions): void {
  const doc = (typeof document !== "undefined" ? document : null) as Doc | null;
  if (!doc || typeof doc.startViewTransition !== "function") {
    update();
    return;
  }
  void runViewTransition(() => flushSync(update), opts).catch(() => {});
}

/**
 * The header's sub-tabs change the URL; the router then runs the transition.
 * The tab says which way it moved just before it navigates, and the router
 * picks that up (within a second; otherwise it is stale and ignored).
 */
let pendingSwap: { dir: 1 | -1; at: number } | null = null;

export function announceSwap(dir: 1 | -1): void {
  pendingSwap = { dir, at: Date.now() };
}

function takeSwap(): { dir: 1 | -1 } | null {
  const p = pendingSwap;
  pendingSwap = null;
  return p && Date.now() - p.at < 1000 ? p : null;
}

/* ------------------------------------------------- The new page's first frame */

/**
 * The router's commit can resolve before React has drawn the new page; a
 * picture taken then would show an empty or half-drawn well that swaps a
 * moment later (a flicker). The app shell reports each location once React
 * has committed it (`markPageRendered`, from a layout effect), and a page
 * transition waits for that before its "new" picture, never longer than
 * `RENDER_WAIT_MS` so a navigation is never held up.
 */
export const RENDER_WAIT_MS = 150;
let renderedHref: string | null = null;
const renderWaiters = new Set<{ href: string; done: () => void }>();

export function markPageRendered(href: string): void {
  renderedHref = href;
  for (const w of [...renderWaiters]) {
    if (w.href === href) {
      renderWaiters.delete(w);
      w.done();
    }
  }
}

/** Resolves once `href` has been drawn, or after `ms` at the latest. */
export function waitForPageRender(href: string, ms: number = RENDER_WAIT_MS): Promise<void> {
  if (renderedHref === href) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const w = {
      href,
      done: () => {
        clearTimeout(timer);
        resolve();
      },
    };
    const timer = setTimeout(() => {
      renderWaiters.delete(w);
      resolve();
    }, ms);
    renderWaiters.add(w);
  });
}

/* ------------------------------------------------------- Router navigations */

export interface NavLocation {
  pathname: string;
  search: Record<string, unknown>;
  href?: string;
}

/** The five pages, in bar order. */
export const NAV_ORDER = [
  "/manager/pass",
  "/manager/schedule",
  "/manager/pantry",
  "/manager/money",
  "/manager/people",
] as const;

/** The sign-up steps, in order ("" is "Which one are you?"). */
export const STEP_ORDER = ["", "household", "join", "kasambahay"] as const;

function navIndex(pathname: string): number {
  const clean = pathname.replace(/\/+$/, "");
  return NAV_ORDER.findIndex((p) => clean === p || clean.startsWith(`${p}/`));
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/**
 * What kind of transition a navigation gets, or null for none. Pure.
 * `swap` says a sub-tab started it (and which way it moved).
 */
export function classifyNavigation(
  from: NavLocation | undefined,
  to: NavLocation,
  swap: { dir: 1 | -1 } | null = null,
): { kind: VtKind; dir: 1 | -1 } | null {
  if (!from) return null;
  const a = navIndex(from.pathname);
  const b = navIndex(to.pathname);
  if (a >= 0 && b >= 0 && a !== b) return { kind: "page", dir: b > a ? 1 : -1 };
  const samePath = from.pathname.replace(/\/+$/, "") === to.pathname.replace(/\/+$/, "");
  if (!samePath) return null;
  if (b === NAV_ORDER.indexOf("/manager/money")) {
    const was = str(from.search.helper);
    const now = str(to.search.helper);
    if (!was && now) return { kind: "push", dir: 1 };
    if (was && !now) return { kind: "pop", dir: -1 };
  }
  if (to.pathname.replace(/\/+$/, "") === "/signup") {
    const i = STEP_ORDER.indexOf(str(from.search.step) as (typeof STEP_ORDER)[number]);
    const j = STEP_ORDER.indexOf(str(to.search.step) as (typeof STEP_ORDER)[number]);
    if (i >= 0 && j >= 0 && i !== j) return { kind: "step", dir: j > i ? 1 : -1 };
    return null;
  }
  if (swap && from.search.tab !== to.search.tab) return { kind: "swap", dir: swap.dir };
  return null;
}

type HistoryAction = { type: string };

export interface RouterLike {
  history: { subscribe: (cb: (opts: { action: HistoryAction }) => void) => () => void };
  startViewTransition: (fn: () => Promise<void>) => unknown;
  latestLocation: NavLocation;
  state: { resolvedLocation?: NavLocation; location: NavLocation };
}

/** Back, Forward or a jump in the history: the browser's own navigation. */
export function isTraverse(action: HistoryAction | null | undefined): boolean {
  return !!action && (action.type === "BACK" || action.type === "FORWARD" || action.type === "GO");
}

/**
 * Takes over the router's view-transition hook (`router.startViewTransition`,
 * which it calls around every route commit). Returns an uninstall function.
 */
export function installRouterTransitions(router: RouterLike): () => void {
  if (typeof window === "undefined") return () => {};
  let lastAction: HistoryAction | null = null;
  // Fires synchronously when the history changes, before the route loads.
  const unsubscribe = router.history.subscribe(({ action }) => {
    lastAction = action;
  });
  // Belt and braces: a popstate the history did not report still counts.
  const onPop = () => {
    lastAction = { type: "BACK" };
  };
  window.addEventListener("popstate", onPop);
  const original = router.startViewTransition;
  router.startViewTransition = (fn: () => Promise<void>) => {
    const action = lastAction;
    lastAction = null;
    const swap = takeSwap();
    if (isTraverse(action)) {
      arriveStill();
      return fn();
    }
    const from = router.state.resolvedLocation ?? router.state.location;
    const to = router.latestLocation;
    const kind = classifyNavigation(from, to, swap);
    if (!kind) return leavePublicPage(from.pathname, to.pathname, fn) ?? fn();
    return runViewTransition(
      async () => {
        await fn();
        // The "new" picture is taken when the new page has drawn its first
        // frame (its cached content or its skeleton), not an empty well.
        if (to.href) await waitForPageRender(to.href);
      },
      { ...kind, resetScroll: true },
    );
  };
  return () => {
    unsubscribe();
    window.removeEventListener("popstate", onPop);
    router.startViewTransition = original;
  };
}
