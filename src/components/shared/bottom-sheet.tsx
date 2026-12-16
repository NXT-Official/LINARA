import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

import { useSwipeToClose } from "@/lib/motion/use-swipe-to-close";
import { cn } from "@/lib/utils";

import { holdPointerShield } from "./click-guard";
import { useInertHeader } from "./use-inert-header";
import { useIsDesktop } from "./use-is-desktop";

/**
 * Presko Haven bottom sheet. Built on the Radix dialog (the primitive behind
 * ui/dialog.tsx) rather than vaul: it gives the focus trap, focus return,
 * Escape, outside-tap close, aria-modal and body scroll lock, and its
 * enter/exit animates with plain CSS we control (transform and opacity only).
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
 * - `lg` and up with `sidePanel`: a full-height panel (440px) on the right edge
 *   that slides in from it (hm-40 "Shift"). Same dialog again: focus trap, Escape,
 *   backdrop close, `onClosed`. Reduced motion: it fades instead of sliding.
 *   Below `lg` it is the ordinary bottom sheet.
 *
 * Motion (styles.css "Sheets and dialogs"): CSS transitions driven by
 * `data-motion` (enter, open, exit), so a close half-way through opening
 * reverses from where the sheet is. Phone: rises with the sheet spring and a
 * few pixels of overshoot, the backdrop fading in step; the exit is faster,
 * with no overshoot; swipe down to close on touch (lib/motion/use-swipe-to-close).
 * Desktop: scales from 0.96 with a fade, from the trigger (or the anchor).
 * The sheet stays mounted until its exit has finished, then unmounts, and
 * `onClosed` runs after that (also after a swipe-close).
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
  /** Desktop only: a full-height 440px panel sliding in from the right edge (see above). Off by default. */
  sidePanel?: boolean;
}

type Phase = "enter" | "open" | "exit" | "gone";

const useIsoLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect;

