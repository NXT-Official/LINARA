import * as React from "react";
import * as PopoverPrimitive from "@radix-ui/react-popover";

import { cn } from "@/lib/utils";

/**
 * Presko Haven help tooltips: a "?" next to a title (HelpTip) or an "i" with
 * the words "Learn more" for text with no title (LearnMore). Both open the same
 * dark bubble. Built on the Radix popover, so tap/Enter/Space open it and
 * outside tap, Escape or a second tap close it, with focus back on the trigger.
 */

type Tone = "default" | "onGreen";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";

const CIRCLE_BASE =
  "inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full font-bold leading-none transition-transform duration-150 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none";

function Bubble({ title, body }: { title?: React.ReactNode; body: React.ReactNode }) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        side="bottom"
        align="start"
        sideOffset={8}
        collisionPadding={12}
        className={cn(
          "z-50 w-max max-w-[min(13.75rem,calc(100vw-1.5rem))] rounded-[12px] bg-foreground px-3 py-2.5 text-small text-white shadow-lift outline-none",
          "[overflow-wrap:anywhere]",
          "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:duration-[160ms]",
          "data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1",
          "ease-[cubic-bezier(0.2,0.8,0.2,1)]",
          "motion-reduce:data-[side=bottom]:slide-in-from-top-0 motion-reduce:data-[side=top]:slide-in-from-bottom-0 motion-reduce:duration-[1ms]",
        )}
      >
        {title ? <p className="mb-0.5 text-xs font-semibold text-apricot">{title}</p> : null}
        <p>{body}</p>
        <PopoverPrimitive.Arrow className="fill-foreground" width={12} height={6} />
      </PopoverPrimitive.Content>
    </PopoverPrimitive.Portal>
  );
}

export interface HelpTipProps {
  /** Already-translated bubble title (apricot). */
  title: string;
  /** Already-translated bubble text. One or two short lines. */
  body: string;
  /** Accessible name of the trigger, for example "About Routines". */
  label: string;
  /** "onGreen" for the white screen title on the green header. */
  tone?: Tone;
  className?: string;
}

export function HelpTip({ title, body, label, tone = "default", className }: HelpTipProps) {
  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn(
            // 44px hit area; the negative margin cancels it so the 18px icon
            // sits right after the title and the layout does not move.
            "group relative -m-[13px] inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full align-middle",
            FOCUS,
            tone === "onGreen" && "focus-visible:ring-offset-header-green",
            className,
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              CIRCLE_BASE,
              "text-[10px] group-hover:scale-110 group-active:scale-95",
              tone === "onGreen"
                ? "bg-white/20 text-white group-hover:bg-white/30"
                : "bg-sage-tint text-header-green group-hover:bg-ring-track",
            )}
          >
            {"?"}
          </span>
        </button>
      </PopoverPrimitive.Trigger>
      <Bubble title={title} body={body} />
    </PopoverPrimitive.Root>
  );
}

export interface LearnMoreProps {
  /** Already-translated "Learn more". */
  linkLabel: string;
  /** Optional bubble title. */
  title?: string;
  /** Already-translated bubble text. */
  body: string;
  /** Accessible name of the trigger. Defaults to the visible link text. */
  label?: string;
  className?: string;
}

export function LearnMore({ linkLabel, title, body, label, className }: LearnMoreProps) {
  return (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn(
            "group inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-field text-small font-semibold text-header-green",
            FOCUS,
            className,
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              CIRCLE_BASE,
              "bg-sage-tint text-[10px] italic text-header-green group-hover:scale-110 group-hover:bg-ring-track group-active:scale-95",
            )}
          >
            {
              // eslint-disable-next-line i18next/no-literal-string
              "i"
            }
          </span>
          <span className="group-hover:underline">{linkLabel}</span>
        </button>
      </PopoverPrimitive.Trigger>
      <Bubble title={title} body={body} />
    </PopoverPrimitive.Root>
  );
}
