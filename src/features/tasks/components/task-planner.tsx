import { Bar, SkeletonRegion } from "@/components/shared/skeletons";
import { weekdayName } from "@/lib/time";
import { currentT } from "@/lib/i18n/current-t";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { ChevronLeft, ChevronRight, ListFilter as FilterLines } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
} from "react";
import { toast } from "sonner";

import { BottomSheet } from "@/components/shared/bottom-sheet";
import { ListFilter } from "@/components/shared/list-filter";
import { Segmented } from "@/components/shared/segmented";
import { PageActions } from "@/components/shared/screen-header";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Button } from "@/components/ui/button";
import { useReplay } from "@/lib/motion/use-replay";
import type { Appointment } from "@/features/appointments/appointment.types";
import type { Helper } from "@/features/people/people.types";
import { findHelper } from "@/features/people/people.utils";
import { HelperPicker } from "@/features/teams/components/helper-picker";
import { useStaffScope } from "@/features/teams/hooks/use-staff-scope";
import { useTeamView } from "@/features/teams/hooks/use-team-view";
import type { HelperSchedule } from "@/features/shifts/shift.types";
import { isRestDay } from "@/features/shifts/shift.utils";
import { dateLocale } from "@/lib/i18n/date-locale";
import {
  approvedTimeOffAt,
  timeOffOn,
  describeTimeOff,
  type TimeOff,
} from "@/features/shifts/time-off";
import {
  combineDateAndTime,
  parseISODate,
  parseTimeToMinutes,
  startOfDayIso,
  toHouseholdClock,
  toISODate,
  weekdayOf,
} from "@/lib/time";

