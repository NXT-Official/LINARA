import { ChevronDown, ChevronUp } from "lucide-react";
import { Children, useState, type ReactNode } from "react";
import { useT } from "@/lib/i18n/locale-context";

/**
 * Shows the first `limit` children and a "Show N more" toggle for the rest,
 * so a list that grows with time (unpaid cutoffs, a bad day's stuck tasks)
 * can't push everything below it off the screen. Children keep their own
 * keys; nested arrays from .map() are flattened.
 */
export function CappedList({
  children,
  limit = 3,
  noun,
  className,
}: {
  children: ReactNode;
  limit?: number;
  /** What the toggle counts, singular and plural: ["task", "tasks"]. */
  noun: [string, string];
  className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const items = Children.toArray(children);
  const hidden = items.length - limit;

  return (
    <>
      <div className={className}>{open || hidden <= 0 ? items : items.slice(0, limit)}</div>
      {hidden > 0 && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="mt-1 inline-flex min-h-11 items-center gap-1 rounded-button px-2 text-body font-medium text-header-green transition-colors duration-150 hover:bg-grey-chip active:bg-neutral-tint motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
        >
          {open ? (
            <>
              <ChevronUp className="h-3.5 w-3.5" /> {t("common.showFewer")}
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5" />{" "}
              {t("common.showMore", { count: hidden, noun: hidden === 1 ? noun[0] : noun[1] })}
            </>
          )}
        </button>
      )}
    </>
  );
}
