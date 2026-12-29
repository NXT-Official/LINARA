import { currentT } from "@/lib/i18n/current-t";
import { Link, useNavigate } from "@tanstack/react-router";
import { CalendarDays, ChevronRight, Moon, Plus, Sun, UserPlus } from "lucide-react";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { Col, PageColumns } from "@/components/shared/desktop-layout";
import { useEntrance } from "@/lib/motion/use-entrance";
import { EmptyState } from "@/components/shared/empty-state";
import { HelpTip } from "@/components/shared/help-tip";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { DayListSkeleton, SummaryLineBar, TodaySkeleton } from "./today-skeleton";
import { ProgressRing } from "@/components/shared/progress-ring";
import { ScreenHeaderAction, ScreenHeaderDay } from "@/components/shared/screen-header";
import { Segmented } from "@/components/shared/segmented";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { RosaStatus } from "@/features/availability/availability.types";
import { RosaStatusChip } from "@/features/availability/components/rosa-status-chip";
import type { LeaveRequest } from "@/features/leave/leave.types";
import type { ValeRequest } from "@/features/ledger/ledger.types";
import type { Payslip } from "@/features/pay/pay.types";
import type { Helper, Invite } from "@/features/people/people.types";
import { UNASSIGNED_HELPER } from "@/features/people/people.utils";
import { BareTeamGroup } from "@/features/tasks/components/bare-team-group";
import { HelperLane, type MemberDay } from "@/features/tasks/components/helper-lane";
import { RollCall } from "@/features/tasks/components/roll-call";
import { attentionRank, laneSummary, type LaneSummary } from "@/features/tasks/lane.utils";
import { StaffScopeBar } from "@/features/teams/components/staff-scope-bar";
import { useStaffScope } from "@/features/teams/hooks/use-staff-scope";
import { useTeamView } from "@/features/teams/hooks/use-team-view";
import { LARGE_STAFF } from "@/features/teams/teams.constants";
import { MySuggestions } from "@/features/tasks/components/my-suggestions";
import { SuggestionsInbox } from "@/features/tasks/components/suggestions-inbox";
import { TheBoardStatusLists } from "@/features/tasks/components/the-board-status-lists";
import type { Task } from "@/features/tasks/task.types";
import { taskWhen } from "@/features/tasks/task.utils";
import { dateLocale } from "@/lib/i18n/date-locale";
import { formatSimDate } from "@/lib/time";

import { NeedsYou } from "./needs-you";
import { firstNeed, needsYouTotal, type NeedText } from "./needs-you.logic";
import { RemoteGlance } from "./remote-glance";
import { SpendAndPayday } from "./spend-and-payday";
import { richText } from "@/lib/i18n/rich-text";
import { useT } from "@/lib/i18n/locale-context";
import { SHIFT_SECTION_ENABLED } from "@/lib/shift-section";

/** The three drawn views keep the URL values of the layouts they came from: Overview, People, Tasks. */
export type PassMode = "line" | "board" | "roll";
// The device's last choice. Earlier builds also stored "flat" here: that choice is ignored now.
const PASS_MODE_KEY = "linara.passLayout";

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";

