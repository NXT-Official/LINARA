import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

/**
 * Rows coming and going in a list (pantry items, grocery items), with
 * transforms only (FLIP), never height:
 * - a row that appears fades in and rises a few pixels (`data-row-enter`);
 * - a row that goes leaves a copy of itself where it was (fixed, not
 *   clickable, hidden from screen readers) that fades out, while the rows
 *   after it slide up into the gap from where they were.
 * The first render, and everything under reduced motion, is left alone.
 * Rows are matched by element identity (React keeps a keyed row's element).
 */
type Box = {
  top: number;
  left: number;
  width: number;
  height: number;
  vTop: number;
  vLeft: number;
};

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function reduced(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function ghost(el: HTMLElement, box: Box) {
  const copy = el.cloneNode(true) as HTMLElement;
  copy.removeAttribute("data-row-enter");
  copy.setAttribute("aria-hidden", "true");
  copy.setAttribute("inert", "");
  copy.style.cssText += `;position:fixed;top:${box.vTop}px;left:${box.vLeft}px;width:${box.width}px;height:${box.height}px;margin:0;pointer-events:none;z-index:1;transition:opacity var(--duration-quick) var(--spring-snappy);`;
  document.body.appendChild(copy);
  let gone = false;
  const remove = () => {
    if (gone) return;
    gone = true;
    copy.remove();
  };
  copy.addEventListener("transitionend", remove);
  requestAnimationFrame(() => {
    copy.style.opacity = "0";
    // No transition ran (hidden tab): do not leave it behind.
    window.setTimeout(remove, 400);
  });
}

export function useListMotion(ref: RefObject<HTMLElement | null>): void {
  const prev = useRef<Map<Element, Box> | null>(null);

  useIsoLayoutEffect(() => {
    const list = ref.current;
    if (!list || typeof window === "undefined") return;
    // Read everything first.
    const c = list.getBoundingClientRect();
    const rows = Array.from(list.children) as HTMLElement[];
    const now = new Map<Element, Box>();
    for (const row of rows) {
      const r = row.getBoundingClientRect();
      now.set(row, {
        top: r.top - c.top,
        left: r.left - c.left,
        width: r.width,
        height: r.height,
        vTop: r.top,
        vLeft: r.left,
      });
    }
    const before = prev.current;
    prev.current = now;
    if (!before || reduced()) return;

    // Many rows at once is a different view (a filter, a tab), not an add or a
    // removal: it just changes.
    let entering = 0;
    let leaving = 0;
    for (const row of rows) if (!before.has(row)) entering++;
    for (const el of before.keys()) if (!now.has(el)) leaving++;
    if (entering > 2 || leaving > 2) return;

    // Then write.
    const moved: HTMLElement[] = [];
    for (const row of rows) {
      const was = before.get(row);
      const is = now.get(row);
      if (!is) continue;
      if (!was) {
        row.setAttribute("data-row-enter", "");
        row.addEventListener("animationend", () => row.removeAttribute("data-row-enter"), {
          once: true,
        });
        continue;
      }
      const dy = was.top - is.top;
      if (Math.abs(dy) >= 1) {
        row.style.transition = "none";
        row.style.transform = `translateY(${dy}px)`;
        moved.push(row);
      }
    }
    for (const [el, box] of before) {
      if (!now.has(el) && el instanceof HTMLElement && !el.isConnected) ghost(el, box);
    }
    if (moved.length) {
      void list.offsetHeight;
      for (const row of moved) {
        row.style.transition = "transform var(--duration-view) var(--spring-standard)";
        row.style.transform = "";
        row.addEventListener(
          "transitionend",
          () => {
            row.style.transition = "";
          },
          { once: true },
        );
      }
    }
  });
}
