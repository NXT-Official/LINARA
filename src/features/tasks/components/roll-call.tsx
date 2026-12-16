import { ChevronRight } from "lucide-react";
import { Fragment, useId, useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { ProgressBar } from "@/components/shared/progress-bar";
import { StatusChip } from "@/components/shared/status-chip";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import type { Helper } from "@/features/people/people.types";
import { BusyElsewhereNote } from "@/features/sharing/components/busy-elsewhere-note";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { toHouseholdClock, toISODate } from "@/lib/time";

import type { LaneSummary } from "../lane.utils";
import { taskDayIso } from "../planner.utils";
import type { Task } from "../task.types";
import { byStart, taskWhen } from "../task.utils";
import type { MemberDay } from "./helper-lane";
import { LaneTaskRow } from "./today-task-rows";

const LABEL_TONE: Record<"rose" | "apricot" | "ink", string> = {
  rose: "text-rose-ink",
  apricot: "text-apricot-deep",
  ink: "text-foreground",
};

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";

/**
 * People view (hm-10): one card, one row per member: who, what they are on
 * (or what is next, or that it is their rest day), how far through the day,
 * and a chevron. A row opens to that member's day, in the same card.
 *
 * Desktop (marketing's prototype): a card per member, three across. A card
 * opens that member's day in a full-width panel under its own row of cards.
 */
export function RollCall({
  helpers,
  summaries,
  upcomingFor,
  teamNameOf,
  nowTs,
  bare = false,
  days,
  onOpenTask,
  onOpenPlan,
}: {
  helpers: Helper[];
  summaries: Map<string, LaneSummary>;
  upcomingFor: (helperId: string) => Task[];
  /** Her team, when the list isn't already grouped by team. */
  teamNameOf: (helper: Helper) => string | null;
  nowTs: number;
  /** Draw without its own card, border or shadow, for a card that already holds it. */
  bare?: boolean;
  /** Who is off on the shown day. */
  days?: Record<string, MemberDay>;
  onOpenTask?: (task: Task) => void;
  onOpenPlan?: (dayIso: string) => void;
}) {
  const t = useT();
  const [openId, setOpenId] = useState<string | null>(null);
  const desktop = useIsDesktop();
  const panelId = useId();

  return (
    <ul
      className={
        desktop
          ? // Dense: the cards after an open one fill its row, and its panel takes the next.
            "grid grid-flow-dense grid-cols-3 gap-[18px]"
          : `divide-y divide-neutral-tint ${
              bare ? "" : "overflow-hidden rounded-card bg-card shadow-soft"
            }`
      }
    >
      {helpers.map((h) => {
        const s = summaries.get(h.id);
        if (!s) return null;
        const team = teamNameOf(h);
        const open = openId === h.id;
        const off = days?.[h.id]?.off ?? null;
        const late = s.sorted.find((x) => s.overdueIds.has(x.id));
        // One line under the name: the thing that matters most about their day.
        let status: { label: string; tone: string; text: string } | { plain: string };
        if (off && s.total === 0) {
          status = { plain: off === "leave" ? t("tasks.laneOnLeave") : t("tasks.laneRestDay") };
        } else if (late) {
          status = { label: t("tasks.rollNeedsYou"), tone: LABEL_TONE.rose, text: late.title };
        } else if (s.inProg) {
          status = {
            label: t("tasks.rollInProgress"),
            tone: LABEL_TONE.apricot,
            text: s.inProg.title,
          };
        } else if (s.nowTask) {
          status = {
            label: t("tasks.rollNext"),
            tone: LABEL_TONE.ink,
            text: t("tasks.rollNextTask", {
              title: s.nowTask.title,
              when: taskWhen(s.nowTask, nowTs),
            }),
          };
        } else {
          status = { plain: s.total === 0 ? t("tasks.nothingToday") : t("tasks.allDone") };
        }
        if (desktop) {
          const resting = off !== null && s.total === 0;
          return (
            <Fragment key={h.id}>
              <li className="min-w-0">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : h.id)}
                  aria-expanded={open}
                  aria-controls={open ? panelId : undefined}
                  className={`flex h-full w-full flex-col items-center rounded-card border bg-card px-4 py-6 text-center shadow-soft transition-transform duration-small ease-spring hover:-translate-y-0.5 active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${open ? "border-header-green" : "border-neutral-tint"}`}
                >
                  <span className="shrink-0 [&>div]:size-12 [&>div]:text-[16px]">
                    <Avatar size="lg" initials={h.initials} colorKey={h.id} />
                  </span>
                  <span className="mt-3 max-w-full truncate text-card-title font-semibold text-foreground">
                    {h.short}
                  </span>
                  <span className="mt-0.5 max-w-full truncate text-item text-muted-ink">
                    {team ? `${team} · ${h.station}` : h.station}
                  </span>
                  <span className="mt-2 line-clamp-2 max-w-full text-small text-muted-ink [overflow-wrap:anywhere]">
                    {resting ? (
                      t("tasks.laneResting")
                    ) : "plain" in status ? (
                      status.plain
                    ) : (
                      <>
                        <span className={late ? `font-semibold ${status.tone}` : undefined}>
                          {status.label}
                        </span>{" "}
                        {status.text}
                      </>
                    )}
                  </span>
                  <BusyElsewhereNote helperId={h.id} dayIso={toISODate(toHouseholdClock(nowTs))} />
                  <span className="mt-auto flex min-h-[26px] items-center gap-2 pt-3 text-body font-semibold tabular-nums text-foreground">
                    {resting ? (
                      <StatusChip status="todo" size="lg">
                        {off === "leave" ? t("tasks.laneOnLeave") : t("tasks.laneRestDay")}
                      </StatusChip>
                    ) : (
                      <>
                        {s.done}/{s.total}
                        <span className="w-[60px]">
                          <ProgressBar
                            tone="green"
                            value={s.done}
                            max={s.total}
                            label={`${s.done}/${s.total}`}
                          />
                        </span>
                      </>
                    )}
                  </span>
                </button>
              </li>
              {open && (
                <li
                  id={panelId}
                  aria-label={h.short}
                  className="col-span-full overflow-hidden rounded-card border border-neutral-tint bg-card shadow-soft"
                >
                  <p className="px-5 pb-2 pt-4 text-item font-semibold text-foreground">
                    {h.short}
                  </p>
                  <DayList
                    summary={s}
                    later={upcomingFor(h.id)}
                    nowTs={nowTs}
                    onOpenTask={onOpenTask}
                    onOpenPlan={onOpenPlan}
                  />
                </li>
              )}
            </Fragment>
          );
        }
        return (
          <li key={h.id}>
            <button
              type="button"
              onClick={() => setOpenId(open ? null : h.id)}
              aria-expanded={open}
              className={`flex min-h-11 w-full items-center gap-[11px] px-[15px] py-[14px] text-left transition-colors duration-200 hover:bg-background motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green`}
            >
              <span className="shrink-0 [&>div]:size-[37px] [&>div]:text-[12px]">
                <Avatar size="lg" initials={h.initials} colorKey={h.id} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[11.5px] leading-[13px]">
                  <span className="font-bold text-foreground">{h.short}:</span>{" "}
                  <span className="font-medium text-muted-ink">
                    {team ? `${team} · ${h.station}` : h.station}
                  </span>
                </span>
                <span className="block truncate text-[11.5px] leading-[13px] text-foreground">
                  {"plain" in status ? (
                    <span className="text-muted-ink">{status.plain}</span>
                  ) : (
                    <>
                      <span className={`font-bold ${status.tone}`}>{status.label}</span>{" "}
                      {status.text}
                    </>
                  )}
                </span>
                <BusyElsewhereNote helperId={h.id} dayIso={toISODate(toHouseholdClock(nowTs))} />
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="text-[12px] text-muted-ink tabular-nums">
                  {s.done}/{s.total}
                </span>
                <span className="w-[52px]">
                  <ProgressBar
                    tone="green"
                    value={s.done}
                    max={s.total}
                    label={`${s.done}/${s.total}`}
                  />
                </span>
                <ChevronRight
                  aria-hidden
                  className={`size-3.5 text-faint transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
                />
              </span>
            </button>
            {open && (
              <DayList
                summary={s}
                later={upcomingFor(h.id)}
                nowTs={nowTs}
                onOpenTask={onOpenTask}
                onOpenPlan={onOpenPlan}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

function DayList({
  summary,
  later,
  nowTs,
  onOpenTask,
  onOpenPlan,
}: {
  summary: LaneSummary;
  later: Task[];
  nowTs: number;
  onOpenTask?: (task: Task) => void;
  onOpenPlan?: (dayIso: string) => void;
}) {
  const t = useT();
  const next = [...later].sort(byStart)[0];
  return (
    <div className="border-t border-neutral-tint bg-background px-3 py-1 lg:bg-card lg:px-5 lg:py-3">
      {summary.sorted.length === 0 && (
        <p className="py-1.5 text-small text-muted-ink">{t("tasks.noTasksToday")}</p>
      )}
      <ul>
        {summary.sorted.map((task) => (
          <li key={task.id}>
            <LaneTaskRow
              task={task}
              when={taskWhen(task, nowTs)}
              late={summary.overdueIds.has(task.id)}
              onOpen={onOpenTask ? () => onOpenTask(task) : undefined}
            />
          </li>
        ))}
      </ul>
      {next && (
        <div className="flex items-baseline justify-between gap-2 pb-1 text-small text-muted-ink">
          <span>
            {richText(t("tasks.comingUp2"), { value: taskWhen(next, nowTs), title: next.title })}
          </span>
          {onOpenPlan && taskDayIso(next) && (
            <button
              type="button"
              onClick={() => onOpenPlan(taskDayIso(next)!)}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-field px-1 text-small font-semibold text-header-green hover:underline ${FOCUS}`}
            >
              {t("tasks.seeInThePlanner")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