export type ManagerPassTabProps = {
  /** Today's tasks, including ones carried over from earlier days. */
  active: Task[];
  /** Scheduled for a later day: shown as "Coming up", never counted today. */
  upcoming: Task[];
  suggestions: Task[];
  blocked: Task[];
  pastDue: Task[];
  nowTs: number;
  pendingVales: ValeRequest[];
  flaggedInvites: Invite[];
  owedPay: { invite: Invite; count: number }[];
  disputedPayments: { payslip: Payslip; name: string; left: boolean }[];
  notices: Invite[];
  pendingLeave: LeaveRequest[];
  /** Absent for remote admins. */
  leaveTaskCounts?: Record<string, number>;
  onDecideLeave?: (
    id: string,
    decision: "approved" | "declined",
    opts: { unassignTasks: boolean },
  ) => void;
  helpers: Helper[];
  activeHelpers: Helper[];
  /** Members invited who can still accept, and invites that ran out unused. */
  openInvites?: number;
  expiredInvites?: number;
  /** Each member's shift hours and whether they are off on the shown day. */
  memberDays?: Record<string, MemberDay>;
  /** The day shown: today, or one picked with the arrows. */
  shownDate: Date;
  isToday: boolean;
  /** Another day's tasks are still loading. */
  dayLoading: boolean;
  onShiftDay: (days: number) => void;
  onToday: () => void;
  boardClosed: boolean;
  rosaStatus: RosaStatus;
  helperName: string;
  /** With more than one helper: how many are on shift now, in place of one helper's chip. */
  onShift?: { on: number; total: number };
  authorName: string;
  isRemote: boolean;
  /** Primary and co-managers. */
  canEndDay: boolean;
  /** Ask to end the day (confirmed in a modal). */
  onEndDay: () => void;
  onReopenDay: () => void;
  onReschedule: (id: string) => void;
  onEditTask: (task: Task) => void;
  onCancelTask: (id: string) => void;
  onDecideVale: (id: string, decision: "approved" | "declined") => void;
  onResolveFlag: (inviteId: string, flagId: string) => void;
  onApproveSuggestion: (id: string) => void;
  onDismissSuggestion: (id: string) => void;
  onNewTask: () => void;
  /**
   * Quick request card, with the New task button already inside it. Absent when
   * there is nobody to send to: the New task button then stands alone.
   */
  quickUtos?: ReactNode;
  /** Notices that sit below the main content (over-limit banner, stale-day notice). */
  belowMain?: ReactNode;
  /** Layout from the URL (`?view=`), or undefined to use this device's last choice. */
  view: PassMode | undefined;
  onViewChange: (mode: PassMode) => void;
};

/** The full-width outlined "+ New task" button (hm-09). */
export function NewTaskButton({ onClick }: { onClick: () => void }) {
  const t = useT();
  return (
    <Button
      type="button"
      variant="outline"
      className="min-h-11 w-full text-[13.5px] font-bold lg:text-item lg:font-semibold [&_svg]:size-[18px]"
      onClick={onClick}
    >
      <Plus aria-hidden strokeWidth={1.5} /> {t("dashboard.newTask")}
    </Button>
  );
}

