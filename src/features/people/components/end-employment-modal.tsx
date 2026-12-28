import { dateLocale } from "@/lib/i18n/date-locale";
import { currentT } from "@/lib/i18n/current-t";
import { AlertCircle, Info, Loader2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Field } from "@/components/shared/field";
import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HelperPicker } from "@/features/teams/components/helper-picker";
import { fmtPeso } from "@/features/groceries/grocery.utils";
import { fmtHoursMinutes } from "@/features/ledger/ledger.utils";
import {
  netPayForCutoff,
  payComponentsForCutoff,
  thirteenthMonthEstimate,
  workedShareOfCutoff,
} from "@/features/pay/net-pay";
import { formatCutoffRange } from "@/features/pay/pay.utils";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { PAY_HR_ENABLED } from "@/lib/pay-hr";
import { householdNow, toISODate } from "@/lib/time";

import { employmentEndPreviewFn, type EmploymentEndPreview } from "../people.actions";
import type { Helper } from "../people.types";
import { SheetHeader } from "./people-ui";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const daysInclusive = (start: string, end: string) =>
  Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;

const longDay = (ymd: string) =>
  new Date(`${ymd}T00:00:00`).toLocaleDateString(dateLocale(), {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

function problemText(p: EmploymentEndPreview): string | null {
  switch (p.problem) {
    case "future":
      return currentT()("people.endPickToday");
    case "before_start":
      return currentT()("people.endBeforeFirst", { day: longDay(p.startedOn) });
    case "already_paid_past":
      // Paid ahead: no day is valid yet, since a last day can't be in the future.
      return p.latestPaidCutoffEnd && p.latestPaidCutoffEnd > p.today
        ? currentT()("people.endPaidThroughEnd", { day: longDay(p.latestPaidCutoffEnd) })
        : currentT()("people.endPaidThrough", { day: longDay(p.latestPaidCutoffEnd ?? p.today) });
    case "not_active":
      return currentT()("people.endNotEmployed");
    default:
      return null;
  }
}

/**
 * Ending an employment (KNOWN_GAPS.md O4). Everything it will do is shown
 * before the button is pressed, from employment_end_preview: the final pay for
 * the days worked in her last cutoff, and the things Linara can't settle for
 * the household (an unpaid earlier cutoff, 13th-month pay, rest owed), so
 * none of them is discovered after she has gone.
 */
export function EndEmploymentModal({
  helper,
  otherHelpers,
  token,
  initialLastDay,
  onClose,
  onConfirm,
}: {
  helper: Helper;
  /** The last day she gave notice for, if she did. */
  initialLastDay?: string;
  /** Active helpers her open tasks could move to. */
  otherHelpers: Helper[];
  token: string;
  onClose: () => void;
  onConfirm: (lastDay: string, reassignTo: string | null) => Promise<void>;
}) {
  const t = useT();
  const [lastDay, setLastDay] = useState(() => initialLastDay ?? toISODate(householdNow()));
  // Until a day is picked, the form may move its default to the first valid one.
  const dayPicked = useRef(Boolean(initialLastDay));
  const [reassignTo, setReassignTo] = useState<string>(otherHelpers[0]?.id ?? "");
  const [preview, setPreview] = useState<EmploymentEndPreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    employmentEndPreviewFn({ data: { token, helperId: helper.id, lastDay } })
      .then((p) => {
        if (cancelled) return;
        // The device can be a day ahead of the household; its "today" wins.
        if (p.problem === "future" && lastDay === toISODate(householdNow())) {
          setLastDay(p.today);
          return;
        }
        // Today's default would end it inside a cutoff already paid: open on
        // the paid-through day instead, when that day has come.
        if (
          !dayPicked.current &&
          p.problem === "already_paid_past" &&
          p.latestPaidCutoffEnd &&
          p.latestPaidCutoffEnd <= p.today &&
          p.latestPaidCutoffEnd !== lastDay
        ) {
          setLastDay(p.latestPaidCutoffEnd);
          return;
        }
        setPreview(p);
      })
      .catch((err) => {
        if (!cancelled)
          setLoadError(err instanceof Error ? err.message : currentT()("people.errLoadThis"));
      });
    return () => {
      cancelled = true;
    };
  }, [token, helper.id, lastDay]);

  const current = preview && preview.finalCutoffEnd === lastDay ? preview : null;
  const blocked = current ? problemText(current) : null;

  const share = current
    ? workedShareOfCutoff(
        current.finalCutoffStart,
        current.finalCutoffEnd,
        current.fullCutoffStart,
        current.fullCutoffEnd,
      )
    : 1;
  // The final cutoff's own wage, which a raise set for later doesn't change.
  const rate = current?.monthlyRate ?? helper.monthlyRate;
  const components = payComponentsForCutoff(rate, helper.paydayInterval, share);
  const finalNet = current
    ? netPayForCutoff(
        rate,
        helper.paydayInterval,
        current.unsettledValeTotal,
        share,
        current.unpaidLeaveDeduction,
      )
    : 0;
  const daysWorked = current ? daysInclusive(current.finalCutoffStart, current.finalCutoffEnd) : 0;
  const thirteenth = current
    ? thirteenthMonthEstimate(
        current.basePaidThisYear +
          (current.finalCutoffPaid ? 0 : components.basePay - current.unpaidLeaveDeduction),
      )
    : 0;

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm(lastDay, current && current.openTasks > 0 && reassignTo ? reassignTo : null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : currentT()("people.errEndShort"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose} size="lg">
      <SheetHeader
        title={t("people.endEmploymentTitle", { name: helper.short })}
        intro={t("people.recordStays", { name: helper.short })}
        onClose={onClose}
      />

      <div className="mt-4 space-y-4">
        <Field label={t("people.lastWorkingDay")}>
          <Input
            type="date"
            value={lastDay}
            max={preview?.today}
            onChange={(e) => {
              if (!e.target.value) return;
              dayPicked.current = true;
              setLastDay(e.target.value);
            }}
          />
        </Field>

        {loadError && <AlertStrip tone="rose">{loadError}</AlertStrip>}

        {!current && !loadError && (
          <p className="flex items-center gap-2 text-small text-muted-ink">
            <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />{" "}
            {t("people.checkingPayAndTasks")}
          </p>
        )}

        {current && blocked && <AlertStrip tone="rose">{blocked}</AlertStrip>}

        {current && !blocked && (
          <>
            {current.openTasks > 0 && (
              <Field label={t("people.openTasksCount", { count: current.openTasks })}>
                <HelperPicker
                  helpers={otherHelpers}
                  value={reassignTo}
                  onChange={setReassignTo}
                  ariaLabel={currentT()("people.openTasks")}
                  after={[{ value: "", label: currentT()("people.removeFromBoard") }]}
                  describe={(h) =>
                    currentT()("people.moveTo", { name: h.name, station: h.station })
                  }
                />
                <span className="mt-1 block text-small font-normal text-muted-ink">
                  {t("people.finishedTasksStayOnThe")}
                </span>
              </Field>
            )}

            {PAY_HR_ENABLED && (
              <div className="rounded-field bg-background p-3">
                <h4 className="text-item font-semibold text-foreground">{t("people.finalPay")}</h4>
                {current.finalCutoffPaid ? (
                  <p className="mt-1 text-body text-muted-ink">
                    {t("people.alreadyPaidFor", {
                      range: formatCutoffRange(current.finalCutoffStart, current.finalCutoffEnd),
                    })}
                  </p>
                ) : (
                  <>
                    <p className="mt-1 text-body text-foreground">
                      {richText(
                        t("people.finalForRange", {
                          range: formatCutoffRange(
                            current.finalCutoffStart,
                            current.finalCutoffEnd,
                          ),
                        }),
                        {
                          amount: (
                            <span className="font-bold tabular-nums">{fmtPeso(finalNet)}</span>
                          ),
                        },
                      )}
                      {share < 1 ? t("people.daysWorkedOfCutoff", { days: daysWorked }) : ""}
                    </p>
                    <p className="mt-0.5 text-small text-muted-ink">
                      {t("people.finalBreakdown", {
                        basic: fmtPeso(components.basePay),
                        contributions: fmtPeso(components.statutoryEmployeeShare),
                        vale:
                          current.unsettledValeTotal > 0
                            ? t("people.breakdownVale", {
                                amount: fmtPeso(current.unsettledValeTotal),
                              })
                            : "",
                        leave:
                          current.unpaidLeaveDeduction > 0
                            ? t("people.breakdownLeave", {
                                amount: fmtPeso(current.unpaidLeaveDeduction),
                                count: current.unpaidLeaveDays,
                              })
                            : "",
                      })}
                    </p>
                  </>
                )}
              </div>
            )}

            <ul className="space-y-2 text-body text-foreground">
              {PAY_HR_ENABLED && current.unpaidPeriods > 0 && (
                <Note tone="warn">
                  {t("people.earlierUnpaid", { count: current.unpaidPeriods })}
                </Note>
              )}
              {PAY_HR_ENABLED && thirteenth > 0 && (
                <Note tone="warn">
                  {richText(t("people.thirteenthAbout"), {
                    amount: <strong>{fmtPeso(thirteenth)}</strong>,
                  })}
                </Note>
              )}
              {HR_SECTION_ENABLED && current.restOwedMinutes > 0 && (
                <Note tone="warn">
                  {richText(t("people.restOwedSettle", { name: helper.short }), {
                    time: <strong>{fmtHoursMinutes(current.restOwedMinutes)}</strong>,
                  })}
                </Note>
              )}
              {HR_SECTION_ENABLED && current.pendingVales > 0 && (
                <Note>{t("people.pendingValesDeclined", { count: current.pendingVales })}</Note>
              )}
              {HR_SECTION_ENABLED && current.pendingRestOff + current.futureRestOff > 0 && (
                <Note>
                  {t("people.restOffClosed", {
                    count: current.pendingRestOff + current.futureRestOff,
                  })}
                </Note>
              )}
              <Note>{t("people.appLosesBoard", { name: helper.short })}</Note>
            </ul>
          </>
        )}

        {error && <AlertStrip tone="rose">{error}</AlertStrip>}
      </div>

      <div className="mt-5 flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
          {t("people.cancel")}
        </Button>
        <Button
          type="button"
          variant="destructive"
          onClick={submit}
          disabled={submitting || !current || Boolean(blocked)}
        >
          {submitting ? (
            <>
              <Loader2 className="animate-spin motion-reduce:animate-none" /> {t("people.ending")}
            </>
          ) : (
            t("people.endEmployment")
          )}
        </Button>
      </div>
    </Modal>
  );
}

function Note({ children, tone }: { children: ReactNode; tone?: "warn" }) {
  return (
    <li className="flex items-start gap-2">
      {tone === "warn" ? (
        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-apricot-deep" aria-hidden />
      ) : (
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-ink" aria-hidden />
      )}
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}
