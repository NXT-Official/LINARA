import type { ComponentType } from "react";

import { cn } from "@/lib/utils";

/**
 * One choice among a few, shown side by side (hm-09 "Overview / People /
 * Tasks", hm-13 "Week / Members / List / Month"): a `grey-chip` track with
 * 4px padding and equal-width options; the chosen one is a white pill with a
 * soft shadow and Bold ink text, the others are muted Medium. Each option has
 * a 44px hit area (the visual is shorter, as drawn). `aria-pressed` buttons in
 * a `role="group"`.
 *
 * `equal={false}` gives the older natural-width, wrapping row inside the same
 * track. `size="lg"` is the taller Today switch (hm-09): a 44px track with a
 * 40px pill, as drawn there; the default is the hm-13 size.
 */
export function Segmented<K extends string>({
  label,
  options,
  value,
  onChange,
  equal = true,
  size = "md",
  className,
}: {
  /** What the group switches, for screen readers: "Pass layout". */
  label: string;
  options: readonly { key: K; label: string; Icon?: ComponentType<{ className?: string }> }[];
  value: K;
  onChange: (key: K) => void;
  /** Equal-width options filling the track (default). */
  equal?: boolean;
  /** `lg` is the Today switch (hm-09); `md` the Schedule one (hm-13). */
  size?: "md" | "lg";
  className?: string;
}) {
  const lg = size === "lg";
  return (
    <div
      className={cn(
        "bg-grey-chip",
        lg ? "gap-0 rounded-[13px] border border-neutral-tint p-px" : "gap-1 rounded-button p-1",
        equal ? "flex w-full" : "inline-flex flex-wrap",
        className,
      )}
      role="group"
      aria-label={label}
    >
      {options.map(({ key, label: text, Icon }) => {
        const active = value === key;
        return (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            aria-pressed={active}
            className={cn(
              // The 26px (lg: 40px) visual is the button; the pseudo-element grows the hit area to 44px.
              "group relative inline-flex min-w-0 items-center justify-center gap-1.5 outline-none before:absolute before:inset-x-0 before:content-[''] focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2",
              lg
                ? "min-h-10 rounded-[11px] px-2 text-[12.5px] before:-inset-y-0.5"
                : "min-h-[1.625rem] rounded-[9px] px-1.5 py-1 text-small before:-inset-y-[9px]",
              "transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100",
              equal && "flex-1",
              active
                ? "bg-white font-bold text-foreground shadow-[0_1px_3px_0_rgb(30_43_32/0.14)]"
                : "font-medium text-muted-ink hover:text-foreground",
            )}
          >
            {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden />}
            <span className={cn("min-w-0", equal ? "truncate" : "whitespace-nowrap")}>{text}</span>
          </button>
        );
      })}
    </div>
  );
}