/** The longest transition (duration + delay) on an element, in ms; 0 without CSS (tests). */
function transitionMs(el: HTMLElement): number {
  if (typeof getComputedStyle !== "function") return 0;
  const cs = getComputedStyle(el);
  const ms = (v: string | undefined) =>
    (v || "").split(",").map((part) => {
      const n = parseFloat(part);
      if (Number.isNaN(n)) return 0;
      return part.trim().endsWith("ms") ? n : n * 1000;
    });
  const durations = ms(cs.transitionDuration);
  const delays = ms(cs.transitionDelay);
  return Math.max(0, ...durations.map((d, i) => d + (delays[i] ?? delays[0] ?? 0)));
}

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
  sidePanel = false,
}: BottomSheetProps) {
  useInertHeader(open);
  const desktop = useIsDesktop();
  // Mounted from the moment it opens until its exit has finished.
  const [phase, setPhase] = React.useState<Phase>(open ? "enter" : "gone");
  let shown = phase;
  if (open && (phase === "gone" || phase === "exit")) {
    // Re-opened mid-exit: straight back to open, from where it is.
    shown = phase === "gone" ? "enter" : "open";
    setPhase(shown);
  } else if (!open && (phase === "enter" || phase === "open")) {
    shown = "exit";
    setPhase(shown);
  }
  const mounted = shown !== "gone";
  // However it ends (a button, Escape, unmount), taps in the next moment must
  // not reach the page once the backdrop has finished fading out.
  React.useEffect(() => {
    if (!open) return;
    return () => holdPointerShield();
  }, [open]);
  const [pos, setPos] = React.useState<{ top: number; left?: number; right?: number } | null>(null);
  // Measured once the header is inert (it does not move), and again on resize.
  React.useLayoutEffect(() => {
    if (!mounted || !desktop || !anchorRef) {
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
  }, [mounted, desktop, anchorRef, anchorAlign]);
  const popover = desktop && !!anchorRef && pos !== null;
  const side = desktop && sidePanel && !popover;
  // Slides in from, and back out to, the right edge. With reduced motion the stylesheet's
  // fade stays in charge, so nothing is set here.
  const slideStyle: React.CSSProperties | undefined =
    side &&
    !(
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      ? {
          transform: shown === "open" ? "translateX(0)" : "translateX(100%)",
          opacity: 1,
        }
      : undefined;
  const contentRef = React.useRef<HTMLDivElement | null>(null);
  const overlayRef = React.useRef<HTMLDivElement | null>(null);
  // The portal mounts its content a render later: wait for the element itself.
  const [contentEl, setContentEl] = React.useState<HTMLDivElement | null>(null);
  const setContent = React.useCallback((el: HTMLDivElement | null) => {
    contentRef.current = el;
    setContentEl(el);
  }, []);
  // The sheet is opened by state, not by a Dialog.Trigger, so Radix has no
  // trigger to give focus back to. Remember the opener ourselves.
  const openerRef = React.useRef<HTMLElement | null>(null);
  if (open && openerRef.current === null && typeof document !== "undefined") {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) openerRef.current = active;
  }

  // Enter: the first frame is drawn off-screen (small, on desktop), then it moves in.
  useIsoLayoutEffect(() => {
    if (shown !== "enter" || !contentEl) return;
    contentEl.toggleAttribute("data-at-top", contentEl.scrollTop <= 0);
    if (desktop) {
      // Grow from what opened it (the anchor for a popover), else from the centre.
      const from = anchorRef?.current ?? openerRef.current;
      if (from?.isConnected) {
        const r = contentEl.getBoundingClientRect();
        const o = from.getBoundingClientRect();
        const ox = contentEl.offsetWidth / 2 + (o.left + o.width / 2 - (r.left + r.width / 2));
        const oy = contentEl.offsetHeight / 2 + (o.top + o.height / 2 - (r.top + r.height / 2));
        contentEl.style.transformOrigin = `${Math.round(ox)}px ${Math.round(oy)}px`;
      }
    }
    // Commit the starting style before the open one, so it transitions.
    void contentEl.getBoundingClientRect();
    setPhase((p) => (p === "enter" ? "open" : p));
  }, [shown, contentEl, desktop, anchorRef]);

  // Exit: unmount once the panel has finished moving out (at once without CSS).
  useIsoLayoutEffect(() => {
    if (shown !== "exit") return;
    const el = contentRef.current;
    const ms = el ? transitionMs(el) : 0;
    if (!el || ms <= 0) {
      setPhase("gone");
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      setPhase((p) => (p === "exit" ? "gone" : p));
    };
    const onEnd = (e: TransitionEvent) => {
      if (e.target === el && (e.propertyName === "transform" || e.propertyName === "opacity")) {
        finish();
      }
    };
    el.addEventListener("transitionend", onEnd);
    // A hidden tab never fires transitionend.
    const timer = window.setTimeout(finish, ms + 100);
    return () => {
      done = true;
      el.removeEventListener("transitionend", onEnd);
      window.clearTimeout(timer);
    };
  }, [shown]);

  const onSwipeStart = useSwipeToClose({
    enabled: !desktop && open,
    panelRef: contentRef,
    backdropRef: overlayRef,
    onClose: () => onOpenChange(false),
  });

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
      {mounted && (
        <DialogPrimitive.Portal forceMount>
          <DialogPrimitive.Overlay
            forceMount
            ref={overlayRef}
            data-motion={shown}
            // Under the header (z-[51] while inert), so the green header stays bright.
            className="m-backdrop fixed inset-0 z-50 touch-none bg-foreground/45"
          />
          <DialogPrimitive.Content
            forceMount
            ref={setContent}
            data-motion={shown}
            data-swipe={desktop ? undefined : ""}
            onPointerDown={onSwipeStart}
            onScroll={(e) =>
              e.currentTarget.toggleAttribute("data-at-top", e.currentTarget.scrollTop <= 0)
            }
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
                : slideStyle
            }
            className={cn(
              side
                ? "fixed inset-y-0 right-0 z-[52] flex w-[27.5rem] max-w-full flex-col overflow-hidden rounded-none p-7 shadow-lift outline-none"
                : popover
                  ? // Desktop popover under its button: above the (lifted, inert) header it hangs from.
                    "fixed z-[52] flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col overflow-y-auto rounded-[20px] p-4 pt-4 shadow-lift outline-none"
                  : [
                      "fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[min(85vh,calc(100dvh-var(--app-header-bottom,0px)))] w-full max-w-[30rem] flex-col overflow-y-auto rounded-t-[28px] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-lift outline-none",
                      // Desktop dialog: centred in the space under the header.
                      "lg:inset-auto lg:left-1/2 lg:top-[calc(50dvh+var(--app-header-bottom,0px)/2)] lg:mx-0 lg:max-h-[calc(100dvh-var(--app-header-bottom,0px)-3rem)] lg:w-[calc(100%-3rem)] lg:overflow-hidden lg:-translate-x-1/2 lg:-translate-y-1/2 lg:rounded-[24px] lg:p-5 lg:pb-5",
                    ],
              tone === "background"
                ? "bg-background [--sheet-fill:var(--background)]"
                : "bg-card [--sheet-fill:var(--card)]",
              // Keyboard focus lands on the panel itself: show it.
              "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green",
              "m-sheet",
              !handle && "pt-6",
              popover ? "pt-4" : !handle && "lg:pt-5",
              className,
            )}
          >
            {handle && (
              <div
                aria-hidden="true"
                data-sheet-drag-zone=""
                // The 4px bar; the pseudo-element is a finger-sized place to grab it.
                className="relative mx-auto mb-4 h-1 w-9 shrink-0 rounded-full bg-neutral-tint before:absolute before:-inset-x-12 before:-inset-y-4 before:content-[''] lg:hidden"
              />
            )}
            {headerAction && !hideTitle ? (
              <div
                data-sheet-drag-zone=""
                className="flex shrink-0 items-start justify-between gap-3 lg:items-center"
              >
                {titleEl}
                <div className="-mt-2 shrink-0 lg:-my-2">{headerAction}</div>
              </div>
            ) : (
              <div data-sheet-drag-zone="" className="flex shrink-0 flex-col">
                {titleEl}
              </div>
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
      )}
    </DialogPrimitive.Root>
  );
}
