import { Link, useRouterState, type LinkProps } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { useRef } from "react";

import { useT } from "@/lib/i18n/locale-context";
import { useSlidingIndicator } from "@/lib/motion/sliding-indicator";

export type BottomNavItem = {
  to: LinkProps["to"];
  label: string;
  Icon: LucideIcon;
};

/**
 * Primary navigation on the phone (below `lg`; desktop has the same five pages
 * in the top bar): the tab bar, a white bar with a thin
 * top line, flush to the bottom edge (home-indicator inset inside it), with
 * the tabs kept in the phone-width column. The current tab (router
 * `aria-current`) has a sage pill behind its icon and a bold green label;
 * the others are muted with a medium label. Never colour alone: the pill and
 * the weight change too. Modals (z-50) sit above it.
 *
 * Motion: one sage pill glides to the new tab (lib/motion/sliding-indicator);
 * until it is placed the current tab's own pill shows. The bar keeps still
 * during a page transition (its own view-transition name).
 */
export function BottomNav({ items }: { items: BottomNavItem[] }) {
  const t = useT();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const rowRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  useSlidingIndicator({
    containerRef: rowRef,
    indicatorRef: pillRef,
    selector: '[data-pill="on"]',
    selected: pathname,
    layoutKey: items.map((i) => i.to).join("|"),
  });
  return (
    <nav
      data-vt-name="bottom-nav"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-tint bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
      aria-label={t("common.primary")}
    >
      <div ref={rowRef} className="relative mx-auto flex w-full max-w-[30rem] items-stretch">
        <span ref={pillRef} aria-hidden className="slide-indicator rounded-full bg-sage-tint" />
        {items.map(({ to, label, Icon }) => (
          <Link
            key={to}
            to={to}
            className="group relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 pb-2 pt-2 text-chip outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green"
            // Colour and weight live only in these two: TanStack adds them to
            // the classes above, and a muted class left there wins in the
            // built CSS, so the current tab looked idle (audit PHA-01).
            activeProps={{ className: "font-bold text-header-green" }}
            inactiveProps={{ className: "font-medium text-muted-ink hover:text-foreground" }}
          >
            {({ isActive }) => (
              <>
                <span
                  aria-hidden
                  data-pill={isActive ? "on" : undefined}
                  data-indicator-fill={isActive ? "on" : undefined}
                  className={`grid h-[30px] w-14 place-items-center rounded-full ${
                    isActive ? "bg-sage-tint" : "group-hover:bg-grey-chip"
                  }`}
                >
                  <Icon className="relative h-5 w-5 shrink-0" aria-hidden />
                </span>
                <span className="relative max-w-full truncate">{label}</span>
              </>
            )}
          </Link>
        ))}
      </div>
    </nav>
  );
}
