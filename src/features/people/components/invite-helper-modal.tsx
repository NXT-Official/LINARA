import { currentT } from "@/lib/i18n/current-t";
import { Loader2 } from "lucide-react";
import { useRef, useState } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Field } from "@/components/shared/field";
import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { TeamLabelFields } from "@/features/teams/components/team-label-fields";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { householdNow, toISODate, weekdayFullName } from "@/lib/time";

import type { Employment, Invite, Station } from "../people.types";
import { REGIONAL_MINIMUM_WAGE, WEEKLY_REST_DAY_NAMES } from "../people.constants";
import { wageAmount, wageProblem } from "../wage-input";
import { LegalContributionSplitCard } from "./legal-contribution-split-card";
import { SELECT_CLASS, SheetHeader } from "./people-ui";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { SHIFT_SECTION_ENABLED } from "@/lib/shift-section";

type PaydayInterval = "semi_monthly" | "monthly";

export function InviteHelperModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (
    data: Omit<Invite, "id" | "code" | "createdAt" | "createdBy" | "status" | "flags" | "shift"> & {
      paydayInterval: PaydayInterval;
      labelIds?: string[];
    },
  ) => Promise<void>;
}) {
  const t = useT();
  const [name, setName] = useState("");
  // The household's own stations (add-household-stations.sql), first one picked.
  const { stations } = useAppStores();
  const [station, setStation] = useState<Station>(() => stations.names[0] ?? "House");
  const [employment, setEmployment] = useState<Employment>("live-in");
  // Not asked for while shifts are hidden: saved as these, and counted nowhere.
  const [shiftStart, setShiftStart] = useState("06:00");
  const [shiftEnd, setShiftEnd] = useState("19:00");
  const [restDay, setRestDay] = useState<(typeof WEEKLY_REST_DAY_NAMES)[number]>("Sunday");
  const [paydayInterval, setPaydayInterval] = useState<PaydayInterval>("semi_monthly");
  // Empty, not a sample figure: a wage is the household's to state, and a
  // pre-filled one gets accepted unread.
  const [wage, setWage] = useState("");
  const [phone, setPhone] = useState("");
  const [startedOn, setStartedOn] = useState(() => toISODate(householdNow()));
  const [teamId, setTeamId] = useState<string | null>(null);
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wageIssue = wageProblem(wage);
  // With HR hidden no wage is asked for, and 0 is saved: "not stated".
  const wageNum = HR_SECTION_ENABLED ? wageAmount(wage) : 0;
  const canSubmit = !!name.trim() && (!HR_SECTION_ENABLED || (wageNum > 0 && !wageIssue));

  // A ref as well as `submitting`: Enter and a click can land before a render.
  const inFlight = useRef(false);

  const submit = async () => {
    if (!canSubmit || inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        name: name.trim(),
        station,
        employment,
        shiftStart,
        shiftEnd,
        restDay,
        paydayInterval,
        wagePHP: wageNum,
        phone: phone.trim(),
        startedOn,
        teamId,
        labelIds,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : currentT()("people.errCreateInvite"));
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    // scroll="inner": this form lays out header / scrolling body / footer
    // itself, so "Generate invite code" stays pinned however long it gets.
    <Modal onClose={onClose} scroll="inner">
      <SheetHeader
        title={t("people.inviteAHelper")}
        intro={t("people.youReEnteringTheHousehold")}
        onClose={onClose}
      />
      {/* min-h-0 is load-bearing: a flex child defaults to min-height:auto,
            which refuses to shrink below its content and would defeat the cap
            above no matter what overflow says. The negative margin lets the
            scrollbar sit in the panel's padding instead of insetting the
            fields. */}
      <form
        noValidate
        className="flex min-h-0 flex-1 flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (!submitting) void submit();
        }}
      >
        <div className="-mr-1 mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto px-0.5 pb-0.5 pr-1">
          <Field label={t("people.fullName")}>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("people.eGMaritesSantos")}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("people.stationRole")}>
              <select
                value={station}
                onChange={(e) => setStation(e.target.value)}
                className={SELECT_CLASS}
              >
                {stations.names.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={HR_SECTION_ENABLED ? t("people.employment") : t("people.lives")}>
              <select
                value={employment}
                onChange={(e) => setEmployment(e.target.value as Employment)}
                className={SELECT_CLASS}
              >
                <option value="live-in">{t("people.liveIn")}</option>
                <option value="live-out">{t("people.liveOut")}</option>
              </select>
            </Field>
          </div>
          <TeamLabelFields
            teamId={teamId}
            onTeam={setTeamId}
            labelIds={labelIds}
            onLabels={setLabelIds}
          />
          {SHIFT_SECTION_ENABLED && (
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("people.shiftStart")}>
                <Input
                  type="time"
                  value={shiftStart}
                  onChange={(e) => setShiftStart(e.target.value)}
                />
              </Field>
              <Field label={t("people.shiftEnd")}>
                <Input type="time" value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} />
              </Field>
            </div>
          )}
          {HR_SECTION_ENABLED && (
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("people.restDay")}>
                <select
                  value={restDay}
                  onChange={(e) =>
                    setRestDay(e.target.value as (typeof WEEKLY_REST_DAY_NAMES)[number])
                  }
                  className={SELECT_CLASS}
                >
                  {WEEKLY_REST_DAY_NAMES.map((day) => (
                    <option key={day} value={day}>
                      {weekdayFullName(day)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label={t("people.monthlyWage")}
                error={
                  wageIssue === "negative"
                    ? t("people.wageNegative")
                    : wageIssue === "digits"
                      ? t("people.wageDigitsOnly")
                      : wageIssue === "zero"
                        ? t("people.wageZero")
                        : wageIssue === "huge"
                          ? t("people.wageTooHigh")
                          : null
                }
              >
                <Input
                  inputMode="numeric"
                  value={wage}
                  onChange={(e) => setWage(e.target.value)}
                  aria-invalid={!!wageIssue}
                  className="tabular-nums"
                />
              </Field>
            </div>
          )}
          {HR_SECTION_ENABLED && (
            <>
              <Field label={t("people.firstDayOfWork")}>
                <Input
                  type="date"
                  value={startedOn}
                  onChange={(e) => e.target.value && setStartedOn(e.target.value)}
                />
                <span className="mt-1 block text-small font-normal text-muted-ink">
                  {t("people.theirRealFirstDayEven")}
                </span>
              </Field>
              <Field label={t("people.paydayInterval")}>
                <select
                  value={paydayInterval}
                  onChange={(e) => setPaydayInterval(e.target.value as PaydayInterval)}
                  className={SELECT_CLASS}
                >
                  <option value="semi_monthly">{t("people.semiMonthly")}</option>
                  <option value="monthly">{t("people.monthly")}</option>
                </select>
              </Field>
            </>
          )}

          {wageNum > 0 && wageNum < REGIONAL_MINIMUM_WAGE && (
            <AlertStrip tone="rose">
              {richText(t("people.angSweldongAyMababaSa"), {
                span: (
                  <span className="mb-0.5 block font-semibold">
                    {t("people.batasKasambahayComplianceWarning")}
                  </span>
                ),
                value: wageNum.toLocaleString(),
                span2: (
                  <span className="font-semibold tabular-nums">
                    ₱{REGIONAL_MINIMUM_WAGE.toLocaleString()}
                  </span>
                ),
              })}
            </AlertStrip>
          )}

          {wageNum > 0 && <LegalContributionSplitCard wagePHP={wageNum} />}
          <Field label={t("people.contactNumber")}>
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t("people.eG09175551234")}
            />
          </Field>

          {error && <AlertStrip tone="rose">{error}</AlertStrip>}
        </div>
        {/* Outside the scroll area on purpose: "Send invite" stays put and
            reachable however long the form gets. */}
        <div className="mt-5 flex shrink-0 items-center justify-end gap-2 border-t border-neutral-tint pt-4">
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            {t("people.cancel")}
          </Button>
          <Button type="submit" disabled={!canSubmit || submitting}>
            {submitting ? (
              <>
                <Loader2 className="animate-spin motion-reduce:animate-none" />{" "}
                {t("people.generating")}
              </>
            ) : (
              t("people.generateInviteCode")
            )}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
