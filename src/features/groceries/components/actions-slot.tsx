import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { useIsDesktop } from "@/components/shared/use-is-desktop";

/**
 * Renders `children` into the desktop actions slot when there is one and the
 * window is `lg` wide; otherwise renders `fallback` (the phone's own placement)
 * in place. The controls exist once either way.
 */
export function ActionsPortal({
  slot,
  fallback,
  children,
}: {
  slot?: HTMLElement | null;
  fallback: ReactNode;
  children: ReactNode;
}) {
  const desktop = useIsDesktop();
  if (slot && desktop) return createPortal(children, slot);
  return <>{fallback}</>;
}
