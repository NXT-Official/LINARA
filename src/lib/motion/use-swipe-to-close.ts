import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";

import { swallowNextClick } from "@/components/shared/click-guard";

/**
 * Swipe down to close a phone bottom sheet, with pointer events only.
 *
 * - Touch and pen only (a mouse uses the backdrop, Escape or the close button).
 * - Starts from the drag zone (`data-sheet-drag-zone`: the grab bar, the
 *   title row) at any time, or from anywhere else in the sheet while its
 *   scroll is at the top. Never from a field, and not while text is selected.
 * - Waits for a 6px downward, mostly vertical move before it takes over, so
 *   taps, upward scrolls and sideways moves are left alone.
 * - Follows the finger 1:1 (written to `--sheet-drag` on the panel; the
 *   backdrop dims with it through `--backdrop-opacity`). On release it closes
 *   past a distance (30% of the sheet, at most 140px) or a downward flick
 *   (0.5 px/ms); otherwise it springs back (the CSS transition does that).
 * - Off under reduced motion (checked on each press), and when `enabled` is false.
 * - Window listeners live only for one gesture and are removed on unmount.
 */
export interface SwipeToCloseOptions {
  enabled: boolean;
  panelRef: React.RefObject<HTMLElement | null>;
  backdropRef?: React.RefObject<HTMLElement | null>;
  onClose: () => void;
}

const SLOP = 6;
const FLICK = 0.5; // px per ms
const MAX_DISTANCE = 140;
const BLOCKED =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [data-no-swipe]';

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function closeDistance(height: number): number {
  // Not laid out (height 0): the full distance, never a hair trigger.
  return height > 0 ? Math.min(MAX_DISTANCE, height * 0.3) : MAX_DISTANCE;
}

/** Close or spring back, from how far and how fast the finger went. */
export function shouldClose(offset: number, velocity: number, height: number): boolean {
  return offset >= closeDistance(height) || (velocity >= FLICK && offset > SLOP * 2);
}

export function useSwipeToClose({ enabled, panelRef, backdropRef, onClose }: SwipeToCloseOptions) {
  const end = useRef<(() => void) | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Unmount (or the sheet stops allowing it) mid-gesture: drop everything.
  useEffect(() => () => end.current?.(), []);
  useEffect(() => {
    if (!enabled) end.current?.();
  }, [enabled]);

  return useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const panel = panelRef.current;
      if (!enabled || !panel || e.pointerType === "mouse" || e.button !== 0) return;
      if (end.current) return; // a second finger
      if (reducedMotion()) return;
      const target = e.target as Element | null;
      if (!target || target.closest(BLOCKED)) return;
      const selection = typeof window.getSelection === "function" ? window.getSelection() : null;
      if (selection && !selection.isCollapsed && selection.toString()) return;
      const fromZone = !!target.closest("[data-sheet-drag-zone]");
      if (!fromZone && panel.scrollTop > 0) return;

      const id = e.pointerId;
      const x0 = e.clientX;
      const y0 = e.clientY;
      let dragging = false;
      let offset = 0;
      let samples: { t: number; y: number }[] = [{ t: e.timeStamp, y: y0 }];

      const setDrag = (px: number) => {
        panel.style.setProperty("--sheet-drag", `${px}px`);
        const backdrop = backdropRef?.current;
        if (backdrop) {
          const h = panel.offsetHeight || 1;
          backdrop.style.setProperty("--backdrop-opacity", String(Math.max(0, 1 - px / h)));
        }
      };
      const release = (dropped: boolean) => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", cancel);
        end.current = null;
        if (!dragging) return;
        panel.removeAttribute("data-dragging");
        backdropRef?.current?.removeAttribute("data-dragging");
        panel.style.willChange = "";
        backdropRef?.current?.style.removeProperty("--backdrop-opacity");
        // Back to rest (springs back), or the exit takes over from here.
        panel.style.removeProperty("--sheet-drag");
        void dropped;
      };
      const move = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return;
        const dy = ev.clientY - y0;
        const dx = ev.clientX - x0;
        if (!dragging) {
          if (Math.abs(dy) < SLOP && Math.abs(dx) < SLOP) return;
          // Up, sideways, or the sheet has scrolled meanwhile: not ours.
          if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || (!fromZone && panel.scrollTop > 0)) {
            release(true);
            return;
          }
          dragging = true;
          panel.setAttribute("data-dragging", "");
          backdropRef?.current?.setAttribute("data-dragging", "");
          panel.style.willChange = "transform";
          try {
            panel.setPointerCapture?.(id);
          } catch {
            // The pointer is already gone: the up/cancel listeners still end it.
          }
        }
        offset = Math.max(0, dy);
        setDrag(offset);
        samples.push({ t: ev.timeStamp, y: ev.clientY });
        samples = samples.filter((s) => ev.timeStamp - s.t <= 100);
        if (ev.cancelable) ev.preventDefault();
      };
      const up = (ev: PointerEvent) => {
        if (ev.pointerId !== id) return;
        if (!dragging) return release(true);
        samples.push({ t: ev.timeStamp, y: ev.clientY });
        const first = samples.find((s) => ev.timeStamp - s.t <= 100) ?? samples[0];
        const dt = ev.timeStamp - first.t;
        const velocity = dt > 0 ? (ev.clientY - first.y) / dt : 0;
        const close = shouldClose(offset, velocity, panel.offsetHeight);
        release(false);
        // The finger lifted over a button: that is not a tap on it.
        swallowNextClick(350);
        if (close) onCloseRef.current();
      };
      const cancel = (ev: PointerEvent) => {
        if (ev.pointerId === id) release(true);
      };
      window.addEventListener("pointermove", move, { passive: false });
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", cancel);
      end.current = () => release(true);
    },
    [enabled, panelRef, backdropRef],
  );
}
