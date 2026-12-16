import { useRouterState } from "@tanstack/react-router";
import { Wifi, WifiOff } from "lucide-react";

import { HelpTip } from "@/components/shared/help-tip";
import { LanguageMenu } from "@/components/shared/language-menu";
import { HouseholdSwitcher } from "@/features/people/components/household-switcher";
import { useScreenHeaderState } from "@/components/shared/screen-header";
import { useT } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";

import { useAppStores } from "../app-store-context";
import { screenInfoFor } from "../nav.constants";
import { AccountButton } from "./account-sheet";
import { SideMenu } from "./side-menu";
// DISABLED 2026-08-15 (see use-sim-clock.ts / KNOWN_GAPS.md C28) -- time
// simulation caused real testing confusion. Re-enable by restoring this
// import and the <SimClock> render below.
// import { SimClock } from "./sim-clock";

/**
 * The green header: household pill and account button, then a slot the
 * screen fills with `ScreenHeaderTitle`, `ScreenHeaderTabs`, `ScreenHeaderDay`
 * or `ScreenHeaderDetail` (see screen-header.tsx). A page that renders none
 * gets its route title and "?" from nav.constants.ts, so no screen is ever
 * untitled. Page navigation is the bottom bar on the phone and the row of
 * links in row 1 from `lg`. A signed-out
 * visitor, or one whose session is still loading, gets the frame without the
 * pill and account button, so nothing flashes.
 *
 * Bottom padding depends on the variant: tabs sit on the bottom edge (no
 * padding, the underline is the edge); when the first card overlaps the
 * header there is 44px of extra green for the content well's -28px margin
 * (AppShell); otherwise 28px. Vertical rhythm measured on hm-13/32/33/09 at
 * 2.064 drawn px per CSS px: pill, 24px, title, 12px, tabs on the edge.
 *
 * Desktop (`lg`, marketing's desktop prototype): a 75rem container with 36px
 * side padding, beside the side menu. Row 1 is the household pill, then (right)
 * the offline pill, dev switch, language and account button; Tab order is that
 * DOM order. Under it the slot: the title with the sub-tabs below it on the
 * bottom edge, or Today's date row, or the member header. A page's main action
 * (`Fab`) renders in the page's own toolbar (`PageActions`); a page without one
 * gets it at the right end of this row.
 */
