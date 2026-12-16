import { ChevronRight, ShoppingCart } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** One white card holding a list of rows split by thin lines (hm-43, hm-28, hm-30). */
export const ROW_CARD =
  "divide-y divide-neutral-tint rounded-card bg-card px-3 shadow-soft lg:border lg:border-neutral-tint lg:px-5";

const TINT = {
  apricot: "bg-apricot-tint text-apricot-deep",
  sage: "bg-sage-tint text-header-green",
  neutral: "bg-grey-chip text-muted-ink",
} as const;

/** The 34px tinted square at the left of a row: a cart, a repeat arrow, receipt lines. */
export function RowIcon({ tone, children }: { tone: keyof typeof TINT; children?: ReactNode }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-[2.125rem] shrink-0 place-items-center rounded-field lg:size-10 [&>svg]:size-[1.125rem]",
        TINT[tone],
      )}
    >
      {children}
    </span>
  );
}

/**
 * A market run in a list: a tinted cart square (apricot while it is in
 * progress, sage when finished), the day in Bold with an optional pill, a
 * muted line with a Bold count, and on the right the amount in Bold over
 * muted notes, then a chevron. The whole row opens the run.
 */
export function MarketRunRow({
  tone,
  title,
  pill,
  sub,
  count,
  amount,
  notes,
  onOpen,
}: {
  tone: keyof typeof TINT;
  title: ReactNode;
  pill?: ReactNode;
  /** Muted text before the Bold count: who went, the team, the task. */
  sub?: ReactNode;
  /** The Bold part of the muted line: "3 of 5 items". */
  count?: ReactNode;
  amount?: ReactNode;
  notes?: ReactNode[];
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="-mx-1 flex min-h-11 w-[calc(100%+0.5rem)] items-center gap-3 rounded-field px-1 py-3 text-left outline-none transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-background focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 press-row motion-reduce:transition-none"
    >
      <RowIcon tone={tone}>
        <ShoppingCart />
      </RowIcon>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 break-words text-item font-bold text-foreground">{title}</span>
          {pill}
        </span>
        {(sub || count) && (
          <span className="flex min-w-0 gap-1 text-small text-muted-ink">
            {sub ? <span className="min-w-0 truncate">{sub}</span> : null}
            {count ? <span className="shrink-0 font-bold">{count}</span> : null}
          </span>
        )}
      </span>
      {(amount || (notes && notes.length > 0)) && (
        <span className="flex shrink-0 flex-col items-end text-right tabular-nums">
          {amount ? <span className="text-item font-bold text-foreground">{amount}</span> : null}
          {notes?.map((n, i) => (
            <span key={i} className="text-small text-muted-ink">
              {n}
            </span>
          ))}
        </span>
      )}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-faint" />
    </button>
  );
}
