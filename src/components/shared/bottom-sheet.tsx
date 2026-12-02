import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import { cn } from "@/lib/utils";

import { holdPointerShield } from "./click-guard";
import { useInertHeader } from "./use-inert-header";
import { useIsDesktop } from "./use-is-desktop";

/**
 * Presko Haven bottom sheet. Built on the Radix dialog (the primitive behind
 * ui/dialog.tsx) rather than vaul: it gives the focus trap, focus return,
 * Escape, outside-tap close, aria-modal and body scroll lock with no drag
 * gesture state, and its enter/exit animates with plain CSS classes we control
 * (transform and opacity only).
 *
 * Presentation by width (same dialog, focus trap, Escape, backdrop close and
 * `onClosed` everywhere):
 * - below `lg`: a sheet on the bottom edge of the phone column;
 * - `lg` and up: a centred dialog (max 30rem, rounded on every corner, no grab
 *   handle, centred in the space under the green header, scrolling inside);
 * - `lg` and up with `anchorRef`: a popover (22rem) hanging under that element,
 *   right- or left-aligned with it. It is the same modal dialog, so every
 *   focus rule is unchanged; only where it sits differs. If the anchor is
 *   missing it is the centred dialog.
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
  /** Desktop only: hang the sheet under this element as a popover (see above). */
  anchorRef?: React.RefObject<HTMLElement | null>;
  /** Which edge of the anchor the popover lines up with. Default "start" (left). */
  anchorAlign?: "start" | "end";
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
  anchorRef,
  anchorAlign = "start",
}: BottomSheetProps) {
  useInertHeader(open);
  const desktop = useIsDesktop();
  // However it ends (a button, Escape, unmount), taps in the next moment must
  // not reach the page once the backdrop has finished fading out.
  React.useEffect(() => {
    if (!open) return;
    return () => holdPointerShield();
  }, [open]);
  const [pos, setPos] = React.useState<{ top: number; left?: number; right?: number } | null>(null);
  // Measured once the header is inert (it does not move), and again on resize.
  React.useLayoutEffect(() => {
    if (!open || !desktop || !anchorRef) {
      setPos(null);
      return;
    }
    const place = () => {
      const el = anchorRef.current;
      if (!el) return setPos(null);
      const r = el.getBoundingClientRect();
      const top = Math.round(r.bottom + 8);
      setPos(
        anchorAlign === "end"
          ? { top, right: Math.max(16, Math.round(window.innerWidth - r.right)) }
          : { top, left: Math.max(16, Math.round(r.left)) },
      );
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, desktop, anchorRef, anchorAlign]);
  const popover = desktop && !!anchorRef && pos !== null;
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
          style={
            popover && pos
              ? {
                  top: pos.top,
                  left: pos.left,
                  right: pos.right,
                  maxHeight: `calc(100dvh - ${pos.top}px - 1rem)`,
                }
              : undefined
          }
          className={cn(
            popover
              ? // Desktop popover under its button: above the (lifted, inert) header it hangs from.
                "fixed z-[52] flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col overflow-y-auto rounded-[20px] p-4 pt-4 shadow-lift outline-none"
              : [
                  "fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[min(85vh,calc(100dvh-var(--app-header-bottom,0px)))] w-full max-w-[30rem] flex-col overflow-y-auto rounded-t-[28px] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-lift outline-none",
                  // Desktop dialog: centred in the space under the header.
                  "lg:inset-auto lg:left-1/2 lg:top-[calc(50dvh+var(--app-header-bottom,0px)/2)] lg:mx-0 lg:max-h-[calc(100dvh-var(--app-header-bottom,0px)-3rem)] lg:w-[calc(100%-3rem)] lg:overflow-hidden lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-[24px] lg:p-5 lg:pb-5",
                ],
            tone === "background" ? "bg-background" : "bg-card",
            // Keyboard focus lands on the panel itself: show it.
            "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green",
            "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0",
            popover
              ? "data-[state=open]:slide-in-from-top-2 data-[state=closed]:slide-out-to-top-2"
              : "data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom lg:data-[state=closed]:slide-out-to-bottom-0 lg:data-[state=open]:slide-in-from-bottom-2",
            "duration-[260ms]",
            EASE,
            "motion-reduce:slide-in-from-bottom-0 motion-reduce:slide-out-to-bottom-0 motion-reduce:duration-[1ms]",
            !handle && "pt-6",
            popover ? "pt-4" : !handle && "lg:pt-5",
            className,
          )}
        >
          {handle && (
            <div
              aria-hidden="true"
              className="mx-auto mb-4 h-1 w-9 shrink-0 rounded-full bg-neutral-tint lg:hidden"
            />
          )}
          {headerAction && !hideTitle ? (
            <div className="flex shrink-0 items-start justify-between gap-3 lg:items-center">
              {titleEl}
              <div className="-mt-2 shrink-0 lg:-my-2">{headerAction}</div>
            </div>
          ) : (
            titleEl
          )}
          {description ? (
            <DialogPrimitive.Description className="mt-1 shrink-0 text-small text-muted-ink">
              {description}
            </DialogPrimitive.Description>
          ) : null}
          {/* The one scroll container of the desktop dialog: the title row stays above it
              and the close link below it. On a phone this is a plain column, so the sheet
              scrolls as a whole exactly as before. */}
          <div
            data-sheet-body=""
            className="flex shrink-0 flex-col lg:-mx-1.5 lg:-my-1 lg:min-h-0 lg:flex-1 lg:shrink lg:overflow-y-auto lg:overscroll-contain lg:px-1.5 lg:py-1"
          >
            {children}
          </div>
          {closeLabel ? (
            <DialogPrimitive.Close className="sr-only focus-visible:not-sr-only focus-visible:mt-2 focus-visible:shrink-0 focus-visible:flex focus-visible:min-h-11 focus-visible:w-full focus-visible:items-center focus-visible:justify-center focus-visible:rounded-button focus-visible:text-body focus-visible:font-semibold focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2">
              {closeLabel}
            </DialogPrimitive.Close>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
