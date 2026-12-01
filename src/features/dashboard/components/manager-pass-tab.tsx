import { currentT } from "@/lib/i18n/current-t";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  List,
  Plus,
  Rows3,
  Users,
} from "lucide-react";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { HelpTip } from "@/components/shared/help-tip";
import { ProgressRing } from "@/components/shared/progress-ring";
import { Segmented } from "@/components/shared/segmented";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import type { RosaStatus } from "@/features/availability/availability.types";
import { RosaStatusChip } from "@/features/availability/components/rosa-status-chip";
import type { LeaveRequest } from "@/features/leave/leave.types";
import type { ValeRequest } from "@/features/ledger/ledger.types";
import type { Payslip } from "@/features/pay/pay.types";
import type { Helper, Invite } from "@/features/people/people.types";
import { UNASSIGNED_HELPER } from "@/features/people/people.utils";
import { BareTeamGroup } from "@/features/tasks/components/bare-team-group";
import { TodayTaskRows } from "@/features/tasks/components/today-task-rows";
import { HelperLane } from "@/features/tasks/components/helper-lane";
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
import { useMounted } from "@/hooks/use-mounted";
import { PAY_HR_ENABLED } from "@/lib/pay-hr";
import { formatSimDate } from "@/lib/time";

import { NeedsYou } from "./needs-you";
import { firstNeed, needsYouTotal } from "./needs-you.logic";
import { RemoteGlance } from "./remote-glance";
import { SpendAndPayday } from "./spend-and-payday";
import { useT } from "@/lib/i18n/locale-context";

export type PassMode = "line" | "board" | "roll";
/** What the Routines card can show: flat rows (the default) or one of the URL layouts. */
type PassLayout = PassMode | "flat";
// A new key: the flat list became the default, so earlier device choices start over.
const PASS_MODE_KEY = "linara.passLayout";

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
  /** Quick Utos: a small ask, right now. Today's business, so it lives here. */
  quickUtos?: ReactNode;
  /** Notices that sit below the three main cards (over-limit banner, stale-day notice). */
  belowMain?: ReactNode;
  /** Layout from the URL (`?view=`), or undefined to use this device's last choice. */
  view: PassMode | undefined;
  onViewChange: (mode: PassMode) => void;
};

