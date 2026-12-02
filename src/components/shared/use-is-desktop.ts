import { useEffect, useState } from "react";

/** The `lg` breakpoint: from here the desktop frame replaces the phone layout. */
export const DESKTOP_QUERY = "(min-width: 1024px)";

/**
 * Is the window at least `lg` (1024px) wide? Only for the few places where the
 * desktop layout must differ in JavaScript (the `Fab` moving into the header,
 * a popover that needs its anchor's position). Everything else is `lg:` CSS.
 *
 * Safe before hydration: the first render, on the server and on the client,
 * is always the phone layout (`false`); the real answer arrives after mount
 * and follows the window when it is resized. Tests inject their own
 * `window.matchMedia`.
 */
export function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(DESKTOP_QUERY);
    setDesktop(query.matches);
    const onChange = (e: MediaQueryListEvent) => setDesktop(e.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return desktop;
}
