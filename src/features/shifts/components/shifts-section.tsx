import { currentT } from "@/lib/i18n/current-t";
import { dateLocale } from "@/lib/i18n/date-locale";
import { ChevronRight, Clock, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Avatar } from "@/components/shared/avatar";
import { BottomSheet } from "@/components/shared/bottom-sheet";
import { EmptyState } from "@/components/shared/empty-state";
import { Field } from "@/components/shared/field";
import { HelpTip } from "@/components/shared/help-tip";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WEEKLY_REST_DAY_NAMES } from "@/features/people/people.constants";
import type { Invite } from "@/features/people/people.types";
import { initialsOf } from "@/features/people/people.utils";
import { StaffScopeBar } from "@/features/teams/components/staff-scope-bar";
import { useStaffScope } from "@/features/teams/hooks/use-staff-scope";
import { useTeamView } from "@/features/teams/hooks/use-team-view";
import { groupByTeam } from "@/features/teams/teams.utils";
import { shownHM } from "@/lib/time";
import { cn } from "@/lib/utils";

import type { ScheduleStore } from "../hooks/use-schedules";
import type { HelperSchedule } from "../shift.types";
import { uncoveredRestDay } from "../shift.utils";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * The seven days, Monday first, as the rest-day convention (0 = Sunday)
 * numbers them, with a narrow and a long name in the household's language.
 * 2024-01-01 was a Monday.
 */
function weekDays(): { rest: number; narrow: string; long: string }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(2024, 0, 1 + i);
    return {
      rest: (i + 1) % 7,
      narrow: d.toLocaleDateString(dateLocale(), { weekday: "narrow" }),
      long: d.toLocaleDateString(dateLocale(), { weekday: "long" }),
    };
  });
}

/** Phone: avatar, name and hours, day chips under. Desktop: a table row, one column each. */
const ROW_GRID =
  "flex items-center gap-3 px-3 py-3 lg:grid lg:grid-cols-[2.5rem_minmax(0,1.3fr)_minmax(0,1fr)_auto_minmax(0,1fr)_1rem] lg:gap-x-5 lg:px-5 lg:py-4";

/** Without the day chips and the rest day column, while HR is hidden. */
const ROW_GRID_HOURS =
  "flex items-center gap-3 px-3 py-3 lg:grid lg:grid-cols-[2.5rem_minmax(0,1.3fr)_minmax(0,1fr)_1rem] lg:gap-x-5 lg:px-5 lg:py-4";

const rowGrid = HR_SECTION_ENABLED ? ROW_GRID : ROW_GRID_HOURS;

const hoursOf = (s: HelperSchedule) => `${shownHM(s.shiftStart)} – ${shownHM(s.shiftEnd)}`;

