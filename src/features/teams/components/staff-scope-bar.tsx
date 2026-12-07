import { currentT } from "@/lib/i18n/current-t";
import { Layers, Search, X } from "lucide-react";
import { useState } from "react";

import type { StaffScopeApi } from "../hooks/use-staff-scope";
import { Card } from "@/components/ui/card";
import { NO_TEAM, SELECT_CLASS } from "../teams.constants";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const LABELS_SHOWN = 8;

/**
 * Search, team, labels and grouping over a list of staff. The team, labels
 * and grouping follow the manager from tab to tab (useStaffScope); the
 * search is this view's own. Renders nothing for a small household where
 * nobody is in a team or label.
 */
export function StaffScopeBar({
  api,
  shown,
  total,
  noun = ["helper", "helpers"],
  searchLabel = currentT()("teams.searchStaff"),
  grouping = true,
}: {
  api: StaffScopeApi;
  /** How many the filters let through, and how many there are. */
  shown: number;
  total: number;
  noun?: [string, string];
  searchLabel?: string;
  /** Offer the "By team" switch. Off where the list is grouped some other way (People groups by station). */
  grouping?: boolean;
}) {
  const t = useT();
  const [allLabels, setAllLabels] = useState(false);
  if (!api.show) return null;
  const { scope, update, teamsInUse, labelsInUse } = api;
  const labels = allLabels ? labelsInUse : labelsInUse.slice(0, LABELS_SHOWN);
  const hidden = labelsInUse.length - labels.length;
  const filtered = api.scoped || scope.query.trim() !== "";

  const toggleLabel = (id: string) =>
    update({
      labelIds: scope.labelIds.includes(id)
        ? scope.labelIds.filter((x) => x !== id)
        : [...scope.labelIds, id],
    });

  return (
    <Card className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-h-11 min-w-[10rem] flex-1 items-center gap-2 rounded-field border-[1.5px] border-neutral-tint bg-white px-3 focus-within:border-header-green">
          <Search className="h-4 w-4 shrink-0 text-muted-ink" aria-hidden />
          <input
            type="search"
            value={scope.query}
            onChange={(e) => update({ query: e.target.value })}
            placeholder={t("teams.searchByName")}
            aria-label={searchLabel}
            className="min-w-0 flex-1 bg-transparent py-2 text-item outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
          />
          {scope.query && (
            <button
              type="button"
              onClick={() => update({ query: "" })}
              aria-label={t("teams.clearSearch")}
              className="-mr-3 grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-ink hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {api.hasTeams && (
          <select
            value={scope.teamId ?? ""}
            onChange={(e) => update({ teamId: e.target.value || null })}
            aria-label={t("teams.showOneTeam")}
            className={`${SELECT_CLASS} w-auto font-semibold`}
          >
            <option value="">{t("teams.everyTeam")}</option>
            {teamsInUse.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value={NO_TEAM}>{t("teams.noTeam")}</option>
          </select>
        )}
        {api.hasTeams && grouping && (
          <button
            type="button"
            onClick={() => update({ groupBy: scope.groupBy === "team" ? "none" : "team" })}
            aria-pressed={scope.groupBy === "team"}
            className="group inline-flex min-h-11 items-center rounded-full py-[7px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          >
            <span
              className={`inline-flex min-h-[30px] items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-body font-medium transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
                scope.groupBy === "team"
                  ? "bg-header-green text-white"
                  : "border border-neutral-tint bg-background text-foreground group-hover:border-header-green"
              }`}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden /> {t("teams.byTeam")}
            </span>
          </button>
        )}
      </div>

      {labelsInUse.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-x-1.5"
          role="group"
          aria-label={t("teams.labels")}
        >
          {labels.map((l) => {
            const on = scope.labelIds.includes(l.id);
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => toggleLabel(l.id)}
                aria-pressed={on}
                className="group inline-flex min-h-11 items-center rounded-full py-[7px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
              >
                <span
                  className={`inline-flex min-h-[30px] items-center whitespace-nowrap rounded-full px-3.5 text-body font-medium transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
                    on
                      ? "bg-header-green text-white"
                      : "border border-neutral-tint bg-background text-foreground group-hover:border-header-green"
                  }`}
                >
                  {l.name}
                </span>
              </button>
            );
          })}
          {(hidden > 0 || allLabels) && labelsInUse.length > LABELS_SHOWN && (
            <button
              type="button"
              onClick={() => setAllLabels((v) => !v)}
              className="inline-flex min-h-11 items-center rounded-button px-2 text-body font-medium text-header-green hover:bg-grey-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              {allLabels ? t("teams.fewerLabels") : t("teams.moreCount", { count: hidden })}
            </button>
          )}
        </div>
      )}

      {filtered && (
        <div className="flex items-center justify-between gap-2 px-1 text-small text-muted-ink">
          <span>
            {richText(t("teams.showingOf"), {
              span: <span className="font-semibold text-foreground tabular-nums">{shown}</span>,
              span2: <span className="tabular-nums">{total}</span>,
              value: total === 1 ? noun[0] : noun[1],
            })}
          </span>
          <button
            type="button"
            onClick={api.clear}
            className="inline-flex min-h-11 items-center font-semibold text-header-green hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          >
            {t("teams.showEveryone")}
          </button>
        </div>
      )}
    </Card>
  );
}
