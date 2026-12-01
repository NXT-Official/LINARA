import type { ReactNode } from "react";

import { TopBar } from "./top-bar";

/**
 * The green header plus the content well, one phone-width column at every
 * screen width. The well starts 28px up (the header leaves that much extra
 * green under the title) so the first card overlaps it, and clears the fixed
 * bottom bar plus the safe-area inset.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <TopBar />
      <main className="relative mx-auto -mt-7 w-full max-w-[30rem] px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))]">
        {children}
      </main>
    </div>
  );
}