/** "Mon, Oct 26": the drawn date line. English is drawn month first, so it gets en-US order. */
function shortDate(d: Date): string {
  const tag = dateLocale();
  return d.toLocaleDateString(tag === "en-PH" ? "en-US" : tag, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/**
 * Today: the summary (progress, what needs you), quick requests, then the day
 * itself as Overview (a card per member), People (one compact list) or Tasks
 * (by status). The chosen view sticks per device.
 */
export function ManagerPassTab({
  active,
  upcoming,
  suggestions,
  blocked,
  pastDue,
  nowTs,
  pendingVales,
  flaggedInvites,
  owedPay,
  disputedPayments,
  notices,
  pendingLeave,
  leaveTaskCounts,
  onDecideLeave,
  helpers,
  activeHelpers,
  openInvites = 0,
  expiredInvites = 0,
  memberDays,
  shownDate,
  isToday,
  dayLoading,
  onShiftDay,
  onToday,
  boardClosed,
  rosaStatus,
  helperName,
  onShift,
  authorName,
  isRemote,
  canEndDay,
  onEndDay,
  onReopenDay,
  onReschedule,
  onEditTask,
  onCancelTask,
  onDecideVale,
  onResolveFlag,
  onApproveSuggestion,
  onDismissSuggestion,
  onNewTask,
  quickUtos,
  belowMain,
  view,
  onViewChange,
}: ManagerPassTabProps) {
  const t = useT();
  const desktop = useIsDesktop();
  // The URL wins when it says which view to show; otherwise fall back to what
  // this device chose last time; otherwise Overview.
  const [stored, setStored] = useState<PassMode | null>(null);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PASS_MODE_KEY);
      if (saved === "board" || saved === "line" || saved === "roll") setStored(saved);
    } catch {
      // ignore
    }
  }, []);
  const passMode: PassMode = view ?? stored ?? "line";
  const navigate = useNavigate();
  const openPlan = (day: string) => void navigate({ to: "/manager/schedule", search: { day } });
  const updatePassMode = (m: PassMode) => {
    setStored(m);
    try {
      window.localStorage.setItem(PASS_MODE_KEY, m);
    } catch {
      // ignore
    }
    onViewChange(m);
  };

  const counts = useMemo(
    () => ({
      done: active.filter((x) => x.status === "done").length,
      inProg: active.filter((x) => x.status === "in_progress").length,
      todo: active.filter((x) => x.status === "todo").length,
      hold: active.filter((x) => x.status === "blocked").length,
    }),
    [active],
  );
  // Who Overview, People and Tasks show: everyone, or the team, labels or
  // name the manager narrowed to (useStaffScope). Tasks nobody has yet show
  // only while nothing is narrowed: they belong to no team.
  const staff = useStaffScope();
  const { teams } = useTeamView();
  const filtering = staff.scoped || staff.scope.query.trim() !== "";
  const shownHelpers = staff.apply(activeHelpers);
  const shownIds = new Set(shownHelpers.map((h) => h.id));
  const inScope = (x: Task) => !filtering || (x.helperId !== null && shownIds.has(x.helperId));
  const scopedActive = active.filter(inScope);
  const scopedUpcoming = upcoming.filter(inScope);
  const todayOf = (id: string) => scopedActive.filter((x) => x.helperId === id);
  const laterOf = (id: string) => scopedUpcoming.filter((x) => x.helperId === id);
  const summaries = new Map<string, LaneSummary>(
    shownHelpers.map((h) => [h.id, laneSummary(todayOf(h.id), nowTs)]),
  );
  const large = shownHelpers.length > LARGE_STAFF;
  // A large staff reads top-down by what needs you (a stable sort: same order otherwise).
  const ordered = large
    ? [...shownHelpers].sort(
        (a, b) => attentionRank(summaries.get(a.id)!) - attentionRank(summaries.get(b.id)!),
      )
    : shownHelpers;
  const groups = staff.group(ordered);
  const teamNameOf = (h: Helper) =>
    groups || !h.teamId ? null : (teams.teamById.get(h.teamId)?.name ?? null);

  const noMembers = activeHelpers.length === 0;
  const unassignedTasks = active.filter((x) => x.helperId === null);
  const unassignedLater = upcoming.filter((x) => x.helperId === null);
  // Nobody is in yet, but someone may be invited: say that instead of asking again.
  const invited = openInvites + expiredInvites > 0;
  const noMembersHeading = invited
    ? t("dashboard.todayNoneJoined")
    : richText(t("dashboard.todayNoMembers"), {
        word: <span className="text-accent-word">{t("dashboard.todayMembersWord")}</span>,
      });
  const noMembersBody =
    openInvites > 0
      ? t("dashboard.todayInvitesOpen", { count: openInvites })
      : invited
        ? t("dashboard.todayInvitesExpired", { count: expiredInvites })
        : t("dashboard.todayInviteFirst");
  const inviteLink = (
    <Link to="/manager/people">
      {invited ? (
        t("dashboard.todaySeeInvites")
      ) : (
        <>
          <Plus aria-hidden /> {t("dashboard.inviteAHelper")}
        </>
      )}
    </Link>
  );
  const emptyMembers = (
    // A new household's one next step, not an empty list.
    <EmptyState
      icon={<UserPlus />}
      heading={noMembersHeading}
      body={noMembersBody}
      action={isRemote ? undefined : <Button asChild>{inviteLink}</Button>}
    />
  );
  // Tasks exist but nobody has accepted yet: the tasks lead (as drawn) and the
  // invite prompt follows them, smaller. The full empty state is for no tasks at all.
  const hasTasks = active.length > 0 || upcoming.length > 0;
  // Desktop, nothing to show for the day: one full-width column (summary, the empty
  // card, the month's spend), with no view switch, as there is nothing to switch.
  const emptyOnDesktop = desktop && !dayLoading && noMembers && !hasTasks;
  const inviteNudge = (
    <Card className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-item font-semibold text-foreground">{noMembersHeading}</p>
        <p className="text-small text-muted-ink">{noMembersBody}</p>
      </div>
      {!isRemote && (
        <Button asChild variant="outline" size="sm" className="shrink-0">
          {inviteLink}
        </Button>
      )}
    </Card>
  );
  const noMatch = (
    <p className="py-3 text-center text-body text-muted-ink">
      {t("dashboard.nobodyMatchesTryAnotherName")}
    </p>
  );

  const people = (list: Helper[]) =>
    passMode === "roll" ? (
      <RollCall
        helpers={list}
        summaries={summaries}
        upcomingFor={laterOf}
        teamNameOf={teamNameOf}
        nowTs={nowTs}
        days={memberDays}
        onOpenTask={isRemote ? undefined : onEditTask}
        onOpenPlan={openPlan}
      />
    ) : (
      <div className="space-y-2 lg:space-y-3.5">
        {list.map((h) => (
          <HelperLane
            key={h.id}
            helper={h}
            tasks={todayOf(h.id)}
            upcoming={laterOf(h.id)}
            nowTs={nowTs}
            day={memberDays?.[h.id]}
            onOpenTask={isRemote ? undefined : onEditTask}
            onOpenPlan={openPlan}
          />
        ))}
      </div>
    );

  // Only say something the counts above don't already say. Anything waiting
  // on a decision is Needs You's job, directly below.
  const dayNote = dayLoading
    ? null
    : !isToday
      ? active.length === 0
        ? currentT()("dashboard.dayNothingPlanned")
        : null
      : boardClosed
        ? currentT()("dashboard.dayDone")
        : active.length === 0
          ? currentT()("dashboard.dayBoardEmpty")
          : counts.done === active.length
            ? currentT()("dashboard.dayBoardAllDone")
            : null;
  // The alert row says the first thing that needs the manager (same order as
  // the Needs you list); tapping it opens the whole list.
  const needsData = {
    blocked,
    pastDue,
    pendingVales,
    helpers,
    flaggedInvites,
    owedPay,
    disputedPayments,
    notices,
    pendingLeave,
  };
  const waiting = needsYouTotal(needsData);
  const need = firstNeed(
    needsData,
    (task) => taskWhen(task, nowTs),
    (n) => `₱${n.toLocaleString()}`,
  );
  const needText = (x: NeedText | undefined) =>
    !x ? null : "text" in x ? x.text : t(x.key, x.values);
  const [showNeeds, setShowNeeds] = useState(false);
  const needsId = useId();
  const viewPanelId = useId();
  const total = active.length;
  // On load and on each day change the summary card rises into the band and
  // the day under it fades in (phone: a small slide the way the arrow points).
  const dayKey = shownDate.toDateString();
  // Once per visit and per day, when the day's content is on screen (never on
  // a skeleton, never again when a re-read lands): rises when it was ready on
  // its first frame; fades in place when a skeleton stood there first.
  const entrance = useEntrance(dayLoading ? null : dayKey);
  const riseAttr = entrance.mode === "rise" ? entrance.play : undefined;
  const fadeAttr = entrance.mode === "fade" ? entrance.play : undefined;
  const dayDir = useRef(0);
  const shiftDay = (days: -1 | 1) => {
    dayDir.current = days;
    onShiftDay(days);
  };

  // Who is on now. Desktop says the count beside "Who's working", so the summary
  // keeps only one member's own status (and that the day has ended).
  const shiftChips = ((isToday && boardClosed) ||
    (onShift && !desktop) ||
    (SHIFT_SECTION_ENABLED && !onShift && activeHelpers.length > 0)) && (
    <div className="mt-3 flex flex-wrap items-center gap-2 lg:mt-0 lg:justify-end">
      {isToday && boardClosed && (
        <StatusChip status="done" size="lg">
          {t("dashboard.dayEnded")}
        </StatusChip>
      )}
      {onShift ? (
        desktop ? null : (
          // The count depends on the clock. The page is never drawn on the server
          // (the session gate renders it client-only), so it shows at once: a
          // "…" first would change the chip's width a frame later.
          <span suppressHydrationWarning>
            <StatusChip status="done" size="lg">
              <span className="tabular-nums">{`${onShift.on} of ${onShift.total}`}</span>
              &nbsp;{t("dashboard.onShift")}
            </StatusChip>
          </span>
        )
      ) : SHIFT_SECTION_ENABLED && activeHelpers.length > 0 ? (
        <RosaStatusChip status={rosaStatus} helperName={helperName} />
      ) : null}
    </div>
  );

  const summaryCard = (
    <Card
      className="px-[18px] py-[18px] shadow-raised lg:px-5 lg:shadow-soft"
      data-rise={riseAttr}
      data-fade={fadeAttr}
      style={{ "--motion-shift": "0px" } as CSSProperties}
    >
      {!isToday && (
        <div className="mb-2 flex justify-end">
          <Button variant="outline" size="sm" onClick={onToday}>
            {t("dashboard.backToToday")}
          </Button>
        </div>
      )}
      <div className="flex items-center gap-2.5 min-[360px]:gap-[17px] lg:gap-5">
        <ProgressRing
          value={counts.done}
          max={total}
          label={t("dashboard.todayTasksProgress")}
          size={desktop ? 74 : 58}
          labelClassName={desktop ? "text-[16px]" : "text-[13.5px]"}
        >
          {dayLoading ? <SummaryLineBar className="w-7" /> : `${counts.done}/${total}`}
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <p className="break-words text-[14.5px] font-bold leading-[1.25] text-foreground lg:text-[1.0625rem] lg:font-semibold">
            {dayLoading ? (
              <SummaryLineBar className="w-40" label={t("common.loadingScreen")} />
            ) : total === 0 ? (
              t("dashboard.todayNoTasks")
            ) : (
              t("dashboard.todayTasksDone", { done: counts.done, total, count: total })
            )}
          </p>
          <ul className="mt-1 text-[11.5px] leading-[19px] text-muted-ink lg:flex lg:flex-wrap lg:gap-x-4 lg:text-body lg:leading-[22px]">
            <li className="flex items-center gap-2">
              <span aria-hidden className="size-[7px] shrink-0 rounded-full bg-apricot" />
              {dayLoading ? (
                <SummaryLineBar className="w-20" />
              ) : (
                t("dashboard.todayInProgress", { count: counts.inProg })
              )}
            </li>
            <li className="flex items-center gap-2">
              <span aria-hidden className="size-[7px] shrink-0 rounded-full bg-ring-track" />
              {dayLoading ? (
                <SummaryLineBar className="w-16" />
              ) : (
                t("dashboard.todayToDo", { count: counts.todo })
              )}
            </li>
            {counts.hold > 0 && (
              <li className="flex items-center gap-2">
                <span aria-hidden className="size-[7px] shrink-0 rounded-full bg-rose-ink" />
                {t("dashboard.todayOnHoldCount", { count: counts.hold })}
              </li>
            )}
          </ul>
        </div>
        {desktop && shiftChips}
        {/* The empty day has no quick request card to hold it. */}
        {emptyOnDesktop && (
          <Button variant="outline" className="h-11 shrink-0 px-5" onClick={onNewTask}>
            <Plus aria-hidden /> {t("dashboard.newTask")}
          </Button>
        )}
        {isToday && canEndDay && (
          <Button
            variant="outline"
            // Drawn 35px tall; the pseudo-element grows the hit area to 44px.
            className="relative h-[35px] min-h-0 shrink-0 gap-1.5 px-3 text-[11.75px] font-bold lg:h-11 lg:gap-2 lg:px-5 lg:text-item lg:font-semibold lg:[&_svg]:size-4 before:absolute before:inset-x-0 before:-inset-y-[5px] before:content-[''] [&_svg]:size-3.5"
            onClick={boardClosed ? onReopenDay : onEndDay}
          >
            {boardClosed ? <Sun aria-hidden /> : <Moon aria-hidden />}
            {boardClosed ? t("dashboard.reopenToday") : t("dashboard.todayEndDay")}
          </Button>
        )}
      </div>
      {!desktop && shiftChips}
      {dayNote && !emptyOnDesktop && (
        <p className="mt-2 text-[11px] text-muted-ink lg:mt-3 lg:text-body">{dayNote}</p>
      )}
      {need && (
        <div role="status" className="mt-[15px]">
          <button
            type="button"
            aria-expanded={showNeeds}
            aria-controls={needsId}
            onClick={() => setShowNeeds((v) => !v)}
            className={`flex min-h-11 w-full items-center gap-3.5 rounded-[13px] bg-apricot-tint py-[13px] pl-3.5 pr-3 text-left lg:rounded-[14px] lg:px-4 lg:py-3 transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] press-row motion-reduce:transition-none ${FOCUS}`}
          >
            <span
              aria-hidden="true"
              className="flex size-5 shrink-0 items-center justify-center rounded-full bg-apricot text-chip font-bold text-white lg:size-[26px] lg:text-item"
            >
              {"!"}
            </span>
            <span className="min-w-0 flex-1 break-words text-[12.5px] leading-[17.5px] text-foreground lg:text-item lg:leading-5">
              {need.lead ? (
                <span className="block">
                  <span className="font-bold text-apricot-deep">
                    {t("dashboard.todayNeedsYou", { name: need.lead })}
                  </span>{" "}
                  {needText(need.reason)}
                </span>
              ) : (
                <span className="block">{t(need.key, need.values)}</span>
              )}
              {/* The second, muted line: the detail, and how many more wait. */}
              {(need.lead || waiting > 1) && (
                <span className="block text-[11.5px] text-muted-ink lg:text-small">
                  {need.lead ? needText(need.detail) : null}
                  {need.lead && needText(need.detail) && waiting > 1 ? " · " : null}
                  {waiting > 1 && (
                    <span className="font-semibold tabular-nums text-apricot-deep">
                      {t("dashboard.todayMoreWaiting", { count: waiting - 1 })}
                    </span>
                  )}
                </span>
              )}
            </span>
            <ChevronRight
              aria-hidden
              className={`size-4 shrink-0 text-muted-ink transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${showNeeds ? "rotate-90" : ""}`}
            />
            <span className="sr-only">
              {showNeeds ? t("dashboard.todayHideDetails") : t("dashboard.todaySeeDetails")}
            </span>
          </button>
        </div>
      )}
    </Card>
  );

  const needsList = showNeeds && (
    <NeedsYou
      id={needsId}
      blocked={blocked}
      pastDue={pastDue}
      nowTs={nowTs}
      onEditTask={isRemote ? undefined : onEditTask}
      onCancelTask={isRemote ? undefined : onCancelTask}
      pendingVales={pendingVales}
      helpers={helpers}
      onReschedule={onReschedule}
      onDecideVale={onDecideVale}
      flaggedInvites={flaggedInvites}
      onResolveFlag={onResolveFlag}
      owedPay={owedPay}
      disputedPayments={disputedPayments}
      notices={notices}
      pendingLeave={pendingLeave}
      leaveTaskCounts={leaveTaskCounts}
      onDecideLeave={onDecideLeave}
    />
  );

  const quickBlock = quickUtos ?? (
    <Card className="px-[18px] py-[18px]">
      <NewTaskButton onClick={onNewTask} />
    </Card>
  );

  const viewSwitch = !emptyOnDesktop && (
    <Segmented
      label={t("dashboard.passLayout")}
      options={[
        { key: "line", label: t("dashboard.todayViewOverview") },
        { key: "roll", label: t("dashboard.todayViewPeople") },
        { key: "board", label: t("dashboard.todayViewTasks") },
      ]}
      value={passMode}
      onChange={updatePassMode}
      size={desktop ? "md" : "lg"}
      equal={!desktop}
      className={desktop ? "shrink-0" : "mt-[9px]"}
      panelId={viewPanelId}
    />
  );

  // Desktop: every view has a heading row, with what it counts, and the switch at the
  // right end. Another day's People and Tasks are not "today".
  const heading =
    passMode === "line"
      ? { title: t("dashboard.whosWorking"), help: t("dashboard.whosWorkingHelp") }
      : passMode === "roll"
        ? {
            title: isToday ? t("dashboard.membersToday") : t("dashboard.todayViewPeople"),
            help: t("dashboard.membersTodayHelp"),
          }
        : {
            title: isToday ? t("dashboard.todaysTasks") : t("dashboard.todayViewTasks"),
            help: t("dashboard.todaysTasksHelp"),
          };
  const headingNote =
    passMode === "board"
      ? t("dashboard.tasksCount", { count: scopedActive.length })
      : onShift
        ? t("dashboard.membersWorkingCount", { on: onShift.on, total: onShift.total })
        : null;
  const viewHeader = (
    <div className="flex min-w-0 items-center gap-3">
      <h2 className="shrink-0 text-[1.0625rem] font-bold leading-[1.3] text-foreground">
        {heading.title}
      </h2>
      <HelpTip
        title={heading.title}
        body={heading.help}
        label={t("dashboard.aboutScreen", { title: heading.title })}
      />
      {headingNote && (
        <span className="min-w-0 truncate text-body tabular-nums text-muted-ink">
          {headingNote}
        </span>
      )}
      <span className="flex-1" />
      {viewSwitch}
    </div>
  );

  const viewPanel = (
    <div id={viewPanelId} className="flex min-w-0 flex-col gap-2.5 lg:gap-3.5">
      <StaffScopeBar api={staff} shown={shownHelpers.length} total={activeHelpers.length} />
      {/* Still reading the day: a quiet placeholder, never "no tasks" or "invite a member". */}
      {dayLoading && <DayListSkeleton lanes={Math.max(1, Math.min(shownHelpers.length, 4))} />}
      {!dayLoading && noMembers && !hasTasks && !desktop && emptyMembers}
      {dayLoading ? null : passMode === "board" ? (
        (!noMembers || active.length > 0 || upcoming.length > 0) && (
          <TheBoardStatusLists
            tasks={scopedActive}
            upcoming={scopedUpcoming}
            helpers={helpers}
            nowTs={nowTs}
            onOpenTask={isRemote ? undefined : onEditTask}
            onOpenPlan={openPlan}
          />
        )
      ) : (
        <>
          {/* Tasks nobody has yet: managers only, until one is assigned (tap a task). */}
          {!filtering && (unassignedTasks.length > 0 || unassignedLater.length > 0) && (
            <HelperLane
              unassigned
              helper={UNASSIGNED_HELPER}
              tasks={unassignedTasks}
              upcoming={unassignedLater}
              nowTs={nowTs}
              onOpenTask={isRemote ? undefined : onEditTask}
              onOpenPlan={openPlan}
            />
          )}
          {noMembers
            ? null
            : shownHelpers.length === 0
              ? noMatch
              : groups
                ? groups.map((g) => {
                    const sums = g.items.map((h) => summaries.get(h.id)!);
                    const done = sums.reduce((n, x) => n + x.done, 0);
                    const groupTotal = sums.reduce((n, x) => n + x.total, 0);
                    const attention = sums.reduce((n, x) => n + x.overdueIds.size, 0);
                    return (
                      <BareTeamGroup
                        key={g.key}
                        title={g.title}
                        count={g.items.length}
                        summary={
                          groupTotal === 0
                            ? t("dashboard.nothingToday")
                            : t("dashboard.doneOfTotal", { done, total: groupTotal })
                        }
                        attention={attention}
                        defaultOpen={groups.length === 1 || !large}
                      >
                        {people(g.items)}
                      </BareTeamGroup>
                    );
                  })
                : people(ordered)}
        </>
      )}

      {!dayLoading && noMembers && hasTasks && inviteNudge}
    </div>
  );

  const dayTail = (
    <>
      {belowMain}

      {/* Remote-admin OFW glance */}
      {isRemote && <RemoteGlance active={active} helperName={helperName} adminName={authorName} />}

      {/* Suggestions from remote admins (approve onto the board) */}
      {!isRemote && suggestions.length > 0 && (
        <SuggestionsInbox
          suggestions={suggestions}
          helpers={helpers}
          onApprove={onApproveSuggestion}
          onDismiss={onDismissSuggestion}
        />
      )}
      {isRemote && suggestions.length > 0 && (
        <MySuggestions
          suggestions={suggestions}
          helpers={helpers}
          onWithdraw={onDismissSuggestion}
          adminName={authorName}
        />
      )}
    </>
  );

  const spendBlock = <SpendAndPayday month={desktop && !emptyOnDesktop} />;

  return (
    <>
      <ScreenHeaderDay
        label={isToday ? t("dashboard.screenToday") : formatSimDate(shownDate)}
        help={
          <HelpTip
            tone="onGreen"
            title={t("dashboard.screenToday")}
            body={t("dashboard.todayHelp")}
            label={t("dashboard.aboutScreen", { title: t("dashboard.screenToday") })}
          />
        }
        date={shortDate(shownDate)}
        // Today's date is real today until the board's stored day has been read.
        loading={isToday && dayLoading}
        onPrev={() => shiftDay(-1)}
        onNext={() => shiftDay(1)}
        prevLabel={t("dashboard.previousDay")}
        nextLabel={t("dashboard.nextDay")}
        action={
          <ScreenHeaderAction
            icon={<CalendarDays />}
            onClick={() => void navigate({ to: "/manager/schedule" })}
          >
            {t("dashboard.planAhead")}
          </ScreenHeaderAction>
        }
      />

      {/* Nothing of today read yet (a cold load): the whole day as a skeleton of the same
          blocks, replaced in one step, so nothing real moves when it arrives. */}
      {dayLoading && isToday ? (
        <TodaySkeleton canEndDay={canEndDay} />
      ) : /* Blocks sit 10px apart, as drawn (hm-09). Desktop: the day's summary and quick actions on the left, the day itself on the right. */
      desktop ? (
        /* Desktop: the day and its summary on the left (as wide as there is room), quick
             request and the month's spend in a 320px column on the right. */
        emptyOnDesktop ? (
          <div className="flex min-w-0 flex-col gap-[18px]">
            {summaryCard}
            {needsList}
            {emptyMembers}
            {dayTail}
            {spendBlock}
          </div>
        ) : (
          // Under 1280px the side menu leaves too little for two columns: the summary, then
          // quick request and the spend side by side, then the day.
          <PageColumns className="lg:grid-cols-1 lg:gap-[18px] xl:grid-cols-[minmax(0,1fr)_20rem] xl:gap-[22px]">
            <Col span={1} className="lg:contents xl:flex">
              {summaryCard}
              {needsList}
              <div
                className="order-3 mt-2 flex min-w-0 flex-col gap-3.5 xl:order-none"
                data-fade={entrance.play}
                style={
                  {
                    "--motion-shift": entrance.mode === "fade" ? "0px" : `${dayDir.current * 16}px`,
                  } as CSSProperties
                }
              >
                {viewHeader}
                {viewPanel}
                {dayTail}
              </div>
            </Col>
            <Col
              span={1}
              className="order-2 lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 xl:sticky xl:top-4 xl:order-none xl:flex xl:items-stretch xl:self-start"
            >
              {quickBlock}
              {spendBlock}
            </Col>
          </PageColumns>
        )
      ) : (
        <PageColumns className="gap-2.5 lg:gap-6">
          <Col span={5} sticky className="gap-2.5 lg:gap-4">
            {/* Summary: over the green band, so a little more lifted than other cards. */}
            {summaryCard}

            {/* Needs you: the full list behind the alert row */}
            {needsList}

            {/* Quick request, with New task inside it. With nobody to send to, New task stands alone. */}
            {quickBlock}
          </Col>

          <Col
            span={7}
            className="gap-2.5 lg:gap-4"
            data-fade={entrance.play}
            style={
              {
                "--motion-shift": entrance.mode === "fade" ? "0px" : `${dayDir.current * 16}px`,
              } as CSSProperties
            }
          >
            {/* The day: Overview (a card per member), People (compact list) or Tasks (by status) */}
            {viewSwitch}
            {/* The chosen view: it cross-fades when Overview / People / Tasks changes. */}
            {viewPanel}
            {dayTail}
            {/* Palengke (plan rule of Pantry) and Payroll due (pay and HR switch): each hides itself */}
            {spendBlock}
          </Col>
        </PageColumns>
      )}
    </>
  );
}
