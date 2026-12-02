import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import { cn } from "@/lib/utils";

import { useInertHeader } from "./use-inert-header";

/**
 * Presko Haven bottom sheet. Built on the Radix dialog (the primitive behind
 * ui/dialog.tsx) rather than vaul: it gives the focus trap, focus return,
 * Escape, outside-tap close, aria-modal and body scroll lock with no drag
 * gesture state, and its enter/exit animates with plain CSS classes we control
 * (transform and opacity only).
 */
export interface BottomSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The accessible dialog title; a node so one accent word can be coloured. */
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Render the title visually hidden (it still names the dialog). */
  hideTitle?: boolean;
  /** A control at the right of the title row, for example "Save" (hm-35). Not shown when the title is hidden. */
  headerAction?: React.ReactNode;
  /** "card" is white (households sheet), "background" is #F5F6F3 (account sheet). */
  tone?: "card" | "background";
  /** The small grab bar on top (default true). The account sheet is drawn without one (hm-01). */
  handle?: boolean;
  children?: React.ReactNode;
  className?: string;
  /** Accessible name of the hidden close button (translated by the caller). */
  closeLabel?: string;
  /**
   * Called once the sheet has finished closing and focus is back on the
   * opener. Open a follow-up dialog from here, not in the same batch as the
   * close, or the sheet's focus return steals focus from the new dialog.
   */
  onClosed?: () => void;
}

const EASE = "ease-[cubic-bezier(0.2,0.8,0.2,1)]";

export function BottomSheet({
  open,
  onOpenChange,
  title,
  description,
  hideTitle = false,
  headerAction,
  tone = "card",
  handle = true,
  children,
  className,
  closeLabel,
  onClosed,
}: BottomSheetProps) {
  useInertHeader(open);
  const contentRef = React.useRef<HTMLDivElement>(null);
  // The sheet is opened by state, not by a Dialog.Trigger, so Radix has no
  // trigger to give focus back to. Remember the opener ourselves.
  const openerRef = React.useRef<HTMLElement | null>(null);
  if (open && openerRef.current === null && typeof document !== "undefined") {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) openerRef.current = active;
  }

  const titleEl = (
    <DialogPrimitive.Title
      className={cn(
        hideTitle
          ? "sr-only"
          : "text-[0.9375rem] font-bold leading-[1.1] tracking-[-0.02em] text-foreground",
      )}
    >
      {title}
    </DialogPrimitive.Title>
  );

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            // Under the header (z-[51] while inert), so the green header stays bright.
            "fixed inset-0 z-50 bg-foreground/45",
            "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
            "duration-[260ms]",
            EASE,
            "motion-reduce:duration-[1ms]",
          )}
        />
        <DialogPrimitive.Content
          ref={contentRef}
          // A sheet opened by tap must not ring an arbitrary first control:
          // focus starts on the sheet itself; Tab then walks top to bottom
          // and shows the focus ring on the control it lands on.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            contentRef.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            const opener = openerRef.current;
            openerRef.current = null;
            if (opener?.isConnected) {
              event.preventDefault();
              opener.focus();
            }
            onClosed?.();
          }}
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[min(85vh,calc(100dvh-var(--app-header-bottom,0px)))] w-full max-w-[30rem] flex-col overflow-y-auto rounded-t-[28px] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-lift outline-none",
            tone === "background" ? "bg-background" : "bg-card",
            "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-bottom data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-bottom",
            "duration-[260ms]",
            EASE,
            "motion-reduce:slide-in-from-bottom-0 motion-reduce:slide-out-to-bottom-0 motion-reduce:duration-[1ms]",
            !handle && "pt-6",
            className,
          )}
        >
          {handle && (
            <div
              aria-hidden="true"
              className="mx-auto mb-4 h-1 w-9 shrink-0 rounded-full bg-neutral-tint"
            />
          )}
          {headerAction && !hideTitle ? (
            <div className="flex items-start justify-between gap-3">
              {titleEl}
              <div className="-mt-2 shrink-0">{headerAction}</div>
            </div>
          ) : (
            titleEl
          )}
          {description ? (
            <DialogPrimitive.Description className="mt-1 text-small text-muted-ink">
              {description}
            </DialogPrimitive.Description>
          ) : null}
          {children}
          {closeLabel ? (
            <DialogPrimitive.Close className="sr-only focus-visible:not-sr-only focus-visible:mt-2 focus-visible:flex focus-visible:min-h-11 focus-visible:w-full focus-visible:items-center focus-visible:justify-center focus-visible:rounded-button focus-visible:text-body focus-visible:font-semibold focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2">
              {closeLabel}
            </DialogPrimitive.Close>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
