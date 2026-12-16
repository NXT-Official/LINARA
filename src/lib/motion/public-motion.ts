import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

/**
 * Motion for the pages people see before they are in: the landing page,
 * sign-in and sign-up, privacy and terms. Marked pieces arrive when the page
 * opens (further down the landing page, when they are scrolled to): `slide()`
 * comes down into place, and the landing page mixes in the other ways below.
 * However they came, they all go up and away before the next page opens.
 * styles.css ("Public pages") holds the animations; this file says when.
 *
 * Between the home page and sign-in the green stays (`data-green`: the disc
 * behind the phone, the panel beside the form). It waits while the rest
 * leaves, then glides to its place on the next page, so the screen is never
 * empty in between.
 *
 * Nothing here can hide content for good: a piece waits out of sight only
 * after this code has run and is watching for it, and a page that stays
 * after all is put back.
 */
export type PublicPage = "landing" | "auth" | "reading";

/** "all": everything slides in. "card": only the form (sign-in to sign-up). "still": nothing (Back). */
type Arrival = "all" | "card" | "still";

/** A navigation never waits longer than this for the old page to leave. */
export const LEAVE_MAX_MS = 400;

const AUTH_PATHS = ["/login", "/signup", "/reset-password", "/email-confirmed"];
const clean = (pathname: string) => pathname.replace(/\/+$/, "") || "/";

let arrival: Arrival = "all";
let leaving = 0;

/** At this size a disc fills the box it fitted into, corners and all (a little over the square root of 2). */
const FILLS = 1.42;

/** The glide starts once frames have come on time for this long (not a count: screens differ), or at the latest. */
const STEADY_MS = 60;
const STEADY_MAX_MS = 600;

/**
 * Runs `go` once the browser is drawing steadily. Some stop for a quarter of a
 * second when a new page opens, and would skip most of the glide. Returns a stop.
 */
function whenSteady(go: () => void): () => void {
  let frame = 0;
  let last = -1;
  let since = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
  };
  const start = () => {
    stop();
    go();
  };
  const timer = window.setTimeout(start, STEADY_MAX_MS);
  const look = (now: number) => {
    if (last < 0 || now - last > 40) since = now;
    last = now;
    if (now - since >= STEADY_MS) start();
    else frame = requestAnimationFrame(look);
  };
  frame = requestAnimationFrame(look);
  return stop;
}

/** Where the green was when the last page went, for the page it is handed to. */
let carry: { to: PublicPage; box: DOMRect; round: boolean; at: number } | null = null;
/** Older than this, the next page did not come from that change. */
const CARRY_MAX_MS = 1500;
const GLIDE: KeyframeAnimationOptions = {
  duration: 480,
  // Gathers speed, then settles: the green has to be seen travelling.
  easing: "cubic-bezier(0.6, 0, 0.2, 1)",
  fill: "both",
};

/** Back and Forward: the browser may animate the page itself, so the next page just appears. */
export function arriveStill(): void {
  arrival = "still";
  carry = null;
}

/** "card" is the form, "panel" a whole coloured panel; the rest are ways to arrive. */
type Kind = "" | "card" | "panel" | "fade" | "left" | "right" | "up" | "grow" | "plain";

/**
 * Marks one piece, which comes down into place. `order` is its turn (0 first), `from` how far above its
 * place it starts (px, or any CSS length).
 */
export function slide(order = 0, from?: number | string, kind: Kind = "") {
  return {
    "data-slide": kind,
    style: {
      "--slide-i": order,
      ...(from === undefined ? {} : { "--slide-y": typeof from === "number" ? `${from}px` : from }),
    } as CSSProperties,
  };
}

/** Appears where it stands. */
export const fade = (order = 0) => slide(order, undefined, "fade");
/** Swipes in from the left, or from the right. */
export const fromLeft = (order = 0) => slide(order, undefined, "left");
export const fromRight = (order = 0) => slide(order, undefined, "right");
/** Comes up into place. */
export const fromBelow = (order = 0) => slide(order, undefined, "up");
/** Grows to its size. */
export const grow = (order = 0) => slide(order, undefined, "grow");
/** Is simply there; it only leaves with the page. */
export const plain = () => slide(0, undefined, "plain");

