import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { holdPointerShield } from "./click-guard";
import { useInertHeader } from "./use-inert-header";

/**
 * The scrolling middle of a dialog opened with `scroll="body"`. On a phone it is
 * a plain wrapper (the whole panel scrolls as drawn); from `lg` it is the one
 * scroll container: the header above it and the footer actions below it (its
 * siblings inside `Modal`) never scroll out of view. The small negative margins
 * and padding keep focus rings from being clipped at its edges.
 */
/** Put on the `<form>` that holds a `ModalBody` and the footer actions (`scroll="body"`). */
export const modalFormClass = "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col";

export function ModalBody({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      data-modal-body=""
      className={`lg:-mx-1.5 lg:-my-1 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:overscroll-contain lg:px-1.5 lg:py-1${
        className ? ` ${className}` : ""
      }`}
    >
      {children}
    </div>
  );
}

/**
 * Every overlay in the app goes through this. Layering, top to bottom:
 * toasts (sonner) > top bar while a dialog is open (z-[51], inert) > modal (z-50) > bottom nav (z-40) > top bar (z-30).
 *
 * - Portalled to <body>, so no parent's stacking context (the sticky header's
 *   backdrop blur, a transformed card) can trap it under the nav again.
 * - A bottom sheet on phones (clear of the home indicator), centred from `sm`;
 *   at `lg` it matches `BottomSheet` as a dialog (30rem, rounded 24px, 20px padding).
 * - Capped to the viewport and scrolls inside itself, so a long form's buttons
 *   are always reachable -- the page behind is scroll-locked and can't help.
 * - Escape closes. A backdrop tap does not by default: most of these are
 *   forms, and a stray tap shouldn't throw away what someone typed.
 * - Named by its first heading for screen readers; focus moves in on open and
 *   returns to whatever opened it on close.
 */
export function Modal({
  onClose,
  children,
  size = "md",
  scroll = "panel",
  closeOnBackdrop = false,
  bare = false,
  placement = "sheet",
}: {
  onClose: () => void;
  children: ReactNode;
  size?: "md" | "lg";
  /**
   * "inner": the content lays out its own scrolling body (header/body/footer).
   * "body": the whole panel scrolls on a phone (as drawn); from `lg` the content
   * wraps its middle in `ModalBody`, so the header and the footer actions stay
   * in view and only the body scrolls.
   */
  scroll?: "panel" | "inner" | "body";
  closeOnBackdrop?: boolean;
  /** No panel chrome -- for a media lightbox. */
  bare?: boolean;
  /**
   * "sheet" (default): a bottom sheet on phones, centred from `sm`.
   * "center": a small centred card at every width (the log out dialog, hm-08).
   */
  placement?: "sheet" | "center";
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Declared before the focus-return effect, so the header is live again
  // before focus goes back to whatever opened the dialog.
  useInertHeader(true);

  // Centred cards (and every dialog from sm) grow from what opened them: set
  // the origin before the first frame, while focus is still on the opener.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const from = document.activeElement;
    if (!panel || bare || !(from instanceof HTMLElement) || from === document.body) return;
    const wide = typeof matchMedia === "function" && matchMedia("(min-width: 640px)").matches;
    if (placement !== "center" && !wide) return;
    const r = panel.getBoundingClientRect();
    const o = from.getBoundingClientRect();
    if (!r.width || !o.width) return;
    const ox = panel.offsetWidth / 2 + (o.left + o.width / 2 - (r.left + r.width / 2));
    const oy = panel.offsetHeight / 2 + (o.top + o.height / 2 - (r.top + r.height / 2));
    panel.style.transformOrigin = `${Math.round(ox)}px ${Math.round(oy)}px`;
    // Mount only, like the opener capture below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;

    const heading = panel?.querySelector<HTMLElement>("h1, h2, h3");
    if (panel && heading) {
      if (!heading.id) heading.id = headingId;
      panel.setAttribute("aria-labelledby", heading.id);
    }
    panel?.focus({ preventScroll: true });

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      // The dialog is gone at once: keep swallowing taps for a moment, so a
      // double click on its button does not land on the page behind it.
      holdPointerShield();
      opener?.focus?.({ preventScroll: true });
    };
  }, [headingId]);

  if (typeof document === "undefined") return null;

  const width = size === "lg" ? "sm:max-w-lg" : "sm:max-w-[30rem]";
  const centred = placement === "center" && !bare;
  // Focus starts on the panel itself: a keyboard user sees where they are.
  const focusRing = "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green";
  const panelCls = bare
    ? "max-h-full outline-none"
    : centred
      ? [
          "w-full max-w-[22rem] rounded-[24px] bg-card px-5 pb-5 pt-7 shadow-lift outline-none",
          focusRing,
          // Scales from 0.96 with a fade (styles.css, "Modal").
          "m-modal-zoom motion-reduce:animate-none",
          "max-h-full overflow-y-auto overscroll-contain",
        ].join(" ")
      : [
          // Phone: a sheet flush to the bottom edge with rounded top corners,
          // home-indicator space inside its padding (as the drawn sheets). From
          // sm: a centred card. Transform and opacity only.
          "w-full max-w-[30rem] rounded-t-[20px] bg-card p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-lift outline-none",
          focusRing,
          "sm:rounded-[20px] sm:pb-4 lg:rounded-[24px] lg:p-5",
          width,
          // Rises with the sheet spring on a phone, scales in from sm (styles.css, "Modal").
          "m-modal-sheet motion-reduce:animate-none",
          "max-h-full",
          scroll === "panel"
            ? "overflow-y-auto overscroll-contain"
            : scroll === "body"
              ? "overflow-y-auto overscroll-contain lg:flex lg:flex-col lg:overflow-hidden"
              : "flex flex-col overflow-hidden",
        ].join(" ");

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex [--modal-pt:calc(var(--app-header-bottom,0px)+0.75rem)] lg:[--modal-pt:calc(var(--app-header-bottom,0px)+1.5rem)] m-modal-backdrop justify-center motion-reduce:animate-none ${
        bare
          ? "items-center bg-foreground/70 p-4"
          : centred
            ? "items-center bg-foreground/45 p-6 pb-[var(--modal-pb)] lg:pb-6"
            : "items-end bg-foreground/45 sm:items-center sm:p-3 lg:px-6 lg:pb-6"
      }`}
      // The dialog stays clear of the (bright, inert) header.
      style={
        bare
          ? undefined
          : {
              // Phone and tablet: 12px under the header. From lg: 24px, like the bottom
              // margin, so a tall dialog is capped to the window with room on both sides.
              paddingTop: "var(--modal-pt)",
              // Phone: centred dialogs balance the space so they sit on the screen's middle.
              // From lg they centre in the space under the header, like the sheet dialogs
              // (see the `lg:pb-3` on the wrapper); a class cannot beat inline style, so the
              // phone's padding is a CSS variable the class below swaps out.
              ...(centred
                ? ({
                    "--modal-pb": "calc(var(--app-header-bottom, 0px) + 0.75rem)",
                  } as CSSProperties)
                : {}),
            }
      }
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={panelRef} role="dialog" aria-modal="true" tabIndex={-1} className={panelCls}>
        {children}
      </div>
    </div>,
    document.body,
  );
}
