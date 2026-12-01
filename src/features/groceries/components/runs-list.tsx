import { currentT } from "@/lib/i18n/current-t";
import { CalendarClock, Loader2, Plus } from "lucide-react";
import { useState } from "react";

import { ListRow, ListRows } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { shortNameOf } from "@/features/people/people.utils";

import { useGrocery } from "../grocery-context";
import type { GroceryRun, RunStatus } from "../grocery.types";
import {
  WEEKDAYS,
  fmtPeso,
  nextDue,
  progress,
  shortDate,
  sortOpenRuns,
  spentOn,
} from "../grocery.utils";
import { RunStatusPill } from "./run-status-pill";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const GROUPS: { status: RunStatus; label: string }[] = [
  { status: "pending", label: currentT()("groceries.groupWaitingYou") },
  { status: "ready", label: currentT()("groceries.statusReady") },
  { status: "draft", label: currentT()("groceries.groupDrafts") },
];

/**
 * The open runs, in the order they need someone: waiting for approval, ready
 * to shop, drafts. Repeats due in the next two days sit on top with a Start
 * button. With teams, a filter narrows it to one team's runs.
 */
export function RunsList({
  onOpen,
  onNew,
}: {
  onOpen: (runId: string) => void;
  onNew: () => void;
}) {
  const t = useT();
  const ctx = useGrocery();
  const { teams } = useAppStores();
  const [team, setTeam] = useState("all");
  const [starting, setStarting] = useState<string | null>(null);
  const hasTeams = teams.available && teams.teams.length > 0;

  const due = ctx.templates.flatMap((t) => {
    const d = nextDue(t, new Date());
    return d && d.daysAway <= 2 ? [{ template: t, d }] : [];
  });
  const runs = sortOpenRuns(ctx.runs).filter(
    (r) => team === "all" || (team === "none" ? r.teamId === null : r.teamId === team),
  );

  const start = async (id: string, date: string) => {
    setStarting(id);
    try {
      onOpen(await ctx.startTemplate(id, date));
    } catch {
      // useGroceryList already said what went wrong.
    } finally {
      setStarting(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {hasTeams ? (
          <select
            value={team}
            onChange={(e) => setTeam(e.target.value)}
            aria-label={t("groceries.showRunsFor")}
            className="flex h-11 min-w-0 rounded-field border-[1.5px] border-neutral-tint bg-white px-3 text-item text-foreground focus-visible:border-header-green focus-visible:outline-none"
          >
            <option value="all">{t("groceries.everyTeam")}</option>
            {teams.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value="none">{t("groceries.noTeam")}</option>
          </select>
        ) : (
          <span />
        )}
        <Button type="button" onClick={onNew} className="ml-auto">
          <Plus /> {t("groceries.newRun")}
        </Button>
      </div>

      {due.length > 0 && (
        <ul className="divide-y divide-neutral-tint border-y border-neutral-tint">
          {due.map(({ template, d }) => (
            <li key={template.id} className="flex items-center gap-3 py-2.5">
              <CalendarClock aria-hidden className="size-4 shrink-0 text-apricot-deep" />
              <span className="min-w-0 flex-1 break-words text-body text-foreground">
                {richText(t("groceries.isDueWhen"), {
                  title: <span className="font-semibold">{template.title}</span>,
                  when:
                    d.daysAway === 0
                      ? t("groceries.today")
                      : d.daysAway === 1
                        ? t("groceries.tomorrow")
                        : WEEKDAYS[template.weekday ?? 0],
                })}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={starting !== null}
                onClick={() => void start(template.id, d.date)}
                className="shrink-0"
              >
                {richText(t("groceries.start"), {
                  value: starting === template.id && <Loader2 className="animate-spin" />,
                })}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {runs.length === 0 ? (
        <p className="py-4 text-center text-body text-muted-ink">
          {ctx.runs.length === 0
            ? t("groceries.noRunsOpenMakeOne")
            : t("groceries.noOpenRunsForThat")}
        </p>
      ) : (
        GROUPS.map(({ status, label }) => {
          const list = runs.filter((r) => r.status === status);
          if (list.length === 0) return null;
          return (
            <div key={status}>
              <div className="text-small font-semibold text-muted-ink">
                {label} · {list.length}
              </div>
              <ListRows>
                {list.map((r) => (
                  <RunRow key={r.id} run={r} onOpen={() => onOpen(r.id)} />
                ))}
              </ListRows>
            </div>
          );
        })
      )}
    </div>
  );
}

/** One run: what, when, who, how far along and what it cost against the cash. */
export function RunRow({ run, onOpen }: { run: GroceryRun; onOpen: () => void }) {
  const t = useT();
  const ctx = useGrocery();
  const { teams, activeHelpers, board } = useAppStores();
  const items = ctx.itemsByRun.get(run.id) ?? [];
  const p = progress(items);
  const spent = spentOn(items);
  const who = run.shopperIds
    .map((id) => activeHelpers.find((h) => h.id === id))
    .map((h) => h && shortNameOf(h.name))
    .filter(Boolean);
  const task = run.ticketId ? board.tasks.find((t) => t.id === run.ticketId) : undefined;
  const meta = [
    run.shopOn && shortDate(run.shopOn),
    run.teamId && teams.teamById.get(run.teamId)?.name,
    who.length > 0 && who.join(", "),
    task && `on “${task.title}”`,
  ].filter(Boolean);

  const amounts =
    run.status === "ready" ? (
      <>
        {richText(t("groceries.ofBought"), { bought: p.bought, total: p.total })} · {fmtPeso(spent)}
        {run.cashGiven !== null && ` / ${fmtPeso(run.cashGiven)}`}
      </>
    ) : (
      <>
        {t("groceries.itemCount", { count: p.total })}
        {run.cashGiven !== null && (
          <> · {richText(t("groceries.cash"), { value: fmtPeso(run.cashGiven) })}</>
        )}
      </>
    );
  return (
    <ListRow
      onClick={onOpen}
      title={run.title}
      meta={
        <>
          {meta.length > 0 && <span className="block truncate">{meta.join(" · ")}</span>}
          <span className="block tabular-nums">{amounts}</span>
        </>
      }
      trailing={<RunStatusPill status={run.status} />}
    />
  );
}
