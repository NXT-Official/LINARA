import { cn } from "@/lib/utils";

export interface FilterPill<K extends string = string> {
  key: K;
  label: string;
  /** Optional count. 0 shows "0"; above 99 shows "99+"; negative or NaN is hidden. */
  count?: number;
}

export interface FilterPillsProps<K extends string = string> {
  pills: readonly FilterPill<K>[];
  value: K;
  onChange: (key: K) => void;
  /** What the pills filter, for screen readers: "Task status". */
  label: string;
  /** Colour of the count circle on inactive pills: "grey" (default) or "apricot". */
  countTone?: "grey" | "apricot";
  className?: string;
}

function countText(n: number): string | null {
  if (!Number.isFinite(n) || n < 0) return null;
  return n > 99 ? "99+" : String(Math.floor(n));
}

/**
 * A row of filter pills with optional counts (hm-11 "To do 4 / In progress 1 /
 * Done 3", hm-26 "Needed 5 / Market runs / Repeating items"). Always one line:
 * when the pills do not fit they scroll sideways (snap, no scrollbar, no fade,
 * so nothing shifts). Semantics: a `role="group"` of toggle buttons
 * with `aria-pressed` (exactly one pressed), the same as `ListFilter`; Tab moves between pills, Enter/Space choose. Each pill has a
 * 44px hit area around the 36px visual.
 *
 *   <FilterPills label="Status" pills={[{ key: "todo", label: "To do", count: 4 }]}
 *     value={f} onChange={setF} />
 */
export function FilterPills<K extends string>({
  pills,
  value,
  onChange,
  label,
  countTone = "grey",
  className,
}: FilterPillsProps<K>) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        // The 4px padding (and its negative margin) keeps the focus ring of the first and last pill from being clipped.
        "-mx-1 flex scroll-px-1 snap-x snap-proximity gap-x-2 overflow-x-auto overscroll-x-contain px-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      {pills.map(({ key, label: text, count }) => {
        const active = key === value;
        const badge = count === undefined ? null : countText(count);
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(key)}
            className="group inline-flex min-h-11 max-w-[85%] shrink-0 cursor-pointer snap-start items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          >
            <span
              className={cn(
                "inline-flex min-h-[34px] items-center gap-[7px] rounded-full border px-2.5 text-item transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100",
                active
                  ? "border-header-green bg-header-green font-bold text-white"
                  : "border-neutral-tint bg-white font-semibold text-foreground group-hover:border-header-green group-hover:bg-grey-chip",
              )}
            >
              <span className="min-w-0 truncate">{text}</span>
              {badge && " "}
              {badge && (
                <span
                  className={cn(
                    "grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full px-1 text-chip font-bold",
                    active
                      ? "bg-white/25 text-white"
                      : countTone === "apricot"
                        ? "bg-apricot-tint text-apricot-deep"
                        : "bg-grey-chip text-muted-ink",
                  )}
                >
                  {badge}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
