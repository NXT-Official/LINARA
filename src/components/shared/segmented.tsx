import { useRef, type ComponentType, type KeyboardEvent } from "react";

import { useSlidingIndicator } from "@/lib/motion/sliding-indicator";
import { swapView } from "@/lib/motion/view-transitions";
import { cn } from "@/lib/utils";

/**
 * One choice among a few, shown side by side (hm-09 "Overview / People /
 * Tasks", hm-13 "Week / Members / List / Month"): a `grey-chip` track with
 * 4px padding and equal-width options; the chosen one is a white pill with a
 * soft shadow and Bold ink text, the others are muted Medium. Each option has
 * a 44px hit area (the visual is shorter, as drawn).
 *
 * Semantics: a `role="radiogroup"` of `role="radio"` buttons (`aria-checked`).
 * It switches a view in place, one choice always on, like radios: the group is
 * ONE Tab stop (the chosen option has `tabIndex 0`, the others -1), and the
 * arrow keys (Left/Up and Right/Down, wrapping) plus Home and End move to the
 * neighbour and choose it at once. Today's Overview / People / Tasks and the
 * planner's Week / Members / List / Month all behave this way. (Not a tablist:
 * it has no panels of its own, and the header's sub-tabs are the tablist.)
 *
 * `equal={false}` gives the older natural-width, wrapping row inside the same
 * track. `size="lg"` is the taller Today switch (hm-09): a 44px track with a
 * 40px pill, as drawn there; the default is the hm-13 size.
 *
 * Motion: the white thumb glides to the chosen option (transform only,
 * interruptible). With `panelId` (the element showing the chosen view) the
 * view cross-fades with a few pixels of slide in the direction of travel
 * (View Transitions API where available; otherwise it simply changes).
 */
export function Segmented<K extends string>({
  label,
  options,
  value,
  onChange,
  equal = true,
  size = "md",
  className,
  panelId,
}: {
  /** What the group switches, for screen readers: "Pass layout". */
  label: string;
  options: readonly {
    key: K;
    label: string;
    Icon?: ComponentType<{ className?: string }>;
    /** How many are behind this choice, in a small badge after the words. */
    count?: number;
  }[];
  value: K;
  onChange: (key: K) => void;
  /** Equal-width options filling the track (default). */
  equal?: boolean;
  /** `lg` is the Today switch (hm-09); `md` the Schedule one (hm-13). */
  size?: "md" | "lg";
  className?: string;
  /** id of the element that shows the chosen view: it cross-fades when the choice changes. */
  panelId?: string;
}) {
  const lg = size === "lg";
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const chosen = options.some((o) => o.key === value) ? value : options[0]?.key;
  const groupRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  useSlidingIndicator({
    containerRef: groupRef,
    indicatorRef: thumbRef,
    selector: '[aria-checked="true"]',
    selected: value,
    layoutKey: options.map((o) => `${o.key}:${o.label}:${o.count ?? ""}`).join("|"),
  });

  const choose = (key: K) => {
    const from = options.findIndex((o) => o.key === chosen);
    const to = options.findIndex((o) => o.key === key);
    const panel = panelId && from !== to ? document.getElementById(panelId) : null;
    if (!panel) return onChange(key);
    swapView(() => onChange(key), {
      kind: "swap",
      dir: to > from ? 1 : -1,
      panel,
      control: groupRef.current,
    });
  };

  const move = (to: number) => {
    const next = options[(to + options.length) % options.length];
    if (!next) return;
    choose(next.key);
    refs.current[next.key]?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = options.findIndex((o) => o.key === chosen);
    if (e.key === "ArrowRight" || e.key === "ArrowDown") move(at + 1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") move(at - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(options.length - 1);
    else return;
    e.preventDefault();
  };

  return (
    <div
      ref={groupRef}
      className={cn(
        "relative bg-grey-chip",
        lg ? "gap-0 rounded-[13px] border border-neutral-tint p-px" : "gap-1 rounded-button p-1",
        equal ? "flex w-full" : "inline-flex flex-wrap",
        className,
      )}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      <span
        ref={thumbRef}
        aria-hidden
        className={cn(
          "slide-indicator bg-white shadow-[0_1px_3px_0_rgb(30_43_32/0.14)]",
          lg ? "rounded-[11px]" : "rounded-[9px]",
        )}
      />
      {options.map(({ key, label: text, Icon, count }) => {
        const active = value === key;
        return (
          <button
            key={key}
            ref={(el) => {
              refs.current[key] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={key === chosen ? 0 : -1}
            data-indicator-fill={active ? "on" : undefined}
            onClick={() => choose(key)}
            className={cn(
              // The 26px (lg: 40px) visual is the button; the pseudo-element grows the hit area to 44px.
              "group relative inline-flex min-w-0 items-center justify-center gap-1.5 outline-none before:absolute before:inset-x-0 before:content-[''] focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2",
              lg
                ? "min-h-10 rounded-[11px] px-2 text-[12.5px] before:-inset-y-0.5"
                : "min-h-[1.625rem] rounded-[9px] px-1.5 py-1 text-small before:-inset-y-[9px] lg:min-h-8 lg:px-3.5 lg:text-body lg:before:-inset-y-1.5",
              equal && "flex-1",
              active
                ? "bg-white font-bold text-foreground shadow-[0_1px_3px_0_rgb(30_43_32/0.14)]"
                : "font-medium text-muted-ink hover:bg-neutral-tint/70 hover:text-foreground",
            )}
          >
            {Icon && <Icon className="relative h-4 w-4 shrink-0" aria-hidden />}
            <span className={cn("relative min-w-0", equal ? "truncate" : "whitespace-nowrap")}>
              {text}
            </span>
            {count !== undefined && (
              <span className="relative shrink-0 rounded-[8px] bg-sage-tint px-1.5 text-chip font-semibold leading-4 tabular-nums text-header-green">
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
