import { Plus } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Bottom padding for a content well that has a `Fab`, so the last row is never
 * hidden behind it: the 56px bar plus the button (44px) plus gaps. Put it on
 * the page's wrapper, or render `<FabSpacer />` as the last child.
 */
export const FAB_CLEARANCE = "pb-[calc(4.5rem+env(safe-area-inset-bottom))]";

/** A block as tall as the Fab zone; the last child of a list under a Fab. */
export function FabSpacer() {
  return <div aria-hidden className="h-16" />;
}

export interface FabProps {
  /** Already-translated label: "Add task", "Add new". */
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** Replaces the "+" icon. */
  icon?: ReactNode;
  className?: string;
}

/**
 * The floating main button (hm-14 "Add task", hm-22 "Add new"): green, a "+"
 * icon and a label, fixed above the bottom bar at the right edge of the
 * phone-width column (not the viewport edge on wide screens), clear of the
 * safe area. The wrapper ignores pointer events outside the button.
 *
 *   <Fab onClick={openNewTask}>{t("tasks.addTask")}</Fab>
 */
export function Fab({ children, onClick, disabled, icon, className }: FabProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30">
      <div className="mx-auto flex w-full max-w-[30rem] justify-end px-4">
        <button
          type="button"
          onClick={onClick}
          disabled={disabled}
          className={cn(
            "pointer-events-auto inline-flex h-11 min-w-11 max-w-full items-center gap-2 rounded-button bg-header-green px-5 text-item font-bold text-white shadow-lift outline-none transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-header-green-deep focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100",
            className,
          )}
        >
          <span aria-hidden className="shrink-0">
            {icon ?? <Plus className="h-5 w-5" />}
          </span>
          <span className="min-w-0 truncate">{children}</span>
        </button>
      </div>
    </div>
  );
}
