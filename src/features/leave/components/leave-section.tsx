import { dateLocale } from "@/lib/i18n/date-locale";
import { currentT } from "@/lib/i18n/current-t";
import { Plus } from "lucide-react";
import { useEffect, useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { HelpTip } from "@/components/shared/help-tip";
import { ListRow, ListRows } from "@/components/shared/list-row";
import { StatusChip, type ChipStatus } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { fmtHoursMinutes } from "@/features/ledger/ledger.utils";
import type { Helper } from "@/features/people/people.types";
import type { RecordLeaveInput } from "@/features/shifts/hooks/use-time-off";
import { parseISODate } from "@/lib/time";

import { getLeaveBalancesFn, getLeavePolicyFn, setLeavePolicyFn } from "../leave.actions";
import {
  LEAVE_KIND_LABEL,
  LEAVE_REASON_LABEL,
  LEAVE_STATUS_LABEL,
  PAY_DAYS_OPTIONS,
  silHint,
} from "../leave.constants";
import type { LeaveBalance, LeavePolicy, LeaveRequest } from "../leave.types";
import { LeaveRules } from "./leave-rules";
import { RecordLeaveModal } from "./record-leave-modal";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const SHOWN = 5;

const LEAVE_CHIP: Record<LeaveRequest["status"], ChipStatus> = {
  pending: "onit",
  approved: "done",
  declined: "onhold",
  cancelled: "todo",
};

const shortDate = (iso: string) =>
  parseISODate(iso).toLocaleDateString(dateLocale(), { month: "short", day: "numeric" });
const dates = (l: LeaveRequest) =>
  l.startDate === l.endDate
    ? shortDate(l.startDate)
    : `${shortDate(l.startDate)} – ${shortDate(l.endDate)}`;
const longDate = (iso: string) =>
  parseISODate(iso).toLocaleDateString(dateLocale(), {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

/** Why SIL can't be recorded for her now, or null when it can (or isn't known yet). */
const silUnavailable = (b: LeaveBalance | undefined): string | null =>
  !b || b.silDays > 0
    ? null
    : b.silYearEnd
      ? currentT()("leave.noneLeft")
      : b.silEligibleFrom
        ? currentT()("leave.startsOn", { date: longDate(b.silEligibleFrom) })
        : currentT()("leave.startsAfterYear");

/**
 * Leave on People: per helper, what she has left (service incentive leave
 * this service year, rest owed for days off in kind), her recent leave with
 * anything she disputed, the unpaid-leave divisor, and Record leave for when
 * she calls in sick. Asking for leave happens in her app; deciding it, on the
 * Pass under Needs you.
 */
export function LeaveSection({
  helpers,
  leave,
  token,
  todayIso,
  canManage,
  payDaysFor,
  onSetPayDays,
  onRecord,
  onCancel,
}: {
  /** Current helpers. */
  helpers: Helper[];
  leave: LeaveRequest[];
  token: string | null;
  todayIso: string;
  /** Primary and co-managers; remote admins only look. */
  canManage: boolean;
  payDaysFor: (helperId: string) => number;
  onSetPayDays: (helperId: string, days: 365 | 313 | 261) => void;
  onRecord: (input: RecordLeaveInput) => Promise<boolean>;
  onCancel: (id: string) => void;
}) {
  const t = useT();
  const [balances, setBalances] = useState<Record<string, LeaveBalance>>({});
  const [recordingFor, setRecordingFor] = useState<Helper | null>(null);
  // null until loaded, and stays null before add-leave-policy.sql is applied.
  const [policy, setPolicy] = useState<LeavePolicy | null>(null);
  const helperKey = helpers.map((h) => h.id).join(",");

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getLeavePolicyFn({ data: { token } })
      .then((p) => !cancelled && setPolicy(p))
      .catch((err) => console.error("[LeaveSection] Failed to load leave rules:", err));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const changePolicy = async (next: LeavePolicy) => {
    if (!token) return;
    setPolicy(await setLeavePolicyFn({ data: { token, policy: next } }));
  };

  // Refetched whenever the leave list changes: an approval or a cancel moves them.
  useEffect(() => {
    if (!token || !helperKey) return;
    let cancelled = false;
    getLeaveBalancesFn({ data: { token, helperIds: helperKey.split(",") } })
      .then((rows) => {
        if (!cancelled) setBalances(Object.fromEntries(rows.map((b) => [b.helperId, b])));
      })
      .catch((err) => console.error("[LeaveSection] Failed to load balances:", err));
    return () => {
      cancelled = true;
    };
  }, [token, helperKey, leave, policy]);

  if (helpers.length === 0) return null;

  const pendingCount = leave.filter((l) => l.status === "pending").length;

  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <CardTitle className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate">{t("leave.leave")}</span>
          <HelpTip
            title={t("leave.leave")}
            body={t("leave.whatEachHelperHasLeft")}
            label={t("leave.aboutLeave")}
          />
        </CardTitle>
        <StatusChip status={pendingCount > 0 ? "onit" : "todo"}>
          {t("leave.waitingCount", { count: pendingCount })}
        </StatusChip>
      </div>

      {policy && (
        <div className="mt-3">
          <LeaveRules policy={policy} canChange={canManage} onChange={changePolicy} />
        </div>
      )}

      <ListRows className="mt-2">
        {helpers.map((h) => {
          const b = balances[h.id];
          const hers = leave.filter((l) => l.helperId === h.id);
          return (
            <div key={h.id} className="py-1">
              <ListRow
                leading={<Avatar initials={h.initials} colorKey={h.id} />}
                title={h.name}
                meta={
                  <>
                    {!b
                      ? t("leave.loading")
                      : b.silYearEnd
                        ? t("leave.silDaysLeftUntil", {
                            days: b.silDays,
                            total: policy?.silDaysPerYear ?? 5,
                            date: shortDate(b.silYearEnd),
                          })
                        : b.silEligibleFrom
                          ? t("leave.silStartsOn", { date: longDate(b.silEligibleFrom) })
                          : t("leave.silStartsAfterYear")}
                    {b
                      ? t("leave.restOwedSuffix", { time: fmtHoursMinutes(b.restOwedMinutes) })
                      : ""}
                  </>
                }
                trailing={
                  canManage && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="min-h-11"
                      onClick={() => setRecordingFor(h)}
                    >
                      <Plus /> {t("leave.recordLeave")}
                    </Button>
                  )
                }
              />

              <label className="flex min-h-11 flex-wrap items-center gap-2 text-small text-muted-ink">
                {t("leave.unpaidLeaveCounts")}
                <select
                  value={payDaysFor(h.id)}
                  disabled={!canManage}
                  onChange={(e) => onSetPayDays(h.id, Number(e.target.value) as 365 | 313 | 261)}
                  className="h-11 min-w-0 rounded-field border-[1.5px] border-neutral-tint bg-white px-2 text-body text-foreground focus-visible:border-header-green focus-visible:outline-none disabled:opacity-60"
                >
                  {PAY_DAYS_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <span>{richText(t("leave.aDayIsMonthlyPay"), { value: payDaysFor(h.id) })}</span>
              </label>

              {hers.length > 0 && (
                <ul>
                  {hers.slice(0, SHOWN).map((l) => {
                    const cancellable =
                      canManage &&
                      (l.status === "pending" ||
                        (l.status === "approved" && l.startDate > todayIso));
                    return (
                      <li key={l.id} className="border-t border-neutral-tint">
                        <ListRow
                          leading={<Avatar initials={h.initials} colorKey={h.id} />}
                          title={LEAVE_KIND_LABEL[l.kind]}
                          meta={`${dates(l)} · ${t("leave.daysCount", { count: l.days })} · ${LEAVE_REASON_LABEL[l.reason]}`}
                          trailing={
                            <span className="flex items-center gap-1">
                              <StatusChip status={LEAVE_CHIP[l.status]}>
                                {LEAVE_STATUS_LABEL[l.status]}
                              </StatusChip>
                              {cancellable && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="min-h-11"
                                  onClick={() => onCancel(l.id)}
                                >
                                  {t("leave.cancel")}
                                </Button>
                              )}
                            </span>
                          }
                        />
                        {l.helperAck === "disputed" && (
                          <p className="pb-2 pl-10 text-body font-semibold text-rose-ink">
                            {l.helperAckNote
                              ? t("leave.disputesThisWithNote", {
                                  short: h.short,
                                  note: l.helperAckNote,
                                })
                              : t("leave.disputesThis", { short: h.short })}
                          </p>
                        )}
                        {l.helperAck === "pending" && (
                          <p className="pb-2 pl-10 text-small text-muted-ink">
                            {richText(t("leave.waitingForToConfirm"), { short: h.short })}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </ListRows>

      {recordingFor && (
        <RecordLeaveModal
          helperName={recordingFor.short}
          helperId={recordingFor.id}
          token={token}
          defaultDate={todayIso}
          silUnavailable={silUnavailable(balances[recordingFor.id])}
          onClose={() => setRecordingFor(null)}
          onRecord={onRecord}
          silHintText={silHint(policy)}
        />
      )}
    </Card>
  );
}