export function TopBar() {
  const t = useT();
  const { session, isOnline, isOfflineSimulated, setOfflineSimulated } = useAppStores();
  const authed = session.status === "authed";
  // The stored session is still being checked: the frame keeps every slot's
  // size (pill, links, account) so nothing moves when it settles.
  const pending = session.status === "loading";
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const screen = screenInfoFor(pathname);
  const title = screen ? t(screen.title) : "";
  const { setSlot, setActionsSlot, hasTitle, hasTabs, overlap, shape } = useScreenHeaderState();
  return (
    <>
      <SideMenu />
      <header
        data-app-header
        // Stays put while the page under it changes (lib/motion/view-transitions).
        data-vt-name="app-header"
        // While a sheet or dialog is open the header is inert and lifted above
        // the dim layer (z-50), so it stays bright (hm-01, hm-07, hm-08).
        className="overflow-hidden rounded-b-[24px] bg-header-green lg:rounded-b-none pt-[env(safe-area-inset-top)] text-white [&[inert]]:relative [&[inert]]:z-[51]"
      >
        <div
          className={cn(
            "relative mx-auto w-full max-w-[30rem] px-4 pt-3 lg:max-w-[75rem] lg:px-9 lg:pt-[18px]",
            hasTabs ? "pb-0" : overlap ? "pb-11" : "pb-7",
            // Desktop: the tabs sit on the edge; 20px under anything else.
            hasTabs ? "lg:pb-0" : "lg:pb-5",
          )}
        >
          {/* The circle is clipped by the header, not the column. */}
          <div
            aria-hidden
            className="pointer-events-none absolute -right-[74px] -top-[144px] h-[210px] w-[210px] rounded-full bg-white/5 lg:-right-[90px] lg:-top-[250px] lg:h-[420px] lg:w-[420px]"
          />
          <div className="relative flex items-center justify-between gap-3 lg:justify-start lg:gap-3 xl:gap-6">
            {/* Desktop: a set width, so the controls to its right never move when the name arrives or changes length. */}
            <div className="min-w-0 lg:w-[16rem] lg:shrink-0">
              {authed ? <HouseholdSwitcher /> : pending ? <HouseholdPillSkeleton /> : null}
            </div>
            <div className="flex shrink-0 items-center gap-1 lg:ml-auto lg:gap-3">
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
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-white/50 transition-colors duration-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green active:text-white motion-reduce:transition-none lg:hover:bg-white/10"
                >
                  {isOfflineSimulated ? (
                    <WifiOff className="h-3.5 w-3.5" aria-hidden />
                  ) : (
                    <Wifi className="h-3.5 w-3.5" aria-hidden />
                  )}
                </button>
              )}
              {/* Desktop only; on the phone the language is in the account sheet. */}
              {!authed && pending && (
                <span
                  aria-hidden
                  className="hidden h-9 w-[4.0625rem] shrink-0 rounded-full border border-white/15 lg:block"
                />
              )}
              {authed && (
                <LanguageMenu className="hidden min-h-9 rounded-full border border-white/30 px-3 text-white hover:bg-white/10 hover:text-white focus-within:ring-white focus-within:ring-offset-header-green active:bg-white/15 lg:inline-flex" />
              )}
              {authed ? (
                <AccountButton />
              ) : pending ? (
                <span aria-hidden className="grid size-11 shrink-0 place-items-center">
                  <span className="size-9 rounded-full bg-white/15 lg:size-[42px]" />
                </span>
              ) : null}
            </div>
          </div>

          {/* Row 2 on desktop: the page's header pieces, then the page actions. */}
          {/* flow-root: a first child's top margin stays inside (no collapsing), so the row
            keeps one box whether the route's placeholder or the page's pieces fill it. */}
          <div className="relative flow-root lg:mt-[18px] lg:flex lg:flex-wrap lg:items-end lg:gap-x-6">
            {shape === "day" && (
              // Today's date row before the page has drawn it: the same heights
              // (label line, 44px arrow row), the date a bar.
              <div aria-hidden className="relative -mb-2 mt-[18px] pl-1 lg:mb-0 lg:mt-0 lg:pl-0">
                <p className="min-h-4 truncate text-switcher text-white/75 lg:text-body">{title}</p>
                <div className="flex h-11 items-center gap-3">
                  <span className="size-7 rounded-[8px] bg-white/15 lg:size-[34px] lg:rounded-[9px]" />
                  <span className="text-date-line font-bold leading-[1.1] lg:text-screen-title">
                    <span className="inline-block h-[0.75em] w-[6.5rem] rounded-[6px] bg-white/20 align-middle" />
                  </span>
                  <span className="size-7 rounded-[8px] bg-white/15 lg:size-[34px] lg:rounded-[9px]" />
                </div>
              </div>
            )}
            {!hasTitle && shape !== "day" && (
              <div className="relative mt-6 flex items-center gap-2 pl-1 lg:mt-0 lg:shrink-0 lg:pl-0">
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
            {shape === "tabs" && (
              // The sub-tabs' row before the page has drawn them: same height, on the edge.
              <div
                aria-hidden
                className="relative -ml-1.5 mt-3 flex h-11 items-center gap-6 px-2.5 lg:ml-0 lg:mt-2.5 lg:basis-full lg:px-0"
              >
                <span className="inline-block h-2.5 w-14 rounded-[6px] bg-white/20" />
                <span className="inline-block h-2.5 w-14 rounded-[6px] bg-white/15" />
                <span className="inline-block h-2.5 w-14 rounded-[6px] bg-white/15" />
              </div>
            )}
            {/* Where the page's header pieces appear (flex column; pieces carry their order). */}
            <div
              ref={setSlot}
              className="relative flex flex-col lg:min-w-0 lg:flex-1"
              data-screen-header-slot
            />
            {/* Where `Fab` renders on desktop when the page has no toolbar of its own. */}
            <div
              ref={setActionsSlot}
              className="hidden shrink-0 items-center gap-2 pb-2 lg:flex lg:empty:hidden"
              data-page-actions-slot
              // Page actions wait for a settled session (the page itself is inert until then).
              inert={!authed || undefined}
            />
          </div>
        </div>
      </header>
    </>
  );
}

/**
 * The household pill's shape while the session is checked: the same box,
 * logo tile and two text lines (as bars of the lines' own height), so the
 * real pill replaces it in place.
 */
export function HouseholdPillSkeleton() {
  return (
    <div
      aria-hidden
      data-pill-skeleton=""
      className="flex min-h-11 min-w-0 max-w-full items-center gap-2.5 rounded-[14px] bg-white/10 p-1.5 pr-3 lg:rounded-[13px] lg:border lg:border-white/15"
    >
      <span className="h-8 w-8 shrink-0 rounded-[9px] bg-header-green-deep" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-switcher font-bold">
          <span className="inline-block h-[0.75em] w-28 rounded-[6px] bg-white/20 align-middle" />
        </span>
        <span className="text-small">
          <span className="inline-block h-[0.75em] w-20 rounded-[6px] bg-white/15 align-middle" />
        </span>
      </span>
    </div>
  );
}
