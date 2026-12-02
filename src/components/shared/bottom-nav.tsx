import { Link, type LinkProps } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";

import { useT } from "@/lib/i18n/locale-context";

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
 */
export function BottomNav({ items }: { items: BottomNavItem[] }) {
  const t = useT();
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-tint bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
      aria-label={t("common.primary")}
    >
      <div className="mx-auto flex w-full max-w-[30rem] items-stretch">
        {items.map(({ to, label, Icon }) => (
          <Link
            key={to}
            to={to}
            className="group relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 pb-2 pt-2 text-chip font-medium text-muted-ink outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green"
            activeProps={{ className: "font-bold text-header-green hover:text-header-green" }}
          >
            {({ isActive }) => (
              <>
                <span
                  aria-hidden
                  data-pill={isActive ? "on" : undefined}
                  className={`grid h-[30px] w-14 place-items-center rounded-full ${
                    isActive ? "bg-sage-tint" : "group-hover:bg-grey-chip"
                  }`}
                >
                  <Icon
                    className="h-5 w-5 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100"
                    aria-hidden
                  />
                </span>
                <span className="max-w-full truncate">{label}</span>
              </>
            )}
          </Link>
        ))}
      </div>
    </nav>
  );
}
