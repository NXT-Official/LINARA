import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useT } from "@/lib/i18n/locale-context";

/**
 * A team's block inside a card that already exists (the Today Routines card):
 * the same header as `TeamGroup` (name, head count, one-line summary, needs-you
 * count, open/close) drawn flat, with no card of its own.
 */
export function BareTeamGroup({
  title,
  count,
  summary,
  attention = 0,
  defaultOpen,
  children,
}: {
  title: string;
  count: number;
  summary?: ReactNode;
  attention?: number;
  defaultOpen: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="border-t border-neutral-tint first:border-t-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-2 rounded-field py-2 text-left transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:active:scale-100"
      >
        <ChevronDown
          aria-hidden
          className={`size-4 shrink-0 text-muted-ink transition-transform duration-200 motion-reduce:transition-none ${open ? "" : "-rotate-90"}`}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="truncate text-item font-semibold text-foreground">{title}</span>
            <span className="shrink-0 text-small text-muted-ink tabular-nums">
              {t("teams.personCount", { count })}
            </span>
          </span>
          {summary && <span className="block text-small text-muted-ink">{summary}</span>}
        </span>
        {attention > 0 && (
          <span className="shrink-0 rounded-full bg-rose-chip px-2.5 py-1 text-chip font-semibold text-rose-ink">
            {t("teams.needsYouCount", { count: attention })}
          </span>
        )}
      </button>
      {open && <div className="pb-2">{children}</div>}
    </section>
  );
}
