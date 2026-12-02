import type { ReactNode } from "react";

import { ScreenHeaderProvider, useScreenHeaderState } from "@/components/shared/screen-header";
import { cn } from "@/lib/utils";

import { TopBar } from "./top-bar";

function Well({ children }: { children: ReactNode }) {
  const { overlap, overlapDesktop } = useScreenHeaderState();
  return (
    <main
      // What moves in a page transition (lib/motion/view-transitions); the header and bottom bar stay.
      data-vt-name="page"
      className={cn(
        "relative mx-auto w-full max-w-[30rem] px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))]",
        // Desktop: the 75rem container, 32px side padding, no bottom bar.
        "lg:max-w-[75rem] lg:px-8 lg:pb-12",
        // The header leaves 44px of extra green when the first card overlaps
        // it; otherwise the content starts 12px below the header (24px on
        // desktop, where only Today overlaps).
        overlap ? "-mt-7" : "mt-3",
        overlapDesktop ? "lg:-mt-7" : "lg:mt-6",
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
  return (
    <ScreenHeaderProvider>
      <div className="min-h-screen bg-background">
        <TopBar />
        <Well>{children}</Well>
      </div>
    </ScreenHeaderProvider>
  );
}