/** One shift window + one rest day per helper, matching helper_profiles. */
export function ShiftsSection({
  schedules,
  helpers,
  readOnly = false,
  onGoToPeople,
}: {
  schedules: ScheduleStore;
  helpers: Invite[];
  readOnly?: boolean;
  /** The People screen, for the empty state's button. */
  onGoToPeople?: () => void;
}) {
  const t = useT();
  const { byHelper, update } = schedules;
  const [editingId, setEditingId] = useState<string | null>(null);
  const { teams } = useTeamView();
  const staff = useStaffScope();
  const days = weekDays();

  // Coverage: a day everyone in a team rests is a day that team has no one.
  // Per team when there are teams (a kitchen with nobody on Sunday matters
  // even if the drivers work), else the household as one.
  const warnings = useMemo(() => {
    const groups =
      teams.teams.length > 0
        ? groupByTeam(helpers, teams.teams).filter((g) => g.team)
        : [{ key: "all", title: "", items: helpers }];
    return groups.flatMap((g) => {
      const scheduled = g.items.filter((h) => byHelper[h.id]);
      const day = uncoveredRestDay(scheduled.map((h) => byHelper[h.id]!.weeklyRestDay));
      return day === null
        ? []
        : [{ key: g.key, team: g.title, day, names: scheduled.map((h) => h.name) }];
    });
  }, [helpers, byHelper, teams.teams]);

  const shown = staff.apply(helpers);
  const groups = staff.group(shown);
  const editing = editingId ? helpers.find((h) => h.id === editingId) : undefined;
  const editingSchedule = editing ? byHelper[editing.id] : undefined;

  const row = (h: Invite) => {
    const sched = byHelper[h.id];
    if (!sched) return null;
    const restName = days.find((d) => d.rest === sched.weeklyRestDay)?.long ?? "";
    const body = (
      <>
        <Avatar size="lg" initials={initialsOf(h.name)} colorKey={h.id} />
        <span className="min-w-0 flex-1 lg:contents">
          <span className="block min-w-0">
            <span className="block break-words leading-tight">
              <span className="text-item font-bold text-foreground">{h.name}</span>{" "}
              <span className="text-item font-normal text-muted-ink">{h.station}</span>
            </span>
            {h.employment && (
              <span className="mt-1 hidden text-body text-muted-ink lg:block">
                {h.employment === "live-in" ? t("people.liveIn") : t("people.liveOut")}
              </span>
            )}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-body text-muted-ink lg:mt-0 lg:text-item">
            <Clock className="hidden size-3.5 shrink-0 lg:block" aria-hidden />
            {hoursOf(sched)}
          </span>
          {HR_SECTION_ENABLED && (
            <>
              <span className="mt-1.5 flex gap-1 lg:mt-0 lg:gap-1.5" aria-hidden>
                {days.map((d) => (
                  <span
                    key={d.rest}
                    className={cn(
                      "grid size-[1.125rem] place-items-center rounded-[5px] text-[0.5625rem] font-bold lg:size-7 lg:rounded-[7px] lg:text-small",
                      d.rest === sched.weeklyRestDay
                        ? "bg-apricot-tint text-apricot-deep"
                        : "bg-sage-tint text-header-green",
                    )}
                  >
                    {d.narrow}
                  </span>
                ))}
              </span>
              <span className="hidden min-w-0 text-right text-item text-muted-ink lg:block">
                {t("shifts.restDayNamed", { day: restName })}
              </span>
            </>
          )}
        </span>
      </>
    );
    return (
      <li key={h.id} className="border-b border-neutral-tint last:border-b-0">
        {readOnly ? (
          <div className={rowGrid}>{body}</div>
        ) : (
          <button
            type="button"
            onClick={() => setEditingId(h.id)}
            aria-label={t("shifts.rowSummary", {
              name: h.name,
              hours: hoursOf(sched),
            })}
            className={`${rowGrid} min-h-11 w-full text-left outline-none transition-colors hover:bg-background active:bg-grey-chip/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green`}
          >
            {body}
            <ChevronRight className="size-4 shrink-0 text-faint" aria-hidden />
          </button>
        )}
      </li>
    );
  };

  const card = (items: Invite[]) => (
    <ul className="overflow-hidden rounded-card border border-neutral-tint bg-card shadow-soft">
      {items.map(row)}
    </ul>
  );

  return (
    <div className="space-y-3 pt-2.5 lg:space-y-4 lg:pt-0">
      <div className="flex items-center justify-between gap-3 px-1 lg:min-h-11">
        <h2 className="flex min-w-0 items-center gap-2 text-date-line font-bold leading-[1.1] tracking-[-0.02em] text-foreground">
          <span className="min-w-0 truncate">{t("shifts.shifts")}</span>
          <HelpTip
            title={t("shifts.shifts")}
            body={t("shifts.shiftsTip")}
            label={t("shifts.aboutShifts")}
          />
        </h2>
        {helpers.length > 0 && (
          <span className="shrink-0 whitespace-nowrap text-small text-muted-ink">
            {t("shifts.helpers", { count: helpers.length })}
          </span>
        )}
      </div>

      {warnings.length > 0 && (
        <AlertStrip>
          <div className="space-y-1.5">
            {warnings.map(({ key, team, day, names }) => (
              <div key={key}>
                <span className="font-semibold">
                  {team
                    ? t("shifts.noOneInTeamCovers", { team, day: WEEKLY_REST_DAY_NAMES[day] })
                    : t("shifts.noOneCovers", { day: WEEKLY_REST_DAY_NAMES[day] })}
                </span>{" "}
                :{" "}
                {names.length === 2
                  ? t("shifts.restBoth", { names: names.join(" & ") })
                  : t("shifts.restAll", { count: names.length })}
              </div>
            ))}
          </div>
        </AlertStrip>
      )}

      {helpers.length === 0 ? (
        <EmptyState
          className="lg:min-h-[26rem] lg:justify-center"
          icon={<Clock />}
          heading={richText(t("shifts.noMembersHeading"), {
            word: <span className="text-accent-word">{t("shifts.noMembersWord")}</span>,
          })}
          body={richText(t("shifts.noMembersBody"), {
            word: <span>{t("shifts.noMembersBodyWord")}</span>,
          })}
          action={
            onGoToPeople ? (
              <Button onClick={onGoToPeople}>{t("shifts.goToPeople")}</Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {staff.show && <StaffScopeBar api={staff} shown={shown.length} total={helpers.length} />}
          {groups
            ? groups.map((g) => (
                <section key={g.key} aria-label={g.title} className="space-y-1.5">
                  <h3 className="flex items-baseline gap-2 px-1 text-item font-semibold text-foreground">
                    {g.title}
                    <span className="text-small font-normal tabular-nums text-muted-ink">
                      {g.items.length}
                    </span>
                  </h3>
                  {card(g.items)}
                </section>
              ))
            : card(shown)}
          {HR_SECTION_ENABLED && (
            <div className="flex items-center gap-4 px-1 text-small text-muted-ink" aria-hidden>
              <span className="flex items-center gap-1.5">
                <span className="size-3.5 rounded-[4px] bg-sage-tint" />
                {t("shifts.legendWorking")}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="size-3.5 rounded-[4px] bg-apricot-tint" />
                {t("shifts.legendRest")}
              </span>
            </div>
          )}
        </>
      )}

      {editing && editingSchedule && (
        <ShiftEditor
          member={editing}
          schedule={editingSchedule}
          days={days}
          onSave={async (patch) => {
            await update(editing.id, patch);
            setEditingId(null);
          }}
          onClose={() => setEditingId(null)}
        />
      )}
    </div>
  );
}

/** A native time field in the drawn box: the active one gets the dark border. */
function TimeField({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
}) {
  return (
    <label className="block min-w-0 flex-1">
      <span className="mb-1.5 block text-body text-muted-ink">{label}</span>
      <span className="flex h-12 items-center rounded-button border-[1.5px] border-neutral-tint bg-background transition-colors duration-200 focus-within:border-header-green-deep focus-within:bg-card">
        <input
          type="time"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
          className="h-full w-full min-w-0 bg-transparent px-3 text-item font-bold text-foreground outline-none disabled:opacity-60"
        />
      </span>
    </label>
  );
}

/**
 * The shift editor sheet (hm-40): Cancel, Shift, Save; the member; work hours;
 * the rest day as seven buttons. The drawing's wheel picker is native time
 * fields here, which need no new dependency and give a wheel on phones.
 */
function ShiftEditor({
  member,
  schedule,
  days,
  onSave,
  onClose,
}: {
  member: Invite;
  schedule: HelperSchedule;
  days: { rest: number; narrow: string; long: string }[];
  onSave: (
    patch: Partial<
      Pick<HelperSchedule, "shiftStart" | "shiftEnd" | "weeklyRestDay" | "breakStart" | "breakEnd">
    >,
  ) => Promise<void>;
  onClose: () => void;
}) {
  const t = useT();
  const [shiftStart, setShiftStart] = useState(schedule.shiftStart);
  const [shiftEnd, setShiftEnd] = useState(schedule.shiftEnd);
  const [weeklyRestDay, setWeeklyRestDay] = useState(schedule.weeklyRestDay);
  const [breakStart, setBreakStart] = useState(schedule.breakStart ?? "");
  const [breakEnd, setBreakEnd] = useState(schedule.breakEnd ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restName = days.find((d) => d.rest === weeklyRestDay)?.long ?? "";

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSave({
        shiftStart,
        shiftEnd,
        weeklyRestDay,
        breakStart: breakStart || undefined,
        breakEnd: breakEnd || undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : currentT()("shifts.errSaveSchedule"));
    } finally {
      setSaving(false);
    }
  };

  const headerButton =
    "inline-flex h-11 min-w-11 items-center rounded-field px-1 text-item font-bold text-header-green outline-none transition-transform duration-200 active:scale-95 focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100";

  return (
    <BottomSheet
      open
      onOpenChange={(o) => {
        if (!o && !saving) onClose();
      }}
      title={t("shifts.editorTitle")}
      hideTitle
      sidePanel
    >
      {/* From lg the sheet body scrolls: this row (Cancel, title, Save) stays at its top. */}
      <div className="flex items-center justify-between gap-3 lg:sticky lg:-top-1 lg:z-10 lg:-mt-1 lg:bg-card lg:pb-1 lg:pt-1">
        <button type="button" onClick={onClose} disabled={saving} className={headerButton}>
          {t("shifts.cancel")}
        </button>
        <span aria-hidden className="text-card-title font-bold text-foreground">
          {t("shifts.editorTitle")}
        </span>
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className={`${headerButton} justify-end`}
        >
          {saving ? (
            <>
              <Loader2 className="mr-1 size-4 animate-spin motion-reduce:animate-none" />
              {t("shifts.saving")}
            </>
          ) : (
            t("shifts.save")
          )}
        </button>
      </div>

      <div className="mt-3 flex items-center gap-3 rounded-card bg-background px-3 py-3">
        <Avatar size="lg" initials={initialsOf(member.name)} colorKey={member.id} />
        <div className="min-w-0">
          <div className="break-words leading-tight">
            <span className="text-item font-bold text-foreground">{member.name}</span>{" "}
            <span className="text-item font-normal text-foreground">{member.station}</span>
          </div>
          {member.employment && (
            <div className="mt-0.5 text-body text-muted-ink">
              {member.employment === "live-in" ? t("people.liveIn") : t("people.liveOut")}
            </div>
          )}
        </div>
      </div>

      <h3 className="mt-5 text-item font-bold text-foreground">{t("shifts.workHours")}</h3>
      <div className="mt-3 flex items-end gap-2">
        <TimeField
          label={t("shifts.starts")}
          value={shiftStart}
          onChange={setShiftStart}
          disabled={saving}
        />
        <span aria-hidden className="mb-6 h-px w-2.5 shrink-0 bg-ring-track" />
        <TimeField
          label={t("shifts.ends")}
          value={shiftEnd}
          onChange={setShiftEnd}
          disabled={saving}
        />
      </div>

      {HR_SECTION_ENABLED && (
        <>
          <div className="mt-5 flex items-baseline justify-between gap-3">
            <h3 className="text-item font-bold text-foreground">{t("shifts.restDay")}</h3>
            <span className="text-body text-muted-ink">{restName}</span>
          </div>
          <div
            className="mt-3 grid grid-cols-7 gap-2"
            role="group"
            aria-label={t("shifts.restDay")}
          >
            {days.map((d) => {
              const on = d.rest === weeklyRestDay;
              return (
                <button
                  key={d.rest}
                  type="button"
                  aria-pressed={on}
                  aria-label={d.long}
                  disabled={saving}
                  onClick={() => setWeeklyRestDay(d.rest)}
                  className={cn(
                    "h-11 rounded-button border text-item font-bold outline-none transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-95 focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:opacity-60 motion-reduce:transition-none motion-reduce:active:scale-100",
                    on
                      ? "border-apricot bg-apricot-tint text-apricot-deep"
                      : "border-transparent bg-background text-muted-ink hover:bg-grey-chip",
                  )}
                >
                  {d.narrow}
                </button>
              );
            })}
          </div>
        </>
      )}

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Field label={t("shifts.breakStartOptional")}>
          <Input
            type="time"
            value={breakStart}
            onChange={(e) => setBreakStart(e.target.value)}
            disabled={saving}
          />
        </Field>
        <Field label={t("shifts.breakEndOptional")}>
          <Input
            type="time"
            value={breakEnd}
            onChange={(e) => setBreakEnd(e.target.value)}
            disabled={saving}
          />
        </Field>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-body text-rose-ink">
          {error}
        </p>
      )}
    </BottomSheet>
  );
}
