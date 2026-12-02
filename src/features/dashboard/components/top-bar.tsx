import { Link, useRouterState } from "@tanstack/react-router";
import { Wifi, WifiOff } from "lucide-react";
import { useRef } from "react";

import { HelpTip } from "@/components/shared/help-tip";
import { LogoMark } from "@/components/shared/logo";
import { HouseholdSwitcher } from "@/features/people/components/household-switcher";
import { useScreenHeaderState } from "@/components/shared/screen-header";
import { useT } from "@/lib/i18n/locale-context";
import { useSlidingIndicator } from "@/lib/motion/sliding-indicator";
import { cn } from "@/lib/utils";

import { useAppStores } from "../app-store-context";
import { MANAGER_NAV, screenInfoFor } from "../nav.constants";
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
 * Desktop (`lg`, DESKTOP-NOTES.md "Desktop frame"): a 75rem container with 32px
 * side padding. Row 1 is the logo and wordmark, the household pill, the five
 * pages, then (right) the offline pill, dev switch and account button; Tab
 * order is that DOM order. Row 2 is the slot (title and sub-tabs on one line,
 * or Today's date row, or the member header) and, at its right end, the
 * page-actions slot where `Fab` renders as a normal button. Below `lg` the
 * logo, links and actions slot are `display: none`.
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
  const { setSlot, setActionsSlot, hasTitle, hasTabs, overlap, overlapDesktop, shape } =
    useScreenHeaderState();
  // Desktop: the current page's pill glides between the links.
  const navRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  useSlidingIndicator({
    containerRef: navRef,
    indicatorRef: pillRef,
    selector: '[data-status="active"]',
    selected: pathname,
    layoutKey: authed ? "nav" : "",
  });

  return (
    <header
      data-app-header
      // Stays put while the page under it changes (lib/motion/view-transitions).
      data-vt-name="app-header"
      // While a sheet or dialog is open the header is inert and lifted above
      // the dim layer (z-50), so it stays bright (hm-01, hm-07, hm-08).
      className="overflow-hidden rounded-b-[24px] bg-header-green pt-[env(safe-area-inset-top)] text-white [&[inert]]:relative [&[inert]]:z-[51]"
    >
      <div
        className={cn(
          "relative mx-auto w-full max-w-[30rem] px-4 pt-3 lg:max-w-[75rem] lg:px-8 lg:pt-4",
          hasTabs ? "pb-0" : overlap ? "pb-11" : "pb-7",
          // Desktop: 12px under the tabs; 56px when Today's card overlaps; 24px otherwise.
          hasTabs ? "lg:pb-3" : overlapDesktop ? "lg:pb-14" : "lg:pb-6",
        )}
      >
        {/* The circle is clipped by the header, not the column. */}
        <div
          aria-hidden
          className="pointer-events-none absolute -right-[74px] -top-[144px] h-[210px] w-[210px] rounded-full bg-white/5"
        />
        <div className="relative flex items-center justify-between gap-3 lg:justify-start lg:gap-3 xl:gap-6">
          <Link
            to="/manager/pass"
            className="hidden shrink-0 cursor-pointer items-center gap-2.5 rounded-button outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green lg:flex"
          >
            <LogoMark className="size-10 shrink-0" onHeader />
            <span aria-hidden className="text-date-line font-bold tracking-[-0.02em] text-white">
              {
                // The product name: the same in every language.
                // eslint-disable-next-line i18next/no-literal-string
                "Linara"
              }
            </span>
          </Link>
          {/* Desktop: a set width, so the links never move when the name arrives or changes length. */}
          <div className="min-w-0 lg:w-[13.5rem] lg:shrink-0">
            {authed ? <HouseholdSwitcher /> : pending ? <HouseholdPillSkeleton /> : null}
          </div>
          {pending && (
            // The links' row while the session is checked: the same items, inert
            // and hidden from assistive technology (not yet a landmark), so the
            // row has its final width and the real links replace it in place.
            <div aria-hidden inert className="relative hidden shrink-0 items-center gap-1 lg:flex">
              {MANAGER_NAV.map(({ to, label, Icon }) => (
                <span
                  key={to}
                  className="inline-flex h-11 items-center gap-2 rounded-full px-2.5 text-switcher font-medium text-white/80 xl:px-4"
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  {label}
                </span>
              ))}
            </div>
          )}
          {authed && (
            <nav
              ref={navRef}
              aria-label={t("common.primary")}
              className="relative hidden shrink-0 items-center gap-1 lg:flex"
            >
              <span
                ref={pillRef}
                aria-hidden
                className="slide-indicator rounded-full bg-white/15"
              />
              {MANAGER_NAV.map(({ to, label, Icon }) => (
                <Link
                  key={to}
                  to={to}
                  data-indicator-fill=""
                  className="group relative inline-flex h-11 cursor-pointer items-center gap-2 rounded-full px-2.5 text-switcher font-medium text-white/80 xl:px-4 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green data-[status=active]:bg-white/15 data-[status=active]:font-bold data-[status=active]:text-white data-[status=active]:hover:bg-white/20"
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  {label}
                </Link>
              ))}
            </nav>
          )}
          <div className="flex shrink-0 items-center gap-1 lg:ml-auto">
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
            {authed ? (
              <AccountButton />
            ) : pending ? (
              <span aria-hidden className="grid size-11 shrink-0 place-items-center">
                <span className="size-9 rounded-full bg-white/15" />
              </span>
            ) : null}
          </div>
        </div>

        {/* Row 2 on desktop: the page's header pieces, then the page actions. */}
        {/* flow-root: a first child's top margin stays inside (no collapsing), so the row
            keeps one box whether the route's placeholder or the page's pieces fill it. */}
        <div className="relative flow-root lg:mt-3 lg:flex lg:items-center lg:gap-6">
          {shape === "day" && (
            // Today's date row before the page has drawn it: the same heights
            // (label line, 44px arrow row), the date a bar.
            <div aria-hidden className="relative -mb-2 mt-[18px] pl-1 lg:mb-0 lg:mt-0 lg:pl-0">
              <p className="min-h-4 truncate text-switcher text-white/75">{title}</p>
              <div className="flex h-11 items-center gap-3">
                <span className="size-7 rounded-[8px] bg-white/15" />
                <span className="text-date-line font-bold leading-[1.1]">
                  <span className="inline-block h-[0.75em] w-[6.5rem] rounded-[6px] bg-white/20 align-middle" />
                </span>
                <span className="size-7 rounded-[8px] bg-white/15" />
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
              className="relative -ml-1.5 mt-3 flex h-11 items-center gap-6 px-2.5 lg:ml-0 lg:mt-0"
            >
              <span className="inline-block h-2.5 w-14 rounded-[6px] bg-white/20" />
              <span className="inline-block h-2.5 w-14 rounded-[6px] bg-white/15" />
              <span className="inline-block h-2.5 w-14 rounded-[6px] bg-white/15" />
            </div>
          )}
          {/* Where the page's header pieces appear (flex column; pieces carry their order). */}
          <div
            ref={setSlot}
            className="relative flex flex-col lg:min-w-0 lg:flex-1 lg:flex-row lg:items-center lg:gap-x-8"
            data-screen-header-slot
          />
          {/* Where `Fab` renders on desktop. */}
          <div
            ref={setActionsSlot}
            className="hidden shrink-0 items-center gap-2 lg:flex"
            data-page-actions-slot
            // Page actions wait for a settled session (the page itself is inert until then).
            inert={!authed || undefined}
          />
        </div>
      </div>
    </header>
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
      className="flex min-h-11 min-w-0 max-w-full items-center gap-2.5 rounded-[14px] bg-white/10 p-1.5 pr-3 lg:py-1 lg:pl-4"
    >
      <span className="h-8 w-8 shrink-0 rounded-[9px] bg-header-green-deep lg:hidden" />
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
