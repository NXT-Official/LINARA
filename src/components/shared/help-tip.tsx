import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";

import { cn } from "@/lib/utils";

import { swallowNextClick } from "./click-guard";

/**
 * Presko Haven help bubbles, two looks (drawn screens hm-19, hm-21, hm-23,
 * hm-27, hm-33):
 * - HelpTip: a "?" in a circle next to a title. Opens a WHITE bubble with a
 *   soft shadow (SemiBold title, muted body).
 * - LearnMore: a small green "i" circle and the words underlined in green.
 *   Opens a DARK GREEN bubble with white text.
 * Both accept the body as a ReactNode, so callers can bold phrases with
 * `richText(t(...), { word: <strong>...</strong> })`. Built on the Radix
 * popover, so tap/Enter/Space open it and outside tap, Escape or a second tap
 * close it, with focus back on the trigger.
 */

type Tone = "default" | "onGreen";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";

const CIRCLE_BASE =
  "inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full font-bold leading-none transition-transform duration-quick ease-spring motion-reduce:transition-none";

// Grows from its "?" (Radix gives the anchor's side as the transform origin);
// the exit is quicker. Reduced motion: a fade only.
const BUBBLE_MOTION = [
  "[overflow-wrap:anywhere] outline-none origin-(--radix-popover-content-transform-origin)",
  "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=open]:duration-small data-[state=open]:ease-spring-standard",
  "data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=closed]:duration-quick data-[state=closed]:ease-spring",
  "motion-reduce:zoom-in-100 motion-reduce:zoom-out-100",
].join(" ");

/**
 * The column the bubbles must stay inside: the phone-width column (30rem,
 * 16px padding) below `lg`, the 75rem container (32px padding) from `lg`.
 */
const COLUMN_PX = 480;
const EDGE_PX = 16;
const DESKTOP_MIN_PX = 1024;
const DESKTOP_COLUMN_PX = 1200;
const DESKTOP_EDGE_PX = 32;

/**
 * The bubble hangs from its anchor (the "?" or the "i" circle), left-aligned
 * with it, with a small pointer notch at the top left. It is wide (nearly the
 * whole column, 16px from each edge) so the text sets in a few lines.
 *
 * On a desktop window (`lg` and up) it opens to the right of its icon instead
 * (the arrow on its left edge), so it does not cover the row of controls or
 * the first card directly under the title or the link; Radix flips it to the
 * left or below when there is no room, and it keeps inside the 75rem container
 * with a readable maximum width.
 */
function Bubble({
  title,
  body,
  look,
  open,
  onDismiss,
}: {
  title?: React.ReactNode;
  body: React.ReactNode;
  look: "white" | "green";
  open: boolean;
  onDismiss: () => void;
}) {
  // A tap outside only dismisses the bubble: close on the press itself (mouse
  // and touch alike) and cancel the click that follows, so the row or button
  // under the finger is not activated. Another bubble's trigger (or this one's) is left to work as a normal tap.
  const contentRef = React.useRef<HTMLDivElement>(null);
  const dismissRef = React.useRef(onDismiss);
  dismissRef.current = onDismiss;
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (contentRef.current?.contains(target)) return;
      if (target.closest("[data-bubble-trigger]")) return;
      swallowNextClick();
      dismissRef.current();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);
  const white = look === "white";
  const viewport = typeof window === "undefined" ? 375 : window.innerWidth;
  const wide = viewport >= DESKTOP_MIN_PX;
  const column = wide ? DESKTOP_COLUMN_PX : COLUMN_PX;
  const pad = wide ? DESKTOP_EDGE_PX : EDGE_PX;
  const edge = Math.max(pad, (viewport - column) / 2 + pad);
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        ref={contentRef}
        side={wide ? "right" : "bottom"}
        align="start"
        sideOffset={wide ? 12 : 9}
        // Right-hand bubble: lift it so the arrow (14px in, 6px half-width) points at the
        // middle of the 18px icon.
        alignOffset={wide ? -11 : 0}
        collisionPadding={{ left: edge, right: edge, top: 12, bottom: 12 }}
        arrowPadding={wide ? 14 : 0}
        style={{ width: `min(calc(100vw - ${edge * 2}px), ${white ? 18 : wide ? 22 : 28}rem)` }}
        className={cn(
          "z-50 shadow-lift",
          white
            ? "rounded-[12px] bg-white px-4 py-3 text-muted-ink"
            : "rounded-[10px] bg-header-green px-3.5 py-3 text-white",
          BUBBLE_MOTION,
        )}
      >
        <PopoverPrimitive.Arrow
          width={12}
          height={6}
          className={white ? "fill-white" : "fill-header-green"}
        />
        {title ? (
          <p
            className={cn("mb-1 text-item font-semibold", white ? "text-foreground" : "text-white")}
          >
            {title}
          </p>
        ) : null}
        <div
          className={cn(
            "text-body leading-[1.3]",
            white ? "[&_b]:text-foreground [&_strong]:text-foreground" : "",
            "[&_b]:font-bold [&_strong]:font-bold",
          )}
        >
          {body}
        </div>
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}

