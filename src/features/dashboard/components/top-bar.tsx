import { useRouterState } from "@tanstack/react-router";
import { Wifi, WifiOff } from "lucide-react";

import { HelpTip } from "@/components/shared/help-tip";
import { HouseholdSwitcher } from "@/features/people/components/household-switcher";
import { useScreenHeaderState } from "@/components/shared/screen-header";
import { useT } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";

import { useAppStores } from "../app-store-context";
import { screenInfoFor } from "../nav.constants";
import { AccountButton } from "./account-sheet";
// DISABLED 2026-08-15 (see use-sim-clock.ts / KNOWN_GAPS.md C28) -- time
// simulation caused real testing confusion. Re-enable by restoring this
// import and the <SimClock> render below.
// import { SimClock } from "./sim-clock";

/**
 * The green header: household pill and account button, then a slot the
 * screen fills with `ScreenHeaderTitle`, `ScreenHeaderTabs`, `ScreenHeaderDay`
 * or `ScreenHeaderDetail` (see screen-header.tsx). A page that renders none
 * gets its route title and "?" from nav.constants.ts, so no screen is ever
 * untitled. Page navigation is the bottom bar at every width. A signed-out
 * visitor, or one whose session is still loading, gets the frame without the
 * pill and account button, so nothing flashes.
 *
 * Bottom padding depends on the variant: tabs sit on the bottom edge (no
 * padding, the underline is the edge); when the first card overlaps the
 * header there is 44px of extra green for the content well's -28px margin
 * (AppShell); otherwise 28px. Vertical rhythm measured on hm-13/32/33/09 at
 * 2.064 drawn px per CSS px: pill, 24px, title, 12px, tabs on the edge.
 */
export function TopBar() {
  const t = useT();
  const { session, isOnline, isOfflineSimulated, setOfflineSimulated } = useAppStores();
  const authed = session.status === "authed";
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const screen = screenInfoFor(pathname);
  const title = screen ? t(screen.title) : "";
  const { setSlot, hasTitle, hasTabs, overlap } = useScreenHeaderState();

  return (
    <header
      data-app-header
      // While a sheet or dialog is open the header is inert and lifted above
      // the dim layer (z-50), so it stays bright (hm-01, hm-07, hm-08).
      className="overflow-hidden rounded-b-[24px] bg-header-green pt-[env(safe-area-inset-top)] text-white [&[inert]]:relative [&[inert]]:z-[51]"
    >
      <div
        className={cn(
          "relative mx-auto w-full max-w-[30rem] px-4 pt-3",
          hasTabs ? "pb-0" : overlap ? "pb-11" : "pb-7",
        )}
      >
        {/* The circle is clipped by the header, not the column. */}
        <div
          aria-hidden
          className="pointer-events-none absolute -right-[74px] -top-[144px] h-[210px] w-[210px] rounded-full bg-white/5"
        />
        <div className="relative flex items-center justify-between gap-3">
          <div className="min-w-0">{authed && <HouseholdSwitcher />}</div>
          <div className="flex shrink-0 items-center gap-1">
            {/* Being online is the normal case and says nothing; only a real
                drop earns header space. The simulate switch is a test aid. */}
            {!import.meta.env.DEV && !isOnline && (
              <span
                role="status"
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-chip font-semibold text-white"
              >
                <WifiOff className="h-3 w-3" aria-hidden />
                {t("dashboard.offline")}
              </span>
            )}
            {import.meta.env.DEV && (
              <button
                type="button"
                onClick={() => setOfflineSimulated(!isOfflineSimulated)}
                aria-label={
                  isOfflineSimulated
                    ? t("dashboard.simulateOnline")
                    : t("dashboard.simulateOffline")
                }
                title={
                  isOfflineSimulated
                    ? t("dashboard.simulateOnlineTitle")
                    : t("dashboard.simulateOfflineTitle")
                }
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-white/50 transition-colors duration-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:text-white motion-reduce:transition-none"
              >
                {isOfflineSimulated ? (
                  <WifiOff className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <Wifi className="h-3.5 w-3.5" aria-hidden />
                )}
              </button>
            )}
            {authed && <AccountButton />}
          </div>
        </div>

        {!hasTitle && (
          <div className="relative mt-6 flex items-center gap-2 pl-1">
            <h1 className="min-w-0 truncate text-screen-title font-bold leading-[1.1] tracking-[-0.02em] text-white">
              {title}
            </h1>
            {screen && (
              <HelpTip
                tone="onGreen"
                title={title}
                body={t(screen.tip)}
                label={t("dashboard.aboutScreen", { title })}
              />
            )}
          </div>
        )}
        {/* Where the page's header pieces appear (flex column; pieces carry their order). */}
        <div ref={setSlot} className="relative flex flex-col" data-screen-header-slot />
      </div>
    </header>
  );
}
