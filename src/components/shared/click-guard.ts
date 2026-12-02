/**
 * Two small guards against a tap landing on whatever is under an overlay that
 * has just gone away.
 *
 * - `holdPointerShield()`: a transparent full-screen layer left behind when a
 *   dialog or sheet closes. A double click on its save button closes it on the
 *   first click; without this the second click would hit the page (the bottom
 *   bar's "Money" tab sits right under the buttons). It sits under any newer
 *   overlay (z-49 < z-50) and removes itself.
 * - `swallowNextClick()`: the click that follows a tap which dismissed a help
 *   bubble is cancelled before any handler sees it, so the tap only dismisses.
 */

const SHIELD_MS = 500;

export function holdPointerShield(ms = SHIELD_MS): void {
  if (typeof document === "undefined") return;
  const shield = document.createElement("div");
  shield.setAttribute("data-pointer-shield", "");
  shield.setAttribute("aria-hidden", "true");
  // The CSS animation (styles.css, `pointer-shield`) ends in pointer-events:
  // none, and `animationend` removes the element: no timer to leak into tests
  // that count timers.
  shield.style.cssText = `position:fixed;inset:0;z-index:49;background:transparent;animation:pointer-shield ${ms}ms linear forwards;`;
  shield.addEventListener("animationend", () => shield.remove());
  document.body.appendChild(shield);
}

/** Cancels the next click anywhere, until `ms` pass or the gesture is cancelled. */
export function swallowNextClick(ms = SHIELD_MS): void {
  if (typeof window === "undefined") return;
  let timer = 0;
  const off = () => {
    window.clearTimeout(timer);
    window.removeEventListener("click", onClick, true);
    window.removeEventListener("pointercancel", off, true);
  };
  const onClick = (e: Event) => {
    e.stopImmediatePropagation();
    e.preventDefault();
    off();
  };
  window.addEventListener("click", onClick, true);
  // A touch that turned into a scroll never produces a click.
  window.addEventListener("pointercancel", off, true);
  timer = window.setTimeout(off, ms);
}