import { usePlannerTasks } from "../hooks/use-planner-tasks";
import { useTaskSearch } from "../hooks/use-task-search";
import {
  addDays,
  cellKey,
  groupByDay,
  isOutsideShift,
  matchesPlanStatus,
  PLAN_STATUSES,
  planDays,
  planLabel,
  startOfWeek,
  routineGhosts,
  stepAnchor,
  taskDayIso,
  type PlanStatus,
  type PlanView,
  type RoutineGhost,
} from "../planner.utils";
import type { Routine, Task } from "../task.types";
import { FIELD_CLASS } from "./task-form-parts";
import { PlannerSquareButton } from "./planner-square-button";
import { PlannerDayColumn, type PlannerDrag } from "./planner-day-column";
import { PlannerWeekDay } from "./planner-week-day";
import { PlannerMonth } from "./planner-month";
import { PlannerList } from "./planner-list";
import { PlannerPeople, type PeopleRow } from "./planner-people";
import { PlannerSearchResults } from "./planner-search-results";
import { useIntlLocale, useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const VIEW_KEY = "linara.planView";
const VIEWS: { key: PlanView; label: string }[] = [
  {
    key: "week",
    get label() {
      return currentT()("tasks.viewWeek");
    },
  },
  {
    key: "people",
    get label() {
      return currentT()("tasks.planViewMembers");
    },
  },
  {
    key: "list",
    get label() {
      return currentT()("tasks.viewList");
    },
  },
  {
    key: "month",
    get label() {
      return currentT()("tasks.viewMonth");
    },
  },
];
/** "all", "unassigned", a helper id, or "team:<id>" for everyone on a team. */
type Who = string;
const TEAM_PREFIX = "team:";
const STATUS_CHIPS: { key: PlanStatus; label: string }[] = [
  {
    key: "all",
    get label() {
      return currentT()("tasks.chipAll");
    },
  },
  {
    key: "open",
    get label() {
      return currentT()("tasks.chipOpen");
    },
  },
  {
    key: "done",
    get label() {
      return currentT()("tasks.chipDone");
    },
  },
  {
    key: "cancelled",
    get label() {
      return currentT()("tasks.chipCancelled");
    },
  },
];

const dayName = (iso: string, locale: string) =>
  parseISODate(iso).toLocaleDateString(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

const monthDay = (d: Date) =>
  d.toLocaleDateString(dateLocale(), { month: "short", day: "numeric" });

/** "Nov 16 – 22" for a week inside one month, "Sep 28 – Oct 4" across two, "November 2026" for a month. */
function rangeLabel(view: PlanView, anchor: Date): string {
  if (view === "month") return planLabel(view, anchor);
  const start = startOfWeek(anchor);
  const end = addDays(start, 6);
  return start.getMonth() === end.getMonth()
    ? `${monthDay(start)} – ${end.getDate()}`
    : planLabel(view, anchor);
}

// A stable empty list, so the memos below don't recompute every render.
const NO_TIME_OFF: TimeOff[] = [];

/**
 * Plan ahead: the week as a board of days, the same week as a row per person
 * or as a plain list, or the month as a calendar. Any task opens to edit; a waiting one can be
 * dragged to another day (or, by person, to someone else); any day from today
 * on takes a new task. Reads every task in range, done ones included, so a
 * past day shows what happened, and shows the routines later days will spawn.
 *
 * The status chips narrow whichever view is showing. Typing in the search box
 * looks through every date instead (KNOWN_GAPS.md O32), and the results
 * stand in for the calendar until it's cleared.
 */
export function TaskPlanner({
  token,
  nowTs,
  boardTasks,
  routines = [],
  helpers,
  activeHelpers,
  appointments,
  scheduleFor,
  timeOff = NO_TIME_OFF,
  initialDay,
  onAddOn,
  onOpenTask,
  onOpenAppointment,
  onMove,
  usePlan = usePlannerTasks,
  useSearch = useTaskSearch,
}: {
  token: string | null;
  nowTs: number;
  /** The board's tasks: when they change, so might the plan. */
  boardTasks: Task[];
  /** Routine templates: shown greyed on the later days they will spawn. */
  routines?: Routine[];
  helpers: Helper[];
  activeHelpers: Helper[];
  appointments: Appointment[];
  scheduleFor: (helperId: string) => HelperSchedule | undefined;
  /** Rest off (and later leave), approved and asked for (KNOWN_GAPS O19). */
  timeOff?: TimeOff[];
  /** YYYY-MM-DD to open on (a "Coming up" link from the Pass). Defaults to today. */
  initialDay?: string;
  /** A day to add on, and on By person, whose row it was (null = Unassigned). */
  onAddOn: (dayIso: string, helperId?: string | null) => void;
  /** Absent for remote admins, who can look and suggest but not move. */
  onOpenTask?: (task: Task) => void;
  onOpenAppointment?: (appointment: Appointment) => void;
  onMove?: (task: Task, scheduledStartIso: string, helperId: string | null) => Promise<boolean>;
  /** Where the tasks come from. Tests and the dev fixture pass their own. */
  usePlan?: typeof usePlannerTasks;
  /** Where search results come from; tests pass their own. */
  useSearch?: typeof useTaskSearch;
}) {
  const t = useT();
  const intlLocale = useIntlLocale();
  const desktop = useIsDesktop();
  const todayIso = toISODate(toHouseholdClock(nowTs));

  const [view, setView] = useState<PlanView>("week");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(VIEW_KEY);
      if (VIEWS.some((v) => v.key === saved)) setView(saved as PlanView);
    } catch {
      // ignore
    }
  }, []);
  const changeView = (v: PlanView) => {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      // ignore
    }
  };

  const [anchor, setAnchor] = useState(() => parseISODate(initialDay ?? todayIso));
  useEffect(() => {
    if (initialDay) setAnchor(parseISODate(initialDay));
  }, [initialDay]);
  const [who, setWho] = useState<Who>("all");
  const [status, setStatus] = useState<PlanStatus>("all");
  const [query, setQuery] = useState("");
  // On a phone, search, status and the legend wait behind Filter: eight rows
  // of controls came before the first day (UX review 2026-10-07). A filter
  // that's applying stays on show, so it can't narrow the plan unseen.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtering = query.trim() !== "" || status !== "all" || who !== "all";
  // Phones stack the week, so days already gone would push today off screen.
  const [showEarlier, setShowEarlier] = useState(false);

  const days = useMemo(() => planDays(view, anchor), [view, anchor]);
  const fromIso = startOfDayIso(days[0]);
  const toIso = startOfDayIso(addDays(days[days.length - 1], 1));
  const { tasks, moveLocally, reload } = usePlan({
    token,
    fromIso,
    toIso,
    helpers,
    boardTasks,
  });

  const { teams } = useTeamView();
  // Nobody to pick between yet: no picker at all (audit 2026-10-29).
  const canPickWho = activeHelpers.length > 0 || teams.teams.length > 0;
  const groupStaff = useStaffScope().group;
  const whoTeam = who.startsWith(TEAM_PREFIX) ? who.slice(TEAM_PREFIX.length) : null;
  const matchesWho = useCallback(
    (helperId: string | null) =>
      who === "all"
        ? true
        : who === "unassigned"
          ? helperId === null
          : whoTeam
            ? helperId !== null && findHelper(helperId, helpers).teamId === whoTeam
            : helperId === who,
    [who, whoTeam, helpers],
  );
  const teamMemberIds = useMemo(
    () => (whoTeam ? helpers.filter((h) => h.teamId === whoTeam).map((h) => h.id) : undefined),
    [whoTeam, helpers],
  );
  const shown = useMemo(
    () => (tasks ?? []).filter((t) => matchesWho(t.helperId) && matchesPlanStatus(t, status)),
    [tasks, matchesWho, status],
  );
  const search = useSearch({
    token,
    query,
    helper: whoTeam ? "all" : who,
    helperIds: teamMemberIds,
    statuses: PLAN_STATUSES[status],
    helpers,
    boardTasks,
  });
  const tasksByDay = useMemo(() => groupByDay(shown), [shown]);
  const appointmentsByDay = useMemo(() => {
    const map = new Map<string, Appointment[]>();
    for (const a of appointments) map.set(a.date, [...(map.get(a.date) ?? []), a]);
    for (const list of map.values())
      list.sort((x, y) => parseTimeToMinutes(x.time) - parseTimeToMinutes(y.time));
    return map;
  }, [appointments]);
  // Prep tasks can fall on the day before their appointment, so gather across the range.
  const prepTitles = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const t of tasks ?? [])
      if (t.appointmentId) map.set(t.appointmentId, [...(map.get(t.appointmentId) ?? []), t.title]);
    return map;
  }, [tasks]);
  // Filtered by who each copy will go to, which time off can make Unassigned.
  // A copy is a task to come, so the Done and Cancelled chips hide them.
  const showGhosts = status === "all" || status === "open";
  const ghosts = useMemo(() => {
    if (!showGhosts) return new Map<string, RoutineGhost[]>();
    const all = routineGhosts(
      routines,
      days,
      todayIso,
      tasks ?? [],
      activeHelpers.map((h) => h.id),
      timeOff,
    );
    const out = new Map<string, RoutineGhost[]>();
    for (const [day, list] of all) {
      const mine = list.filter((g) => matchesWho(g.helperId));
      if (mine.length > 0) out.set(day, mine);
    }
    return out;
  }, [routines, days, todayIso, tasks, activeHelpers, timeOff, matchesWho, showGhosts]);

  /** Why a task's time is one its helper has off, if it is. */
  const offReason = (t: Task): "time off" | "off shift" | null => {
    const day = taskDayIso(t);
    if (!t.helperId || !day) return null;
    if (approvedTimeOffAt(timeOff, t.helperId, day, parseTimeToMinutes(t.time))) return "time off";
    return isOutsideShift(t, scheduleFor(t.helperId)) ? "off shift" : null;
  };
  const offLabel = (task: Task): string | null => {
    const reason = offReason(task);
    return reason && t(reason === "time off" ? "tasks.tagTimeOff" : "tasks.tagOffShift");
  };

  // ----- Moving a task to another day, or (by person) to someone else -----
  const move = async (task: Task, dayIso: string, helperId: string | null) => {
    if (!onMove) return;
    const fromDay = taskDayIso(task);
    if (!fromDay || (fromDay === dayIso && helperId === task.helperId)) return;
    const startIso = combineDateAndTime(dayIso, task.time);
    const handedOver = helperId !== task.helperId;
    moveLocally(task.id, startIso, handedOver ? helperId : undefined);
    const saved = await onMove(task, startIso, helperId);
    if (!saved) {
      reload();
      return;
    }
    const assignee = helperId ? findHelper(helperId, helpers) : null;
    const off = offReason({ ...task, helperId, scheduledStart: startIso });
    const name = assignee ? assignee.short : t("tasks.unassigned");
    const day = dayName(dayIso, intlLocale);
    const moved = !handedOver
      ? t("tasks.movedToDay", { title: task.title, day })
      : fromDay !== dayIso
        ? t("tasks.movedToHelperOnDay", { title: task.title, name, day })
        : t("tasks.movedToHelper", { title: task.title, name });
    toast.success(moved, {
      description: off
        ? `${
            off === "time off"
              ? t("tasks.inApprovedTimeOff", { name: assignee?.short ?? t("tasks.theHelper") })
              : t("tasks.outsideShift", { name: assignee?.short ?? t("tasks.theHelper") })
          }${HR_SECTION_ENABLED ? ` ${t("tasks.countsAsAfterHours")}` : ""}`
        : undefined,
      action: {
        label: t("common.undo"),
        onClick: () =>
          void move({ ...task, scheduledStart: startIso, helperId }, fromDay, task.helperId),
      },
    });
  };

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overDay, setOverDay] = useState<string | null>(null);
  const dragged = useRef<Task | null>(null);
  const drag: PlannerDrag | undefined = onMove
    ? {
        draggingId,
        overDay,
        start: (task: Task, e: DragEvent) => {
          dragged.current = task;
          e.dataTransfer.effectAllowed = "move";
          // Firefox won't start a drag without data.
          e.dataTransfer.setData("text/plain", task.title);
          setDraggingId(task.id);
        },
        end: () => {
          dragged.current = null;
          setDraggingId(null);
          setOverDay(null);
        },
        dropTarget: (dayIso: string, helperId?: string | null) => {
          const key = helperId === undefined ? dayIso : cellKey(dayIso, helperId);
          return {
            onDragOver: (e: DragEvent) => {
              if (!dragged.current) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (overDay !== key) setOverDay(key);
            },
            onDragLeave: (e: DragEvent) => {
              if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
              setOverDay((d) => (d === key ? null : d));
            },
            onDrop: (e: DragEvent) => {
              e.preventDefault();
              const task = dragged.current;
              dragged.current = null;
              setDraggingId(null);
              setOverDay(null);
              if (task) void move(task, dayIso, helperId === undefined ? task.helperId : helperId);
            },
          };
        },
      }
    : undefined;

  const timeOffNotes = (dayIso: string) =>
    timeOffOn(timeOff, dayIso)
      .filter((o) => matchesWho(o.helperId))
      .map((o) => describeTimeOff(o, findHelper(o.helperId, helpers).short));

  const offOn = (day: Date) =>
    activeHelpers
      .filter((h) => matchesWho(h.id) && scheduleFor(h.id))
      .filter((h) => isRestDay(weekdayOf(day), scheduleFor(h.id)!))
      .map((h) => h.short);

  // ----- By person -----
  const peopleRows = useMemo((): PeopleRow[] => {
    // Anyone with a task this week gets a row, even someone who has since left.
    const ids = new Set(activeHelpers.map((h) => h.id));
    const former = [...new Set(shown.map((t) => t.helperId))]
      .filter((id): id is string => !!id && !ids.has(id))
      .map((id) => findHelper(id, helpers));
    const everyone = [...activeHelpers, ...former].filter((h) => matchesWho(h.id));
    // With teams, rows sit under their team's name.
    const groups = groupStaff(everyone);
    return [
      ...(matchesWho(null) ? [{ helper: null }] : []),
      ...(groups
        ? groups.flatMap((g): PeopleRow[] => [
            { heading: g.title, count: g.items.length },
            ...g.items.map((helper) => ({ helper })),
          ])
        : everyone.map((helper) => ({ helper }))),
    ];
  }, [activeHelpers, helpers, shown, matchesWho, groupStaff]);
  const tasksByCell = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const [day, list] of tasksByDay)
      for (const t of list) {
        const key = cellKey(day, t.helperId);
        map.set(key, [...(map.get(key) ?? []), t]);
      }
    return map;
  }, [tasksByDay]);
  const ghostsByCell = useMemo(() => {
    const map = new Map<string, RoutineGhost[]>();
    for (const [day, list] of ghosts)
      for (const g of list) {
        const key = cellKey(day, g.helperId);
        map.set(key, [...(map.get(key) ?? []), g]);
      }
    return map;
  }, [ghosts]);

  const showingThisPeriod = days.some((d) => toISODate(d) === todayIso);
  // Appointments aren't anyone's task, nor done or cancelled: only on the unfiltered plan.
  const appointmentsShown =
    who === "all" && status === "all" ? appointmentsByDay : new Map<string, Appointment[]>();

  const earlierCount = days.filter((d) => toISODate(d) < todayIso).length;
  // The week that holds today starts at today; earlier days wait behind a link.
  // Desktop draws all seven days side by side, so nothing waits behind the link there.
  const hideEarlier =
    !desktop && view === "week" && showingThisPeriod && !showEarlier && earlierCount > 0;
  const selectedIso = toISODate(anchor);
  // The arrows (and Today) slide the new week or month in the way they point;
  // switching the view cross-fades instead (Segmented, panelId).
  const [step, setStep] = useState({ n: 0, dir: 0 });
  const stepMotion = useReplay(step.n);
  const go = (dir: -1 | 0 | 1, next: (a: Date) => Date) => {
    setStep((p) => ({ n: p.n + 1, dir }));
    setAnchor(next);
  };
  const periodId = useId();
  return (
    <section className="space-y-2.5 lg:space-y-4" aria-label={t("tasks.planAhead")}>
      {/* Desktop: one toolbar row, the dates left and the view switch right. */}
      <div className="space-y-2.5 lg:flex lg:flex-wrap lg:items-center lg:justify-between lg:gap-x-6 lg:gap-y-3 lg:space-y-0">
        <div className="flex items-center gap-2 lg:min-w-fit lg:flex-1">
          <PlannerSquareButton
            onClick={() => go(-1, (a) => stepAnchor(view, a, -1))}
            label={view === "month" ? t("tasks.previousMonth") : t("tasks.previousWeek")}
          >
            <ChevronLeft className="size-4" aria-hidden />
          </PlannerSquareButton>
          <p
            className="flex min-w-0 items-center gap-1.5 px-1 text-card-title font-bold text-foreground"
            aria-live="polite"
          >
            <span className="min-w-0 lg:whitespace-nowrap">{rangeLabel(view, anchor)}</span>
          </p>
          <PlannerSquareButton
            onClick={() => go(1, (a) => stepAnchor(view, a, 1))}
            label={view === "month" ? t("tasks.nextMonth") : t("tasks.nextWeek")}
          >
            <ChevronRight className="size-4" aria-hidden />
          </PlannerSquareButton>
          {/* Drawn as an active orange word even on this week (hm-13): disabled, but not dimmed. */}
          <PlannerSquareButton
            wide
            className="ml-auto lg:ml-2"
            onClick={() => go(0, () => parseISODate(todayIso))}
            disabled={showingThisPeriod && selectedIso === todayIso}
          >
            {t("tasks.today")}
          </PlannerSquareButton>
        </div>

        <div className="flex items-center gap-2 lg:shrink-0">
          <div className="min-w-0 flex-1 lg:flex-none">
            <Segmented
              label={t("tasks.planView")}
              options={VIEWS}
              value={view}
              onChange={changeView}
              panelId={periodId}
              equal={!desktop}
            />
          </div>
          <PlannerSquareButton
            onClick={() => setFiltersOpen(true)}
            haspopup="dialog"
            label={filtering ? t("tasks.filterOn") : t("tasks.filter")}
            pressedTone={filtering}
          >
            <FilterLines className="size-4" aria-hidden />
          </PlannerSquareButton>
          {/* Desktop: the page's green "Add task" ends the toolbar. */}
          <PageActions className="lg:ml-1" />
        </div>
      </div>

      <BottomSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        title={t("tasks.filter")}
        closeLabel={t("tasks.close")}
      >
        <div className="mt-3 space-y-3">
          {canPickWho && (
            <div>
              <span className="mb-1 block text-small text-muted-ink">{t("tasks.whoseTasks")}</span>
              <HelperPicker
                helpers={activeHelpers}
                value={who}
                onChange={setWho}
                ariaLabel={currentT()("tasks.whoseTasks")}
                before={[
                  { value: "all", label: currentT()("tasks.everyone") },
                  ...teams.teams.map((t) => ({
                    value: `${TEAM_PREFIX}${t.id}`,
                    label: currentT()("tasks.allOfTeam", { name: t.name }),
                  })),
                ]}
                after={[{ value: "unassigned", label: currentT()("tasks.unassigned") }]}
                describe={(h) => h.short}
                className={FIELD_CLASS}
              />
            </div>
          )}
          <ListFilter
            query={query}
            onQuery={setQuery}
            chips={STATUS_CHIPS}
            active={status}
            onChip={setStatus}
            label={t("tasks.searchTasksOnEveryDate")}
          />
          <Button variant="outline" className="w-full" onClick={() => setFiltersOpen(false)}>
            {t("tasks.close")}
          </Button>
        </div>
      </BottomSheet>

      <div
        id={periodId}
        className="space-y-2.5 lg:space-y-4"
        data-fade={stepMotion}
        style={{ "--motion-shift": `${step.dir * 16}px` } as CSSProperties}
      >
        {drag && view === "week" && !search.active && (
          <p className="hidden px-1 text-body text-muted-ink lg:-mt-2 lg:block">
            {t("tasks.dragTaskWeekHint")}
          </p>
        )}
        {tasks === null && !search.active && desktop ? (
          // The shape about to arrive: seven day columns, or the one wide card of the other views.
          <SkeletonRegion
            label={t("tasks.loading")}
            className={
              view === "week" ? "grid grid-cols-[repeat(7,minmax(0,1fr))] gap-2.5" : "grid"
            }
          >
            {Array.from({ length: view === "week" ? 7 : 1 }, (_, i) => (
              <div
                key={i}
                aria-hidden
                className="flex min-h-[26rem] flex-col gap-3 rounded-card border border-neutral-tint bg-card p-2.5 shadow-soft"
              >
                <Bar className="h-5 w-14" />
                <Bar className="h-3 w-4/5" />
                <Bar className="h-3 w-3/5" />
              </div>
            ))}
          </SkeletonRegion>
        ) : tasks === null && !search.active ? (
          // Never read this week or month yet: a skeleton of its days, not
          // "Nothing planned" on every day (the cache shows the last read otherwise).
          <SkeletonRegion label={t("tasks.loading")} className="grid gap-2">
            {Array.from(
              {
                length:
                  view === "week" ? Math.min(days.length - (hideEarlier ? earlierCount : 0), 4) : 3,
              },
              (_, i) => (
                <div
                  key={i}
                  aria-hidden
                  className="flex min-h-[78px] flex-col gap-2 rounded-card bg-card px-4 py-3 shadow-soft"
                >
                  <Bar className="h-3.5 w-16" />
                  <Bar className="h-3 w-3/5" />
                </div>
              ),
            )}
          </SkeletonRegion>
        ) : search.active ? (
          <PlannerSearchResults
            query={query}
            tasks={search.tasks}
            helpers={helpers}
            nowTs={nowTs}
            onOpenTask={onOpenTask}
            onShowDay={(day) => {
              setQuery("");
              setAnchor(parseISODate(day));
              changeView("week");
              setShowEarlier(true);
            }}
          />
        ) : (
          <>
            {view === "week" ? (
              // lg: seven equal columns side by side (hm-13); minmax(0) so a long title or a
              // busy day can't widen its column. The phone stacks the days as cards.
              <div className="grid gap-2 lg:grid-cols-[repeat(7,minmax(0,1fr))] lg:items-stretch lg:gap-2.5">
                {hideEarlier && (
                  <button
                    type="button"
                    onClick={() => setShowEarlier(true)}
                    className="-mb-2 -mt-3 min-h-11 rounded-field lg:m-0 lg:mb-4 lg:block lg:w-full lg:[column-span:all] px-3 text-center text-body text-header-green outline-none hover:bg-grey-chip/60 focus-visible:ring-2 focus-visible:ring-header-green"
                  >
                    {richText(t("tasks.planPreviousDay"), {
                      word: (
                        <strong className="font-bold">
                          {earlierCount === 1
                            ? t("tasks.planPreviousDayWord")
                            : t("tasks.planPreviousDaysWord")}
                        </strong>
                      ),
                    })}
                  </button>
                )}
                {days.map((day) => {
                  const iso = toISODate(day);
                  const isPast = iso < todayIso;
                  const Column = desktop ? PlannerWeekDay : PlannerDayColumn;
                  return (
                    <Column
                      key={iso}
                      dayIso={iso}
                      label={String(day.getDate())}
                      weekday={weekdayName(weekdayOf(day))}
                      isToday={iso === todayIso}
                      isPast={isPast}
                      tasks={tasksByDay.get(iso) ?? []}
                      ghosts={ghosts.get(iso)}
                      appointments={appointmentsShown.get(iso) ?? []}
                      prepTitles={prepTitles}
                      offToday={offOn(day)}
                      timeOffNotes={timeOffNotes(iso)}
                      helpers={helpers}
                      nowTs={nowTs}
                      offLabel={offLabel}
                      drag={drag}
                      onOpenTask={onOpenTask}
                      onOpenAppointment={onOpenAppointment}
                      onAdd={isPast ? undefined : () => onAddOn(iso)}
                      className={desktop ? undefined : isPast && hideEarlier ? "hidden" : "flex"}
                    />
                  );
                })}
              </div>
            ) : view === "people" ? (
              <PlannerPeople
                days={days}
                todayIso={todayIso}
                rows={peopleRows}
                tasksByCell={tasksByCell}
                ghostsByCell={ghostsByCell}
                helpers={helpers}
                nowTs={nowTs}
                scheduleFor={scheduleFor}
                timeOff={timeOff.filter((o) => matchesWho(o.helperId))}
                offLabel={offLabel}
                onOpenTask={onOpenTask}
                onAdd={onAddOn}
              />
            ) : view === "list" ? (
              <PlannerList
                days={days}
                todayIso={todayIso}
                tasksByDay={tasksByDay}
                ghosts={ghosts}
                appointmentsByDay={appointmentsShown}
                prepTitles={prepTitles}
                offOn={offOn}
                timeOffNotes={timeOffNotes}
                helpers={helpers}
                nowTs={nowTs}
                offLabel={offLabel}
                onOpenTask={onOpenTask}
                onOpenAppointment={onOpenAppointment}
                onAdd={(iso) => onAddOn(iso)}
              />
            ) : (
              <PlannerMonth
                days={days}
                month={anchor.getMonth()}
                todayIso={todayIso}
                selectedIso={selectedIso}
                nowTs={nowTs}
                tasksByDay={tasksByDay}
                appointmentsByDay={appointmentsShown}
                ghosts={ghosts}
                prepTitles={prepTitles}
                helpers={helpers}
                offLabel={offLabel}
                drag={drag}
                onSelectDay={(day) => setAnchor(day)}
                onOpenTask={onOpenTask}
                onOpenAppointment={onOpenAppointment}
                onAdd={(iso) => onAddOn(iso)}
              />
            )}
          </>
        )}
      </div>
    </section>
  );
}
