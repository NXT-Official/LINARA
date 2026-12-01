import { currentT } from "@/lib/i18n/current-t";
import { Loader2 } from "lucide-react";
import { useMemo, useState } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Avatar } from "@/components/shared/avatar";
import { HelpTip } from "@/components/shared/help-tip";
import { ListRow, ListRows } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/shared/field";
import { Input } from "@/components/ui/input";
import { WEEKLY_REST_DAY_NAMES } from "@/features/people/people.constants";
import type { Invite } from "@/features/people/people.types";
import { initialsOf } from "@/features/people/people.utils";
import { StaffScopeBar } from "@/features/teams/components/staff-scope-bar";
import { useStaffScope } from "@/features/teams/hooks/use-staff-scope";
import { useTeamView } from "@/features/teams/hooks/use-team-view";
import { groupByTeam } from "@/features/teams/teams.utils";

import type { ScheduleStore } from "../hooks/use-schedules";
import type { HelperSchedule } from "../shift.types";
import { summarizeSchedule, uncoveredRestDay } from "../shift.utils";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/** One shift window + one rest day per helper, matching helper_profiles. */
export function ShiftsSection({
  schedules,
  helpers,
  readOnly = false,
}: {
  schedules: ScheduleStore;
  helpers: Invite[];
  readOnly?: boolean;
}) {
  const t = useT();
  const { byHelper, update } = schedules;
  const [editingId, setEditingId] = useState<string | null>(null);
  const { teams } = useTeamView();
  const staff = useStaffScope();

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

  const row = (h: Invite) => {
    const sched = byHelper[h.id];
    if (!sched) return null;
    const isEditing = editingId === h.id;
    return (
      <div key={h.id}>
        <ListRow
          leading={<Avatar initials={initialsOf(h.name)} colorKey={h.id} />}
          title={h.name}
          meta={richText(t("shifts.rest"), {
            station: h.station,
            value: summarizeSchedule(sched),
            value2: WEEKLY_REST_DAY_NAMES[sched.weeklyRestDay],
          })}
          trailing={
            !readOnly && (
              <Button
                variant="outline"
                size="sm"
                className="min-h-11"
                aria-expanded={isEditing}
                onClick={() => setEditingId(isEditing ? null : h.id)}
              >
                {isEditing ? t("shifts.close") : t("shifts.edit")}
              </Button>
            )
          }
        />
        {isEditing && (
          <ScheduleEditor
            schedule={sched}
            onSave={async (patch) => {
              await update(h.id, patch);
              setEditingId(null);
            }}
            onCancel={() => setEditingId(null)}
          />
        )}
      </div>
    );
  };

  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <CardTitle className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate">{t("shifts.shifts")}</span>
          <HelpTip
            title={t("shifts.shifts")}
            body={t("shifts.oneShiftWindowAndRest")}
            label={t("shifts.aboutShifts")}
          />
        </CardTitle>
        <span className="shrink-0 whitespace-nowrap text-small text-muted-ink">
          {richText(t("shifts.helpers"), { el1: "", length: helpers.length })}
        </span>
      </div>

      {warnings.length > 0 && (
        <AlertStrip className="mt-3">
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

      {staff.show && (
        <div className="mt-3">
          <StaffScopeBar api={staff} shown={shown.length} total={helpers.length} />
        </div>
      )}
      <div className="mt-2">
        {groups ? (
          groups.map((g) => (
            <div key={g.key} className="mb-3 last:mb-0">
              <h3 className="flex items-baseline gap-2 text-item font-semibold text-foreground">
                {g.title}
                <span className="text-small font-normal text-muted-ink tabular-nums">
                  {g.items.length}
                </span>
              </h3>
              <ListRows>{g.items.map(row)}</ListRows>
            </div>
          ))
        ) : (
          <ListRows>{shown.map(row)}</ListRows>
        )}
      </div>
      {helpers.length === 0 && (
        <p className="text-body text-muted-ink">{t("shifts.noActiveHelpersYet")}</p>
      )}
    </Card>
  );
}

function ScheduleEditor({
  schedule,
  onSave,
  onCancel,
}: {
  schedule: HelperSchedule;
  onSave: (
    patch: Partial<
      Pick<HelperSchedule, "shiftStart" | "shiftEnd" | "weeklyRestDay" | "breakStart" | "breakEnd">
    >,
  ) => Promise<void>;
  onCancel: () => void;
}) {
  const t = useT();
  const [shiftStart, setShiftStart] = useState(schedule.shiftStart);
  const [shiftEnd, setShiftEnd] = useState(schedule.shiftEnd);
  const [weeklyRestDay, setWeeklyRestDay] = useState(schedule.weeklyRestDay);
  const [breakStart, setBreakStart] = useState(schedule.breakStart ?? "");
  const [breakEnd, setBreakEnd] = useState(schedule.breakEnd ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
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

  return (
    <div className="space-y-2.5 pb-3 pt-1">
      <div className="grid grid-cols-2 gap-2">
        <Field label={t("shifts.shiftStart")}>
          <Input
            type="time"
            value={shiftStart}
            onChange={(e) => setShiftStart(e.target.value)}
            disabled={saving}
          />
        </Field>
        <Field label={t("shifts.shiftEnd")}>
          <Input
            type="time"
            value={shiftEnd}
            onChange={(e) => setShiftEnd(e.target.value)}
            disabled={saving}
          />
        </Field>
      </div>
      <Field label={t("shifts.restDay")}>
        <select
          value={weeklyRestDay}
          onChange={(e) => setWeeklyRestDay(Number(e.target.value))}
          disabled={saving}
          className="h-11 w-full rounded-field border-[1.5px] border-neutral-tint bg-white px-3 text-item text-foreground focus-visible:border-header-green focus-visible:outline-none disabled:opacity-60"
        >
          {WEEKLY_REST_DAY_NAMES.map((name, idx) => (
            <option key={name} value={idx}>
              {name}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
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
        <p role="alert" className="text-body text-rose-ink">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        <Button variant="outline" onClick={onCancel} disabled={saving}>
          {t("shifts.cancel")}
        </Button>
        <Button onClick={save} disabled={saving}>
          {saving ? (
            <>
              <Loader2 className="animate-spin motion-reduce:animate-none" /> {t("shifts.saving")}
            </>
          ) : (
            t("shifts.save")
          )}
        </Button>
      </div>
    </div>
  );
}
