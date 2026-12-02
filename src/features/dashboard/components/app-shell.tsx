import type { ReactNode } from "react";

import { ScreenHeaderProvider, useScreenHeaderState } from "@/components/shared/screen-header";
import { cn } from "@/lib/utils";

import { TopBar } from "./top-bar";

function Well({ children }: { children: ReactNode }) {
  const { overlap } = useScreenHeaderState();
  return (
    <main
      className={cn(
        "relative mx-auto w-full max-w-[30rem] px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))]",
        // The header leaves 44px of extra green when the first card overlaps
        // it; otherwise the content starts 12px below the header.
        overlap ? "-mt-7" : "mt-3",
      )}
    >
      {children}
    </main>
  );
}

/**
 * The green header plus the content well, one phone-width column at every
 * screen width. The page decides the header (screen-header.tsx) and whether
 * its first card overlaps it; the well follows. Clears the fixed bottom bar
 * plus the safe-area inset (and the Fab, see `FAB_CLEARANCE`).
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
