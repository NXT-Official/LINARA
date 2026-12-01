import type { ComponentType } from "react";

/**
 * One choice among a few, shown side by side: the Pass layout, the Schedule
 * and People sections, the plan's view. Every option is a 44px target, one
 * look everywhere (UI/UX audit 2026-10-29: they were 30–32px and each page
 * drew its own).
 */
export function Segmented<K extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** What the group switches, for screen readers: "Pass layout". */
  label: string;
  options: readonly { key: K; label: string; Icon?: ComponentType<{ className?: string }> }[];
  value: K;
  onChange: (key: K) => void;
}) {
  return (
    <div className="inline-flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map(({ key, label: text, Icon }) => {
        const active = value === key;
        return (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            aria-pressed={active}
            className="group inline-flex min-h-11 items-center rounded-full py-[7px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          >
            <span
              className={`inline-flex min-h-[30px] items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-body font-medium transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
                active
                  ? "bg-header-green text-white"
                  : "border border-neutral-tint bg-background text-foreground group-hover:border-header-green"
              }`}
            >
              {Icon && <Icon className="h-4 w-4" aria-hidden />}
              {text}
            </span>
          </button>
        );
      })}
    </div>
  );
}
