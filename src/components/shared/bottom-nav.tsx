import { Link, type LinkProps } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";

import { useT } from "@/lib/i18n/locale-context";

export type BottomNavItem = {
  to: LinkProps["to"];
  label: string;
  Icon: LucideIcon;
};

/**
 * Primary navigation, the same tab bar at every width: a white bar flush to
 * the bottom edge (home-indicator inset inside it) with the tabs kept in the
 * phone-width column. Active state comes from the router (`aria-current`) and
 * is shown by the green colour and the short bar, never by colour alone.
 * Modals (z-50) sit above it.
 */
export function BottomNav({ items }: { items: BottomNavItem[] }) {
  const t = useT();
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-tint bg-white pb-[env(safe-area-inset-bottom)]"
      aria-label={t("common.primary")}
    >
      <div className="mx-auto flex w-full max-w-[30rem] items-stretch">
        {items.map(({ to, label, Icon }) => (
          <Link
            key={to}
            to={to}
            className="group relative flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 pb-2 pt-1.5 text-chip font-semibold text-muted-ink outline-none transition-colors duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green motion-reduce:transition-none"
            activeProps={{ className: "text-header-green hover:text-header-green" }}
          >
            {({ isActive }) => (
              <>
                <Icon
                  className="h-5 w-5 shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100"
                  aria-hidden
                />
                <span className="max-w-full truncate">{label}</span>
                {isActive && (
                  <span
                    aria-hidden
                    className="absolute bottom-[3px] h-0.5 w-4 rounded-full bg-header-green"
                  />
                )}
              </>
            )}
          </Link>
        ))}
      </div>
    </nav>
  );
}
