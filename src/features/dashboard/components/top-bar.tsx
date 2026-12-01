import { useRouterState } from "@tanstack/react-router";
import { Wifi, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";

import { HelpTip } from "@/components/shared/help-tip";
import { HouseholdSwitcher } from "@/features/people/components/household-switcher";
import { useIntlLocale, useT } from "@/lib/i18n/locale-context";
import { householdNow } from "@/lib/time";

import { dateLine } from "../account.utils";
import { useAppStores } from "../app-store-context";
import { screenInfoFor } from "../nav.constants";
import { AccountButton } from "./account-sheet";
// DISABLED 2026-08-15 (see use-sim-clock.ts / KNOWN_GAPS.md C28) -- time
// simulation caused real testing confusion. Re-enable by restoring this
// import and the <SimClock> render below.
// import { SimClock } from "./sim-clock";

/**
 * Today's household date, kept current: it recomputes when the page becomes
 * visible again (a phone asleep past midnight) and at the household's next
 * midnight (one timeout, cleared on unmount).
 */
function useHouseholdToday(): Date {
  const [now, setNow] = useState(householdNow);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      const n = householdNow();
      const midnight = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
      // A second past midnight, so the clock has certainly rolled over.
      timer = setTimeout(refresh, Math.max(1000, midnight.getTime() - n.getTime() + 1000));
    };
    const refresh = () => {
      setNow(householdNow());
      arm();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    arm();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return now;
}

/**
 * The green header: household pill and account button, today's date, and the
 * screen's title with its help tip. Page navigation is the bottom bar at
 * every width. A signed-out visitor, or one whose session is still loading,
 * gets the frame without the pill and account button, so nothing flashes.
 * The extra green below the title is cleared by the content well's negative
 * top margin (AppShell), so the first card overlaps the header.
 */
export function TopBar() {
  const t = useT();
  const intl = useIntlLocale();
  const { session, isOnline, isOfflineSimulated, setOfflineSimulated } = useAppStores();
  const authed = session.status === "authed";
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const screen = screenInfoFor(pathname);
  const title = screen ? t(screen.title) : "";
  const today = useHouseholdToday();

  return (
    <header className="overflow-hidden rounded-b-[24px] bg-header-green pt-[env(safe-area-inset-top)] text-white">
      <div className="relative mx-auto w-full max-w-[30rem] px-4 pb-11 pt-3">
        {/* The circle is clipped by the header, not the column. */}
        <div
          aria-hidden
          className="pointer-events-none absolute -right-[100px] -top-[147px] h-[260px] w-[260px] rounded-full bg-white/5"
        />
        <div className="relative flex items-center justify-between gap-3">
          <div className="min-w-0">{authed && <HouseholdSwitcher />}</div>
          {authed && <AccountButton />}
        </div>

        <div className="relative mt-2 flex min-h-5 items-center justify-between gap-2">
          <p className="min-w-0 truncate text-body text-white/75">
            {authed ? dateLine(today, intl) : ""}
          </p>
          <div className="flex shrink-0 items-center gap-2">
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
                className="-my-3 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-white/50 transition-colors duration-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white active:text-white motion-reduce:transition-none"
              >
                {isOfflineSimulated ? (
                  <WifiOff className="h-3.5 w-3.5" aria-hidden />
                ) : (
                  <Wifi className="h-3.5 w-3.5" aria-hidden />
                )}
              </button>
            )}
          </div>
        </div>

        <div className="relative mt-1 flex items-center gap-2">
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
        {/* DISABLED 2026-08-15 -- see use-sim-clock.ts. */}
        {/* <SimClock nowTs={nowTs} offsetMs={simOffsetMs} onChange={onSimOffsetChange} /> */}
      </div>
    </header>
  );
}
