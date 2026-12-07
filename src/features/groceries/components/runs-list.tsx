import { CalendarClock, Loader2, Plus, ShoppingCart } from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { LearnMore } from "@/components/shared/help-tip";
import { StatusChip } from "@/components/shared/status-chip";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Button } from "@/components/ui/button";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { shortNameOf } from "@/features/people/people.utils";

import { useGrocery } from "../grocery-context";
import type { GroceryRun } from "../grocery.types";
import {
  WEEKDAYS,
  fmtPeso,
  isoDate,
  nextDue,
  progress,
  shortDate,
  sortOpenRuns,
  spentOn,
} from "../grocery.utils";
import { ActionsPortal } from "./actions-slot";
import { MarketRunRow, ROW_CARD } from "./market-run-row";
import { RunStatusPill } from "./run-status-pill";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * The Market runs part (hm-43): a "Learn More" bubble, then the open runs in
 * one card, in the order they need someone: waiting for approval, ready to
 * shop ("In progress"), drafts. Repeats due in the next two days sit on top
 * with a Start button. With teams, a filter narrows it to one team's runs.
 * "New run" sits under the card.
 */
export function RunsList({
  onOpen,
  onNew,
  learnSlot,
}: {
  onOpen: (runId: string) => void;
  onNew: () => void;
  /** Desktop: where "Learn more" goes (right end of the pills row); the phone keeps it on top. */
  learnSlot?: HTMLElement | null;
}) {
  const t = useT();
  const desktop = useIsDesktop();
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

  const newRun = (
    <Button type="button" variant="outline" onClick={onNew}>
      <Plus aria-hidden /> {t("groceries.newRun")}
    </Button>
  );

  const learn = (
    <LearnMore
      linkLabel={t("groceries.learnMore")}
      body={richText(t("groceries.runsHelp"), {
        a: <strong>{t("groceries.runsHelpA")}</strong>,
        b: <strong>{t("groceries.runsHelpB")}</strong>,
        c: <strong>{t("groceries.runsHelpC")}</strong>,
      })}
    />
  );
  const learnInPills = desktop && !!learnSlot;

  return (
    <div className="space-y-3">
      <ActionsPortal slot={learnSlot} fallback={null}>
        {learn}
      </ActionsPortal>
      {(!learnInPills || hasTeams) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {!learnInPills && learn}
          {hasTeams && (
            <select
              value={team}
              onChange={(e) => setTeam(e.target.value)}
              aria-label={t("groceries.showRunsFor")}
              className="flex h-11 min-w-0 rounded-button border border-neutral-tint bg-white px-3 text-item text-foreground focus-visible:border-header-green focus-visible:outline-none"
            >
              <option value="all">{t("groceries.everyTeam")}</option>
              {teams.teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
              <option value="none">{t("groceries.noTeam")}</option>
            </select>
          )}
        </div>
      )}

      {due.length > 0 && (
        <ul className={ROW_CARD}>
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
                className="min-h-11 shrink-0"
              >
                {richText(t("groceries.start"), {
                  value: starting === template.id && <Loader2 className="animate-spin" />,
                })}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {runs.length === 0 && ctx.runs.length === 0 && desktop ? (
        <EmptyState
          icon={<ShoppingCart />}
          heading={t("groceries.runsEmptyHeading")}
          body={<span className="block text-balance">{t("groceries.noRunsOpenMakeOne")}</span>}
        />
      ) : runs.length === 0 ? (
        <p className="py-4 text-center text-body text-muted-ink">
          {ctx.runs.length === 0
            ? t("groceries.noRunsOpenMakeOne")
            : t("groceries.noOpenRunsForThat")}
        </p>
      ) : (
        <div className={ROW_CARD}>
          {runs.map((r) => (
            <RunRow key={r.id} run={r} onOpen={() => onOpen(r.id)} />
          ))}
        </div>
      )}

      <div className="flex justify-center lg:justify-start">{newRun}</div>
    </div>
  );
}

/**
 * One open run: the day (or its name when it has no day) in Bold, an "In
 * progress" pill while it is being shopped (or the usual status chip for a
 * draft and one waiting for approval), who went and how far along, and the
 * spend so far against the cash handed over.
 */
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
  const dated = !!run.shopOn;
  const day = run.shopOn
    ? run.shopOn === isoDate(new Date())
      ? t("groceries.todayCap")
      : shortDate(run.shopOn)
    : run.title;
  const sub = [
    dated && run.title,
    run.teamId && teams.teamById.get(run.teamId)?.name,
    who.length > 0 && who.join(", "),
    task && `on “${task.title}”`,
  ]
    .filter(Boolean)
    .join(" · ");
  const ready = run.status === "ready";
  return (
    <MarketRunRow
      tone={ready ? "apricot" : "neutral"}
      title={day}
      pill={
        ready ? (
          <StatusChip status="onit">{t("groceries.inProgress")}</StatusChip>
        ) : (
          <RunStatusPill status={run.status} />
        )
      }
      sub={sub}
      count={
        ready
          ? t("groceries.ofItems", { bought: p.bought, total: p.total })
          : t("groceries.itemCount", { count: p.total })
      }
      amount={ready ? fmtPeso(spent) : undefined}
      notes={[
        ready ? t("groceries.runSoFar") : null,
        run.cashGiven !== null ? t("groceries.cash", { value: fmtPeso(run.cashGiven) }) : null,
      ].filter((n): n is string => n !== null)}
      onOpen={onOpen}
    />
  );
}