function reducedMotion(): boolean {
  return !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

const greenOf = (root: HTMLElement) => root.querySelector<HTMLElement>("[data-green]");

/** The page the green goes to, or null when this change doesn't carry it. */
function carriesTo(root: HTMLElement, to: string): PublicPage | null {
  if (document.hidden || reducedMotion() || typeof root.animate !== "function") return null;
  if (!greenOf(root)) return null;
  if (root.dataset.public === "landing" && AUTH_PATHS.includes(clean(to))) return "auth";
  if (root.dataset.public === "auth" && clean(to) === "/") return "landing";
  return null;
}

/** The green on screen; scrolled past it, a disc that comes up as the page leaves. */
function holdGreen(root: HTMLElement): { el: HTMLElement; round: boolean; drop: () => void } {
  root.dataset.hold = "";
  const green = greenOf(root)!;
  const box = green.getBoundingClientRect();
  if (box.bottom > 80 && box.top < window.innerHeight - 80)
    return {
      el: green,
      round: root.dataset.public === "landing",
      drop: () => delete root.dataset.hold,
    };
  const disc = document.createElement("div");
  disc.setAttribute("aria-hidden", "true");
  disc.dataset.riseLayer = "";
  root.append(disc);
  const rise = disc.animate([{ transform: "translateY(100vh)" }, { transform: "none" }], {
    ...GLIDE,
    duration: 320,
    easing: "cubic-bezier(0.22, 0.85, 0.3, 1)",
  });
  rise.finished.catch(() => {});
  return {
    el: disc,
    round: true,
    drop: () => {
      rise.cancel();
      disc.remove();
      delete root.dataset.hold;
    },
  };
}

/**
 * Takes the green from where the last page left it to its place on this one.
 * A copy glides behind the page's content, so no text is stretched; the real
 * one takes over at the end. It is a disc in a box
 * that clips it: grown to `FILLS` it is the panel, at its own size the disc.
 */
function glideGreen(root: HTMLElement, from: NonNullable<typeof carry>): (() => void) | undefined {
  const green = greenOf(root);
  if (!green) return;
  root.dataset.carry = "";
  green.dataset.carried = "";
  root.dataset.after = "green";
  const base = root.getBoundingClientRect();
  const box = green.getBoundingClientRect();
  if (!box.width || !box.height) {
    delete root.dataset.carry;
    return;
  }
  const left = box.left - base.left;
  const top = box.top - base.top;
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.dataset.carryLayer = "";
  const shape = document.createElement("div");
  Object.assign(shape.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
  if (root.dataset.public === "auth")
    shape.style.borderRadius = getComputedStyle(green).borderRadius;
  const disc = document.createElement("span");
  shape.append(disc);
  layer.append(shape);
  root.append(layer);

  const running = [
    shape.animate(
      [
        {
          transform: `translate(${from.box.left - left}px, ${from.box.top - top}px) scale(${from.box.width / box.width}, ${from.box.height / box.height})`,
        },
        { transform: "none" },
      ],
      GLIDE,
    ),
    disc.animate(
      [
        { transform: `scale(${from.round ? 1 : FILLS})` },
        { transform: `scale(${root.dataset.public === "auth" ? FILLS : 1})` },
      ],
      GLIDE,
    ),
  ];
  // The rest of the page waits with it (styles.css).
  root.dataset.carry = "wait";
  for (const a of running) a.pause();
  const stopWaiting = whenSteady(() => {
    root.dataset.carry = "";
    for (const a of running) a.play();
  });
  // Stopped early, the green stays on hand: React may mount the same page again (StrictMode).
  let stopped = false;
  const done = () => {
    layer.remove();
    delete root.dataset.carry;
  };
  void Promise.allSettled(running.map((a) => a.finished)).then(() => {
    if (stopped) return;
    if (carry === from) carry = null;
    done();
  });
  return () => {
    stopped = true;
    stopWaiting();
    for (const a of running) a.cancel();
    done();
  };
}

/** Spread on the page's outermost element. */
export function usePublicMotion(page: PublicPage): {
  ref: RefObject<HTMLDivElement | null>;
  "data-public": PublicPage;
  "data-arrive": Arrival;
} {
  const ref = useRef<HTMLDivElement>(null);
  const [arrive] = useState(arrival);

  // Before the first paint, so the green is never seen to jump.
  useLayoutEffect(() => {
    const from = carry;
    if (!ref.current || !from || from.to !== page) return;
    if (performance.now() - from.at > CARRY_MAX_MS) return;
    return glideGreen(ref.current, from);
  }, [page]);

  // What is below the screen waits there, and slides in when it is reached.
  useEffect(() => {
    const root = ref.current;
    if (!root || arrive === "still") return;
    if (typeof IntersectionObserver === "undefined" || reducedMotion()) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting, boundingClientRect } of entries) {
          const el = target as HTMLElement;
          if (isIntersecting) el.dataset.seen = "in";
          // Jumped past it (a link to a later section): no show for scrolling back up.
          else if (boundingClientRect.bottom < 0) el.dataset.seen = "past";
          else continue;
          observer.unobserve(el);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    const waiting = [
      ...root.querySelectorAll<HTMLElement>('[data-slide]:not([data-slide="plain"])'),
    ].filter((el) => el.getBoundingClientRect().top > window.innerHeight);
    for (const el of waiting) {
      el.dataset.seen = "wait";
      observer.observe(el);
    }
    return () => {
      observer.disconnect();
      for (const el of waiting) if (el.dataset.seen === "wait") delete el.dataset.seen;
    };
  }, [arrive]);

  return { ref, "data-public": page, "data-arrive": arrive };
}

function settled(root: HTMLElement): Promise<unknown> {
  const out = (root.getAnimations?.({ subtree: true }) ?? []).filter((a) =>
    (a as CSSAnimation).animationName?.startsWith("slide-out"),
  );
  if (out.length === 0) return Promise.resolve();
  let timer = 0;
  return Promise.race([
    Promise.allSettled(out.map((a) => a.finished)),
    new Promise((resolve) => {
      timer = window.setTimeout(resolve, LEAVE_MAX_MS);
    }),
  ]).finally(() => window.clearTimeout(timer));
}

/**
 * Runs a route change from a public page to another page: the page on screen
 * slides up, then `commit` swaps the pages. Returns null, having done
 * nothing, when the page on screen is not a public one or stays.
 */
export function leavePublicPage(
  from: string,
  to: string,
  commit: () => Promise<void>,
): Promise<void> | null {
  const root = document.querySelector<HTMLElement>("[data-public]");
  if (clean(from) === clean(to)) return null;
  // Between sign-in pages the green panel and its cards are the same: only the form changes.
  const sameFrame = root?.dataset.public === "auth" && AUTH_PATHS.includes(clean(to));
  arrival = sameFrame ? "card" : "all";
  carry = null;
  if (!root) return null;
  const run = ++leaving;
  root.dataset.leave = arrival;
  const next = carriesTo(root, to);
  const held = next ? holdGreen(root) : null;
  return (async () => {
    try {
      if (!document.hidden) await settled(root);
      if (next && held && run === leaving) {
        const { el, round } = held;
        carry = { to: next, box: el.getBoundingClientRect(), round, at: performance.now() };
      }
      await commit();
    } catch (error) {
      if (run === leaving) carry = null;
      throw error;
    } finally {
      held?.drop();
      // The old page is gone by now. If it isn't (the change was called off), show it again.
      if (run === leaving) delete root.dataset.leave;
    }
  })();
}
