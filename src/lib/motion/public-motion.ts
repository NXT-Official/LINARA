import { type CSSProperties, type RefObject, useEffect, useRef, useState } from "react";

/**
 * Motion for the pages people see before they are in: the landing page,
 * sign-in and sign-up, privacy and terms. Pieces marked with `slide()` come
 * down into place when the page opens (further down the landing page, when
 * they are scrolled to) and go up and away before the next page opens.
 * styles.css ("Public pages") holds the animations; this file says when.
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

/** Back and Forward: the browser may animate the page itself, so the next page just appears. */
export function arriveStill(): void {
  arrival = "still";
}

/**
 * Marks one piece. `order` is its turn (0 first), `from` how far above its
 * place it starts (px, or any CSS length). "card" is the form, "panel" a whole coloured panel.
 */
export function slide(order = 0, from?: number | string, kind: "" | "card" | "panel" = "") {
  return {
    "data-slide": kind,
    style: {
      "--slide-i": order,
      ...(from === undefined ? {} : { "--slide-y": typeof from === "number" ? `${from}px` : from }),
    } as CSSProperties,
  };
}

function reducedMotion(): boolean {
  return !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Spread on the page's outermost element. */
export function usePublicMotion(page: PublicPage): {
  ref: RefObject<HTMLDivElement | null>;
  "data-public": PublicPage;
  "data-arrive": Arrival;
} {
  const ref = useRef<HTMLDivElement>(null);
  const [arrive] = useState(arrival);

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
    const waiting = [...root.querySelectorAll<HTMLElement>("[data-slide]")].filter(
      (el) => el.getBoundingClientRect().top > window.innerHeight,
    );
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
  if (!root) return null;
  const run = ++leaving;
  root.dataset.leave = arrival;
  return (async () => {
    try {
      if (!document.hidden) await settled(root);
      await commit();
    } finally {
      // The old page is gone by now. If it isn't (the change was called off), show it again.
      if (run === leaving) delete root.dataset.leave;
    }
  })();
}