/**
 * The Pass: today at a glance, whatever needs a decision, and the day itself —
 * either as per-helper lanes (The Line) or grouped by status (The Board). The
 * chosen layout sticks per device.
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
  // The URL wins when it says which layout to show; otherwise fall back to what
  // this device chose last time.
  const [stored, setStored] = useState<PassLayout | null>(null);
  // Flat rows have no URL value (`?view=` only knows the three older layouts), so a
  // pick made here beats the URL until the page is left.
  const [picked, setPicked] = useState<PassLayout | null>(null);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PASS_MODE_KEY);
      if (saved === "board" || saved === "line" || saved === "roll" || saved === "flat")
        setStored(saved);
    } catch {
      // ignore
    }
  }, []);
  const passMode: PassLayout = picked ?? view ?? stored ?? "flat";
  const navigate = useNavigate();
  const mounted = useMounted();
  const openPlan = (day: string) => void navigate({ to: "/manager/schedule", search: { day } });
  const updatePassMode = (m: PassLayout) => {
    setPicked(m);
    try {
      window.localStorage.setItem(PASS_MODE_KEY, m);
    } catch {
      // ignore
    }
    if (m !== "flat") onViewChange(m);
  };

  const counts = useMemo(
    () => ({
      done: active.filter((t) => t.status === "done").length,
      inProg: active.filter((t) => t.status === "in_progress").length,
      todo: active.filter((t) => t.status === "todo" || t.status === "blocked").length,
    }),
    [active],
  );
  // Who the Line, Roll call and Board show: everyone, or the team, labels or
  // name the manager narrowed to (useStaffScope). Tasks nobody has yet show
  // only while nothing is narrowed: they belong to no team.
  const staff = useStaffScope();
  const { teams } = useTeamView();
  const filtering = staff.scoped || staff.scope.query.trim() !== "";
  const shownHelpers = staff.apply(activeHelpers);
  const shownIds = new Set(shownHelpers.map((h) => h.id));
  const inScope = (t: Task) => !filtering || (t.helperId !== null && shownIds.has(t.helperId));
  const scopedActive = active.filter(inScope);
  const scopedUpcoming = upcoming.filter(inScope);
  const todayOf = (id: string) => scopedActive.filter((t) => t.helperId === id);
  const laterOf = (id: string) => scopedUpcoming.filter((t) => t.helperId === id);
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

  const noHelpers = (
    // A new household's one next step, not an empty lane.
    <div className="py-3 text-center">
      <p className="text-item font-semibold text-foreground">{t("dashboard.noHelpersYet")}</p>
      <p className="mx-auto mt-1 max-w-xs text-body text-muted-ink">
        {t("dashboard.inviteYourFirstHelperTheir")}
      </p>
      {isRemote ? null : (
        <Button asChild className="mt-3">
          <Link to="/manager/people">{t("dashboard.inviteAHelper")}</Link>
        </Button>
      )}
    </div>
  );
  const noMatch = (
    <p className="py-3 text-center text-body text-muted-ink">
      {t("dashboard.nobodyMatchesTryAnotherName")}
    </p>
  );

  const flatRows = (
    <TodayTaskRows
      tasks={scopedActive}
      helpers={helpers}
      nowTs={nowTs}
      showMembers={activeHelpers.length > 1}
      onOpenTask={isRemote ? undefined : onEditTask}
    />
  );

  const people = (list: Helper[]) =>
    passMode === "roll" ? (
      <RollCall
        helpers={list}
        summaries={summaries}
        upcomingFor={laterOf}
        teamNameOf={teamNameOf}
        nowTs={nowTs}
        bare
        onOpenTask={isRemote ? undefined : onEditTask}
        onOpenPlan={openPlan}
      />
    ) : (
      <div className="space-y-1">
        {list.map((h) => (
          <HelperLane
            key={h.id}
            helper={h}
            tasks={todayOf(h.id)}
            upcoming={laterOf(h.id)}
            nowTs={nowTs}
            bare
            onOpenTask={isRemote ? undefined : onEditTask}
            onOpenPlan={openPlan}
          />
        ))}
      </div>
    );

  // Only say something the counts above don't already say. Anything waiting
  // on a decision is Needs You's job, directly below.
  const dayNote = dayLoading
    ? currentT()("dashboard.dayLoading")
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
  // Summary card. The strip says the first thing that needs the manager (same
  // order as the Needs you list); the rest stay one tap away under "more".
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
  const [showNeeds, setShowNeeds] = useState(false);
  const needsId = useId();
  const total = active.length;
  const routinesTitle = t("dashboard.todayRoutines");

  return (
    <>
      {/* Summary */}
      <Card>
        {!isToday && (
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-small font-semibold text-muted-ink">
              {formatSimDate(shownDate)}
            </span>
            <Button variant="outline" size="sm" onClick={onToday}>
              {t("dashboard.backToToday")}
            </Button>
          </div>
        )}
        <div className="flex items-center gap-3">
          <ProgressRing
            value={counts.done}
            max={total}
            label={t("dashboard.todayTasksProgress")}
            size={56}
          >
            {counts.done}/{total}
          </ProgressRing>
          <div className="min-w-0">
            <p className="break-words text-card-title font-semibold text-foreground">
              {total === 0
                ? t("dashboard.todayNoTasks")
                : t("dashboard.todayTasksDone", { done: counts.done, total, count: total })}
            </p>
            <p className="text-small text-muted-ink">
              {waiting === 0
                ? t("dashboard.todayNothingWaiting")
                : t("dashboard.todayWaiting", { count: waiting })}
            </p>
          </div>
        </div>
        {dayNote && <p className="mt-2 text-small text-muted-ink">{dayNote}</p>}
        {need && <AlertStrip className="mt-3">{t(need.key, need.values)}</AlertStrip>}
        {waiting > 0 && (
          <Button
            type="button"
            variant="ghost"
            aria-expanded={showNeeds}
            aria-controls={needsId}
            onClick={() => setShowNeeds((v) => !v)}
            className="mt-1 w-full justify-between"
          >
            <span className="min-w-0 truncate">
              {showNeeds
                ? t("dashboard.todayHideDetails")
                : waiting > 1
                  ? t("dashboard.todayMoreWaiting", { count: waiting - 1 })
                  : t("dashboard.todaySeeDetails")}
            </span>
            <ChevronDown
              aria-hidden
              className={`transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${showNeeds ? "rotate-180" : ""}`}
            />
          </Button>
        )}
      </Card>

      {/* Needs you: the full list behind the strip */}
      {showNeeds && (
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
      )}

      {/* Routines: the day's tasks, by lane, roll call or board */}
      <Card>
        <CardTitle className="flex items-center gap-2">
          {routinesTitle}
          <HelpTip
            title={
              passMode === "flat"
                ? t("dashboard.todayViewList")
                : passMode === "line"
                  ? t("dashboard.theLine")
                  : passMode === "roll"
                    ? t("dashboard.rollCall")
                    : t("dashboard.theBoard")
            }
            body={
              passMode === "flat"
                ? t("dashboard.todayListTip")
                : passMode === "line"
                  ? t("dashboard.tapALaneToSee")
                  : passMode === "roll"
                    ? t("dashboard.aLineEachTapSomeone")
                    : t("dashboard.byStatusInTimeOrder")
            }
            label={t("dashboard.aboutScreen", { title: routinesTitle })}
          />
        </CardTitle>
        {/* Named, not icons alone: three pictograms didn't say what they
            switched between (UX review 2026-10-07). */}
        <div className="mt-2 max-w-full overflow-x-auto">
          <Segmented
            label={t("dashboard.passLayout")}
            options={[
              { key: "flat", label: currentT()("dashboard.todayViewList"), Icon: List },
              { key: "line", label: currentT()("dashboard.viewLine"), Icon: Users },
              { key: "roll", label: currentT()("dashboard.viewRoll"), Icon: Rows3 },
              { key: "board", label: currentT()("dashboard.viewBoard"), Icon: Columns3 },
            ]}
            value={passMode}
            onChange={updatePassMode}
          />
        </div>
        <div className="mt-2 space-y-2">
          <StaffScopeBar api={staff} shown={shownHelpers.length} total={activeHelpers.length} />
          {passMode === "flat" ? (
            activeHelpers.length === 0 ? (
              <>
                {active.length > 0 && flatRows}
                {noHelpers}
              </>
            ) : shownHelpers.length === 0 ? (
              noMatch
            ) : (
              flatRows
            )
          ) : passMode !== "board" ? (
            <div className="space-y-2">
              {/* Tasks nobody has yet: managers only, until one is assigned (tap a task). */}
              {!filtering &&
                (active.some((t) => t.helperId === null) ||
                  upcoming.some((t) => t.helperId === null)) && (
                  <HelperLane
                    unassigned
                    helper={UNASSIGNED_HELPER}
                    tasks={active.filter((t) => t.helperId === null)}
                    upcoming={upcoming.filter((t) => t.helperId === null)}
                    nowTs={nowTs}
                    bare
                    onOpenTask={isRemote ? undefined : onEditTask}
                    onOpenPlan={openPlan}
                  />
                )}
              {activeHelpers.length === 0
                ? noHelpers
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
            </div>
          ) : (
            <TheBoardStatusLists
              tasks={scopedActive}
              upcoming={scopedUpcoming}
              helpers={helpers}
              nowTs={nowTs}
              bare
              onOpenTask={isRemote ? undefined : onEditTask}
              onOpenPlan={openPlan}
            />
          )}
        </div>
        <div className="mt-3 flex gap-2">
          {/* The Pass is today; planning the week or month happens on Schedule. */}
          <Button asChild variant="outline" className="flex-1">
            <Link to="/manager/schedule">
              <CalendarDays /> {t("dashboard.planAhead")}
            </Link>
          </Button>
          <Button onClick={onNewTask} className="flex-1">
            <Plus /> {t("dashboard.newTask")}
          </Button>
        </div>
      </Card>

      {quickUtos}

      {belowMain}

      {/* Day: which day, end it, who is on shift */}
      <Card>
        <div className="flex items-center justify-between gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onShiftDay(-1)}
            aria-label={t("dashboard.previousDay")}
          >
            <ChevronLeft />
          </Button>
          {/* "October 7" stays on one line: on a phone the day was wrapping
              onto a line of its own. */}
          <h2 className="min-w-0 text-balance text-center text-card-title font-semibold text-foreground">
            {formatSimDate(shownDate).replace(/ (\d+)$/, " $1")}
          </h2>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onShiftDay(1)}
            aria-label={t("dashboard.nextDay")}
          >
            <ChevronRight />
          </Button>
        </div>
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {isToday && boardClosed && (
              <StatusChip status="done">{t("dashboard.dayEnded")}</StatusChip>
            )}
            {onShift ? (
              // The count depends on the clock: shown once mounted, like the
              // single-helper chip, so the server's render doesn't disagree.
              <span suppressHydrationWarning>
                <StatusChip status="done">
                  <span className="tabular-nums">
                    {mounted ? `${onShift.on} of ${onShift.total}` : "…"}
                  </span>
                  &nbsp;{t("dashboard.onShift")}
                </StatusChip>
              </span>
            ) : activeHelpers.length > 0 ? (
              <RosaStatusChip status={rosaStatus} helperName={helperName} />
            ) : null}
          </div>
          {isToday && canEndDay && (
            <Button variant="outline" onClick={boardClosed ? onReopenDay : onEndDay}>
              {boardClosed ? t("dashboard.reopenToday") : t("dashboard.endTheDay2")}
            </Button>
          )}
        </div>
      </Card>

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

      {/* Compact spend / payday dials */}
      {PAY_HR_ENABLED && <SpendAndPayday />}
    </>
  );
}
