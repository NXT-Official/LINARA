import { useRouterState } from "@tanstack/react-router";
import { useLayoutEffect, useMemo, type ReactNode } from "react";

import {
  ScreenHeaderProvider,
  useScreenHeaderState,
  type HeaderFallback,
} from "@/components/shared/screen-header";
import { markPageRendered } from "@/lib/motion/view-transitions";
import { cn } from "@/lib/utils";

import { screenInfoFor } from "../nav.constants";
import { TopBar } from "./top-bar";
import { SupportChat } from "@/features/support/components/support-chat";
import { useAppStores } from "../app-store-context";

const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : () => {};

function Well({ children }: { children: ReactNode }) {
  const { overlap } = useScreenHeaderState();
  // Tells a waiting page transition that this location's page is drawn
  // (lib/motion/view-transitions.ts, `waitForPageRender`).
  const href = useRouterState({ select: (s) => (s.resolvedLocation ?? s.location).href });
  useIsoLayoutEffect(() => {
    markPageRendered(href);
  }, [href]);
  return (
    <main
      // What moves in a page transition (lib/motion/view-transitions); the header and bottom bar stay.
      data-vt-name="page"
      className={cn(
        "relative mx-auto w-full max-w-[30rem] px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))]",
        // Desktop: the 75rem container, 36px side padding, no bottom bar.
        "lg:max-w-[75rem] lg:px-9 lg:pb-12",
        // The header leaves 44px of extra green when the first card overlaps
        // it; otherwise the content starts 12px below the header. Desktop never
        // overlaps: every page starts 26px inside the well.
        overlap ? "-mt-7" : "mt-3",
        "lg:mt-0 lg:pt-[1.625rem]",
      )}
    >
      {children}
    </main>
  );
}

/**
 * The green header plus the content well: one phone-width column below `lg`,
 * the 75rem desktop container from `lg` (see DESKTOP-NOTES.md, "Desktop frame"). The page decides the header (screen-header.tsx) and whether
 * its first card overlaps it; the well follows. On the phone it clears the
 * fixed bottom bar plus the safe-area inset (and the Fab, see `FAB_CLEARANCE`).
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const info = screenInfoFor(pathname);
  const shape = info?.shape;
  const { session } = useAppStores();
  const overlap = info?.overlap;
  const fallback = useMemo<HeaderFallback>(
    () => (shape ? { shape, overlap } : null),
    [shape, overlap],
  );
  return (
    <ScreenHeaderProvider fallback={fallback}>
      {/* Desktop: the fixed 240px side menu (TopBar renders it) takes the left; header and well share the rest. */}
      <div className="min-h-screen bg-background lg:flex lg:flex-col lg:bg-header-green lg:pl-60">
        <TopBar />
        <SupportChat token={session.status === "authed" ? session.token : null} />
        {/* Desktop: the pale page curves into the green at its top left corner. */}
        <div className="lg:flex-1 lg:rounded-tl-[32px] lg:bg-background">
          <Well>{children}</Well>
        </div>
      </div>
    </ScreenHeaderProvider>
  );
}
