import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

import { useHeaderActionsSlot } from "./screen-header";
import { useIsDesktop } from "./use-is-desktop";

/**
 * Bottom padding for a content well that has a `Fab`, so the last row is never
 * hidden behind it: the 56px bar plus the button (44px) plus gaps. Put it on
 * the page's wrapper, or render `<FabSpacer />` as the last child. Desktop
 * (`lg`) has no floating button and no bottom bar, so it adds nothing there.
 */
export const FAB_CLEARANCE = "pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0";

/** A block as tall as the Fab zone; the last child of a list under a Fab. Nothing at `lg`. */
export function FabSpacer() {
  return <div aria-hidden className="h-16 lg:hidden" />;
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
 * The page's main action (hm-14 "Add task", hm-22 "Add new"): green, a "+"
 * icon and a label.
 *
 * Phone (below `lg`): floats, fixed above the bottom bar at the right edge of
 * the phone-width column, clear of the safe area; the wrapper ignores pointer
 * events outside the button.
 *
 * Desktop (`lg` and up): the same button, handler, label and disabled state
 * renders as a normal white button at the right end of row 2 of the top bar
 * (a portal into the header's page-actions slot), so screens change nothing.
 * Without a slot (no top bar, a test) it floats at every width.
 *
 *   <Fab onClick={openNewTask}>{t("tasks.addTask")}</Fab>
 */
export function Fab({ children, onClick, disabled, icon, className }: FabProps) {
  const desktop = useIsDesktop();
  const slot = useHeaderActionsSlot();
  const content = (
    <>
      <span aria-hidden className="shrink-0">
        {icon ?? <Plus className="h-5 w-5" />}
      </span>
      <span className="min-w-0 truncate">{children}</span>
    </>
  );

  if (desktop && slot) {
    return createPortal(
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={cn(
          "inline-flex h-11 min-w-11 max-w-full cursor-pointer items-center gap-2 rounded-button bg-white px-5 text-item font-bold text-header-green outline-none transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-sage-tint focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100",
          className,
        )}
      >
        {content}
      </button>,
      slot,
    );
  }

  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30",
        // The slot exists: on a desktop window the portal above takes over.
        slot && "lg:hidden",
      )}
    >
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
          {content}
        </button>
      </div>
    </div>
  );
}
