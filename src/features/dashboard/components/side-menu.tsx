import { Link, useRouterState } from "@tanstack/react-router";
import { useRef } from "react";

import { LogoMark } from "@/components/shared/logo";
import { Button } from "@/components/ui/button";
import { usePlanNote } from "@/features/plan/hooks/use-plan-note";
import { planById } from "@/features/plan/plan.logic";
import { usePlan } from "@/features/plan/plan.store";
import { useT } from "@/lib/i18n/locale-context";
import { useSlidingIndicator } from "@/lib/motion/sliding-indicator";

import { useAppStores } from "../app-store-context";
import { MANAGER_NAV } from "../nav.constants";

/** One link's box. The loading copy uses the same classes so nothing moves when the real links arrive. */
const ITEM =
  "flex min-h-11 items-center gap-3.5 rounded-[12px] px-4 py-3 text-[0.9375rem] font-medium leading-5";

/**
 * The desktop side menu (`lg` and up; hidden below it, where the bottom bar is
 * the navigation): a fixed 240px column in the header green, full height. The
 * logo, the pages from `MANAGER_NAV` stacked, and at the foot the plan block.
 * The household switcher, offline pill and account button stay in the top band
 * (top-bar.tsx), to the right of this column.
 *
 * It sits next to the header, not inside it: the header takes a view-transition
 * name during page changes, and a fixed child of a named element would be placed
 * against the header instead of the window. Tab order is DOM order: logo, pages,
 * plan link, then the header (household, right-hand controls).
 */
export function SideMenu() {
  const t = useT();
  const { session } = useAppStores();
  const authed = session.status === "authed";
  // The stored session is still being checked: the same items, inert and hidden
  // from assistive technology (not yet a landmark), so the real links replace
  // them in place.
  const pending = session.status === "loading";
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  // The white pill glides between the links.
  useSlidingIndicator({
    containerRef: navRef,
    indicatorRef: pillRef,
    selector: '[data-status="active"]',
    selected: pathname,
    layoutKey: authed ? "nav" : "",
  });

  return (
    <div
      data-side-menu
      className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col gap-8 overflow-y-auto bg-header-green px-[18px] pb-6 pt-6 text-white lg:flex"
    >
      <Link
        to="/manager/pass"
        className="flex shrink-0 cursor-pointer items-center gap-3 self-start rounded-button px-1.5 outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green"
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

      {pending && (
        <div aria-hidden inert className="flex flex-col gap-1.5">
          {MANAGER_NAV.map(({ to, label, Icon }) => (
            <span key={to} className={`${ITEM} text-white/80`}>
              <Icon className="size-5 shrink-0" aria-hidden />
              {label}
            </span>
          ))}
        </div>
      )}
      {authed && (
        <nav
          ref={navRef}
          aria-label={t("common.primary")}
          className="relative flex flex-col gap-1.5"
        >
          <span
            ref={pillRef}
            aria-hidden
            className="slide-indicator rounded-[12px] bg-white before:absolute before:inset-y-3 before:-left-[18px] before:w-1 before:rounded-r-[4px] before:bg-apricot before:content-['']"
          />
          {MANAGER_NAV.map(({ to, label, Icon }) => (
            <Link
              key={to}
              to={to}
              data-indicator-fill=""
              className={`${ITEM} group relative cursor-pointer text-white/80 outline-none transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 data-[status=active]:bg-white data-[status=active]:font-semibold data-[status=active]:text-foreground data-[status=active]:hover:bg-white`}
            >
              <Icon
                className="size-5 shrink-0 group-data-[status=active]:text-header-green"
                aria-hidden
              />
              {label}
            </Link>
          ))}
        </nav>
      )}

      {authed && <PlanBlock />}
    </div>
  );
}

/**
 * "Your plan" and the See plans link, for the account that owns the plan. The
 * same rules as the account sheet's plan row: the loaded `owner` flag decides;
 * before the plan loads only the main manager sees it, and without the sample's
 * name.
 */
function PlanBlock() {
  const t = useT();
  const { session } = useAppStores();
  const { subscription, owner, live } = usePlan();
  const showPlan = live ? owner : session.adminType === "primary";
  if (!showPlan) return null;
  const planName = planById(subscription.planId)?.name ?? t("plan.unknownPlan");
  return (
    <div className="mt-auto flex shrink-0 flex-col items-start gap-3 rounded-[14px] border border-white/10 bg-white/10 p-4">
      {live && (
        <p className="min-w-0 max-w-full">
          <span className="block text-small text-white/75">{t("plan.yourPlan")}</span>{" "}
          <span className="block truncate text-[1rem] font-semibold leading-6 text-white">
            {planName}
          </span>
        </p>
      )}
      {/* Only once the real plan is in: never a warning off the sample one. */}
      {live && <PlanNote />}
      <Button asChild variant="apricot" size="sm" className="rounded-button px-4">
        <Link to="/manager/plan">{t("dashboard.seePlans")}</Link>
      </Button>
    </div>
  );
}

function PlanNote() {
  const note = usePlanNote();
  return note ? (
    <p className="max-w-full text-small font-semibold text-apricot [overflow-wrap:anywhere]">
      {note}
    </p>
  ) : null;
}
