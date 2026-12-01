import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { useT } from "@/lib/i18n/locale-context";

/**
 * One team's block in a staff view: a header that says how the team is doing
 * at a glance, and opens to the people in it. In a large household teams
 * start closed, so the page is a list of departments rather than a hundred
 * lanes.
 */
export function TeamGroup({
  title,
  count,
  summary,
  attention = 0,
  defaultOpen,
  children,
}: {
  title: string;
  /** How many people are in it. */
  count: number;
  /** One line of the team's day: "12 of 30 done". */
  summary?: ReactNode;
  /** How many things in it need the manager; shown even while closed. */
  attention?: number;
  defaultOpen: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="space-y-2">
      <Card className="p-0">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-h-11 w-full items-center gap-3 rounded-card px-3 py-2.5 text-left transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-background active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-muted-ink transition-transform duration-200 motion-reduce:transition-none ${open ? "" : "-rotate-90"}`}
            aria-hidden
          />
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="truncate text-card-title font-semibold text-foreground">
                {title}
              </span>
              <span className="shrink-0 text-small text-muted-ink tabular-nums">
                {t("teams.personCount", { count })}
              </span>
            </span>
            {summary && <span className="mt-0.5 block text-small text-muted-ink">{summary}</span>}
          </span>
          {attention > 0 && (
            <span className="shrink-0 rounded-full bg-rose-chip px-2.5 py-1 text-chip font-semibold text-rose-ink">
              {t("teams.needsYouCount", { count: attention })}
            </span>
          )}
        </button>
      </Card>
      {open && children}
    </section>
  );
}
