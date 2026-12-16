import type { ReactNode } from "react";

/**
 * The 36px white square the planner's header row draws (arrows, filter) and
 * the "Today" pill: the visual is 36px tall, the button around it is 44px so
 * it is easy to tap, and a -4px margin keeps the visual on the column edge.
 */
export function PlannerSquareButton({
  children,
  onClick,
  label,
  disabled,
  pressedTone = false,
  wide = false,
  haspopup,
  className = "",
}: {
  children: ReactNode;
  onClick: () => void;
  label?: string;
  disabled?: boolean;
  /** The filter is narrowing the plan: green tint, so it can't go unseen. */
  pressedTone?: boolean;
  /** A pill with words ("Today") instead of an icon square. */
  wide?: boolean;
  haspopup?: "dialog";
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-haspopup={haspopup}
      disabled={disabled}
      className={`group -mx-1 -my-1 grid h-11 shrink-0 place-items-center rounded-button outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 ${
        wide ? "min-w-11 px-1" : "w-11"
      } ${className}`}
    >
      <span
        className={`grid h-9 place-items-center rounded-button border shadow-soft transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-hover:bg-background group-active:scale-95 group-disabled:group-active:scale-100 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
          wide ? "px-3.5 text-item font-bold text-accent-word" : "w-9 text-foreground"
        } ${
          pressedTone
            ? "border-header-green bg-sage-tint text-header-green"
            : "border-neutral-tint bg-card"
        } ${wide ? "lg:border-apricot" : ""}`}
      >
        {children}
      </span>
    </button>
  );
}
