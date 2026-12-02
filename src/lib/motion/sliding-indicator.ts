import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/**
 * One indicator that glides between the items of a group (the bottom bar's
 * pill, the top bar's pill, the sub-tabs' underline, the Segmented thumb).
 *
 * The container is `position: relative` and holds one `.slide-indicator`
 * element as a direct child. The hook measures the element `selector` finds
 * inside the container (the chosen item, or a slot inside it), then places
 * the indicator over it with `translate(x, y) scaleX(s)` from its left edge:
 * the width is written once per change and the move itself is a transform
 * transition, so a second change mid-flight starts from where the indicator
 * is on screen (interruptible). Positions are physical (left/top), so they
 * are right in either writing direction.
 *
 * - No animation on the first placement, on resize, on font load, on a
 *   language change or when items come and go: only a change of `selected`
 *   animates. Until it is placed the container has no `data-indicator-ready`,
 *   so the chosen item keeps its own fill (the server render, a test).
 * - Recomputes when the container or any item changes size (ResizeObserver),
 *   and when fonts finish loading.
 * - Reads all geometry first, then writes; one style flush per selection
 *   change, nothing per frame.
 */
export interface SlidingIndicatorOptions {
  containerRef: RefObject<HTMLElement | null>;
  indicatorRef: RefObject<HTMLElement | null>;
  /** Finds the element to cover, inside the container: `[aria-checked="true"]`. */
  selector: string;
  /** What is chosen; a change animates. */
  selected: string | undefined;
  /** Anything else that can move the items (their keys, labels); a change re-measures without animating. */
  layoutKey?: string;
}

type Box = { x: number; y: number; w: number; h: number };

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function measure(container: HTMLElement, target: HTMLElement): Box {
  const c = container.getBoundingClientRect();
  const r = target.getBoundingClientRect();
  return {
    x: r.left - c.left + container.scrollLeft - container.clientLeft,
    y: r.top - c.top + container.scrollTop - container.clientTop,
    w: r.width,
    h: r.height,
  };
}

function sameBox(a: Box, b: Box): boolean {
  return (
    Math.abs(a.x - b.x) < 0.5 &&
    Math.abs(a.y - b.y) < 0.5 &&
    Math.abs(a.w - b.w) < 0.5 &&
    Math.abs(a.h - b.h) < 0.5
  );
}

/** Where the indicator is on screen right now (mid-transition included), or null. */
function currentBox(el: HTMLElement, last: Box): Box | null {
  if (typeof getComputedStyle !== "function" || typeof DOMMatrixReadOnly === "undefined") {
    return null;
  }
  const t = getComputedStyle(el).transform;
  if (!t || t === "none") return null;
  try {
    const m = new DOMMatrixReadOnly(t);
    return { x: m.e, y: m.f, w: last.w * m.a, h: last.h };
  } catch {
    return null;
  }
}

function place(el: HTMLElement, box: Box, scale = 1) {
  el.style.width = `${box.w}px`;
  el.style.height = `${box.h}px`;
  el.style.transform =
    scale === 1
      ? `translate(${box.x}px, ${box.y}px)`
      : `translate(${box.x}px, ${box.y}px) scaleX(${scale})`;
}

export function useSlidingIndicator({
  containerRef,
  indicatorRef,
  selector,
  selected,
  layoutKey,
}: SlidingIndicatorOptions): void {
  const last = useRef<Box | null>(null);
  const lastSelected = useRef<string | undefined>(undefined);

  // Place without animating (first paint, resize, fonts, items changed).
  const snap = useRef<() => void>(() => {});
  snap.current = () => {
    const container = containerRef.current;
    const el = indicatorRef.current;
    if (!container || !el) return;
    const target = container.querySelector<HTMLElement>(selector);
    if (!target) {
      container.removeAttribute("data-indicator-ready");
      last.current = null;
      return;
    }
    const box = measure(container, target);
    if (box.w <= 0) return;
    // Already there (a resize that did not move it, or the glide in flight): leave it.
    if (last.current && sameBox(last.current, box)) return;
    el.style.transition = "none";
    place(el, box);
    last.current = box;
    container.setAttribute("data-indicator-ready", "");
  };

  useIsoLayoutEffect(() => {
    const container = containerRef.current;
    const el = indicatorRef.current;
    if (!container || !el) return;
    const prev = last.current;
    const changed = lastSelected.current !== undefined && lastSelected.current !== selected;
    lastSelected.current = selected;
    const target = container.querySelector<HTMLElement>(selector);
    if (!prev || !changed || !target) {
      snap.current();
      return;
    }
    // Read: the new box and where the indicator is on screen now.
    const next = measure(container, target);
    if (next.w <= 0) return;
    const from = currentBox(el, prev) ?? prev;
    // Write: jump to the new width drawn at the old place (scaleX), flush once,
    // then let the transition carry it to the new place.
    el.style.transition = "none";
    place(el, { ...next, x: from.x, y: from.y }, from.w / next.w);
    void el.getBoundingClientRect();
    el.style.transition = "";
    el.style.willChange = "transform";
    place(el, next);
    last.current = next;
    container.setAttribute("data-indicator-ready", "");
  }, [selected, selector, layoutKey, containerRef, indicatorRef]);

  // will-change only while moving.
  useEffect(() => {
    const el = indicatorRef.current;
    if (!el) return;
    const done = (e: TransitionEvent) => {
      if (e.target === el) el.style.willChange = "";
    };
    el.addEventListener("transitionend", done);
    el.addEventListener("transitioncancel", done);
    return () => {
      el.removeEventListener("transitionend", done);
      el.removeEventListener("transitioncancel", done);
    };
  }, [indicatorRef]);

  // Re-measure (no animation) when anything changes size, and when fonts load.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let frame = 0;
    const schedule = () => {
      if (typeof requestAnimationFrame !== "function") return snap.current();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => snap.current());
    };
    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(schedule);
      ro.observe(container);
      for (const child of Array.from(container.children)) {
        if (child !== indicatorRef.current) ro.observe(child);
      }
    }
    let alive = true;
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    fonts?.ready?.then(() => {
      if (alive) schedule();
    });
    return () => {
      alive = false;
      ro?.disconnect();
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
    };
  }, [containerRef, indicatorRef, layoutKey]);
}