export interface HelpTipProps {
  /** Already-translated bubble title (SemiBold, ink). */
  title: string;
  /** Already-translated bubble text. One or two short lines; a node so phrases can be bold. */
  body: React.ReactNode;
  /** Accessible name of the trigger, for example "About Routines". */
  label: string;
  /** "onGreen" for the white screen title on the green header. */
  tone?: Tone;
  className?: string;
}

export function HelpTip({ title, body, label, tone = "default", className }: HelpTipProps) {
  const [open, setOpen] = React.useState(false);
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          data-bubble-trigger=""
          aria-label={label}
          className={cn(
            // 44px hit area; the negative margin cancels it so the 18px icon
            // sits right after the title and the layout does not move.
            "group relative -m-[13px] inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full align-middle",
            FOCUS,
            tone === "onGreen" && "focus-visible:ring-white focus-visible:ring-offset-header-green",
            className,
          )}
        >
          <PopoverPrimitive.Anchor asChild>
            <span
              aria-hidden="true"
              className={cn(
                CIRCLE_BASE,
                "text-[10px] group-hover:scale-110 group-active:scale-95 lg:h-5 lg:w-5 lg:text-[12px]",
                tone === "onGreen"
                  ? "bg-white/25 text-white group-hover:bg-white/35"
                  : // Desktop draws the quiet one: green on the sage tint.
                    "bg-header-green text-white group-hover:bg-header-green-deep lg:bg-sage-tint lg:text-header-green lg:group-hover:bg-header-green lg:group-hover:text-white",
              )}
            >
              {"?"}
            </span>
          </PopoverPrimitive.Anchor>
        </button>
      </PopoverPrimitive.Trigger>
      <Bubble title={title} body={body} look="white" open={open} onDismiss={() => setOpen(false)} />
    </PopoverPrimitive.Root>
  );
}

export interface LearnMoreProps {
  /** Already-translated "Learn more". */
  linkLabel: string;
  /** Optional bubble title. */
  title?: string;
  /** Already-translated bubble text; a node so phrases can be bold. */
  body: React.ReactNode;
  /** Accessible name of the trigger. Defaults to the visible link text. */
  label?: string;
  /**
   * The small "i" (11.5px) the Money screens draw (hm-46, hm-33, hm-45); the
   * default is the 16px one of Pantry and People (hm-27, hm-47). The words are
   * 11.5px in both.
   */
  compact?: boolean;
  className?: string;
}

export function LearnMore({ linkLabel, title, body, label, compact, className }: LearnMoreProps) {
  const [open, setOpen] = React.useState(false);
  // On a desktop window the bubble opens to the right, so it hangs from the end of the
  // words (not the little "i" at their start) and leaves the link itself readable. On a
  // phone it hangs from the "i" as drawn.
  const wide = typeof window !== "undefined" && window.innerWidth >= DESKTOP_MIN_PX;
  const circle = (
    <span
      aria-hidden="true"
      className={cn(
        CIRCLE_BASE,
        "bg-header-green/85 text-white group-hover:scale-110 group-active:scale-95 lg:bg-sage-tint lg:text-header-green",
        compact ? "h-[11.5px] w-[11.5px] text-[7px]" : "h-4 w-4 text-[9px]",
      )}
    >
      {
        // eslint-disable-next-line i18next/no-literal-string
        "i"
      }
    </span>
  );
  const words = (
    <span className="underline underline-offset-2 group-hover:decoration-2 lg:font-semibold lg:no-underline lg:group-hover:underline">
      {linkLabel}
    </span>
  );
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          data-bubble-trigger=""
          aria-label={label}
          className={cn(
            // 18px line; the 44px hit area is a pseudo-element around it, so it
            // takes no room and the link can sit close under its title.
            "group relative inline-flex h-[18px] cursor-pointer items-center rounded-[4px] text-[11.5px] leading-none text-header-green lg:text-small lg:leading-none",
            "after:absolute after:inset-x-0 after:-inset-y-[13px] after:content-['']",
            compact ? "gap-[3.5px]" : "gap-1",
            FOCUS,
            className,
          )}
        >
          {wide ? circle : <PopoverPrimitive.Anchor asChild>{circle}</PopoverPrimitive.Anchor>}
          {wide ? <PopoverPrimitive.Anchor asChild>{words}</PopoverPrimitive.Anchor> : words}
        </button>
      </PopoverPrimitive.Trigger>
      <Bubble title={title} body={body} look="green" open={open} onDismiss={() => setOpen(false)} />
    </PopoverPrimitive.Root>
  );
}
