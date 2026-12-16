import { useLayoutEffect } from "react";

/**
 * While a sheet or dialog is open the green header stays bright (the dim
 * layer, z-50, sits under it: the header is lifted to z-[51] by its `inert`
 * state in top-bar.tsx) but is inert: not clickable, not focusable, hidden
 * from assistive tech. The header's bottom edge is published as
 * `--app-header-bottom` so the sheet or dialog never runs under it.
 * Counted, so a dialog opened over a sheet does not release the header early.
 * The desktop side menu (side-menu.tsx) is locked with it, so the page links
 * cannot be reached by keyboard or pointer behind an open sheet.
 */
let holds = 0;

const HEADER = "header[data-app-header]";
const SIDE_MENU = "[data-side-menu]";

export function useInertHeader(active = true) {
  useLayoutEffect(() => {
    if (!active || typeof document === "undefined") return;
    holds += 1;
    const headers = Array.from(document.querySelectorAll<HTMLElement>(HEADER));
    for (const el of headers) el.setAttribute("inert", "");
    for (const el of document.querySelectorAll<HTMLElement>(SIDE_MENU))
      el.setAttribute("inert", "");
    const bottom = Math.max(0, ...headers.map((el) => el.getBoundingClientRect().bottom));
    document.documentElement.style.setProperty("--app-header-bottom", `${Math.round(bottom)}px`);
    return () => {
      holds -= 1;
      if (holds > 0) return;
      holds = 0;
      for (const el of document.querySelectorAll<HTMLElement>(`${HEADER}, ${SIDE_MENU}`)) {
        el.removeAttribute("inert");
      }
      document.documentElement.style.removeProperty("--app-header-bottom");
    };
  }, [active]);
}
