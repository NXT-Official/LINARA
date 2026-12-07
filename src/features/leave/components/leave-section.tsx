import { dateLocale } from "@/lib/i18n/date-locale";
import { currentT } from "@/lib/i18n/current-t";
import { CalendarDays, Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Avatar } from "@/components/shared/avatar";
import { EmptyState } from "@/components/shared/empty-state";
import { ListRow } from "@/components/shared/list-row";
import { StatusChip, type ChipStatus } from "@/components/shared/status-chip";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fmtHoursMinutes } from "@/features/ledger/ledger.utils";
import { CardHeading, SectionHeading } from "@/features/people/components/people-ui";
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
  invitedCount = 0,
  sideEnd,
}: {
  /**
   * What follows the tab on the page (the plan card, your account). One copy, in DOM
   * order after the list, so a phone reads it last; on desktop it takes the right
   * column under Leave rules.
   */
  sideEnd?: ReactNode;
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
  /** Members invited who have not accepted yet; they have no leave to show. */
  invitedCount?: number;
}) {
  const t = useT();
  const desktop = useIsDesktop();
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

  // Nothing to show is said, not left blank: leave belongs to members who
  // have joined, and invited ones have not.
  if (helpers.length === 0) {
    const waiting = invitedCount > 0;
    const emptyState = (
      <EmptyState
        icon={<CalendarDays />}
        tone={waiting ? "apricot" : "sage"}
        heading={richText(waiting ? t("leave.emptyPendingHeading") : t("leave.emptyNoneHeading"), {
          word: (
            <span className="text-accent-word">
              {waiting ? t("leave.emptyPendingWord") : t("leave.emptyNoneWord")}
            </span>
          ),
        })}
        body={
          waiting ? t("leave.emptyPendingBody", { count: invitedCount }) : t("leave.emptyNoneBody")
        }
        className={desktop ? "lg:rounded-[16px] lg:py-9" : undefined}
      />
    );
    // Desktop: the same two equal columns as Members; the empty message sits in the Leave card.
    if (desktop) {
      return (
        <div className="grid grid-cols-2 items-start gap-x-[22px]">
          <Card className="flex min-w-0 flex-col gap-2.5 p-5">
            <CardHeading title={t("leave.leave")} tip={t("leave.whatEachHelperHasLeft")} />
            {emptyState}
          </Card>
          {sideEnd && (
            <div data-testid="leave-side-end" className="flex min-w-0 flex-col gap-4">
              {sideEnd}
            </div>
          )}
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-2 lg:grid lg:grid-cols-12 lg:items-start lg:gap-x-6 lg:gap-y-4">
        <div className="min-w-0 lg:col-span-7">{emptyState}</div>
        {sideEnd && (
          <div
            data-testid="leave-side-end"
            className="flex min-w-0 flex-col gap-2 lg:col-span-5 lg:col-start-8 lg:row-start-1 lg:gap-4"
          >
            {sideEnd}
          </div>
        )}
      </div>
    );
  }

  const pendingCount = leave.filter((l) => l.status === "pending").length;

  // One member's balance, unpaid-leave divisor and recent leave. A card of its own on a phone;
  // on desktop the rows share the Leave card, so it brings none.
  const memberBody = (h: Helper) => {
    const b = balances[h.id];
    const hers = leave.filter((l) => l.helperId === h.id);
    return (
      <>
        <ListRow
          leading={<Avatar single initials={h.initials} colorKey={h.id} size="lg" />}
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
              {b ? t("leave.restOwedSuffix", { time: fmtHoursMinutes(b.restOwedMinutes) }) : ""}
            </>
          }
          trailing={
            canManage && (
              <Button size="sm" className="min-h-11" onClick={() => setRecordingFor(h)}>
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
            className="h-11 min-w-0 rounded-button border border-neutral-tint bg-background px-2 text-body text-foreground focus-visible:border-header-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:opacity-60"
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
          <ul className="mt-1">
            {hers.slice(0, SHOWN).map((l) => {
              const cancellable =
                canManage &&
                (l.status === "pending" || (l.status === "approved" && l.startDate > todayIso));
              return (
                <li key={l.id} className="border-t border-neutral-tint">
                  <ListRow
                    leading={<Avatar single initials={h.initials} colorKey={h.id} />}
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
      </>
    );
  };

  const record = recordingFor && (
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
  );

  // Desktop: the same two equal columns as Members, 22px apart. Left: the Leave card, the
  // members' balances inside it. Right: the Leave rules card, then your account.
  if (desktop) {
    return (
      <div className="grid grid-cols-2 items-start gap-x-[22px]">
        <Card className="flex min-w-0 flex-col gap-2.5 p-5">
          <CardHeading
            title={t("leave.leave")}
            tip={t("leave.whatEachHelperHasLeft")}
            action={
              <StatusChip status={pendingCount > 0 ? "onit" : "todo"}>
                {t("leave.waitingCount", { count: pendingCount })}
              </StatusChip>
            }
          />
          <div className="flex flex-col divide-y divide-neutral-tint">
            {helpers.map((h) => (
              <div key={h.id} className="py-3 first:pt-0 last:pb-0">
                {memberBody(h)}
              </div>
            ))}
          </div>
        </Card>
        <div className="flex min-w-0 flex-col gap-[22px]">
          {policy && (
            <Card className="flex flex-col gap-2.5 p-5">
              <CardHeading title={t("leave.leaveRules")} />
              <LeaveRules
                policy={policy}
                canChange={canManage}
                onChange={changePolicy}
                showTitle={false}
              />
            </Card>
          )}
          {sideEnd && (
            <div data-testid="leave-side-end" className="flex min-w-0 flex-col gap-4">
              {sideEnd}
            </div>
          )}
        </div>
        {record}
      </div>
    );
  }

  return (
    // Phone: heading, rules, then each member's card in one stack. lg: the rules sit in the
    // side column beside the heading and the members' cards.
    <div className="flex flex-col gap-2 lg:grid lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-6 lg:gap-y-4">
      <SectionHeading
        className="lg:col-span-7 lg:col-start-1 lg:row-start-1"
        title={t("leave.leave")}
        sub={t("leave.whatEachHelperHasLeft")}
        action={
          <StatusChip status={pendingCount > 0 ? "onit" : "todo"}>
            {t("leave.waitingCount", { count: pendingCount })}
          </StatusChip>
        }
      />

      {/* Desktop: "Leave rules" is a heading above its card, like "Leave" on the left, and
          both heading rows share grid row 1, so the two columns' first cards start together. */}
      {policy && desktop && (
        <SectionHeading
          className="lg:col-span-5 lg:col-start-8 lg:row-start-1"
          title={t("leave.leaveRules")}
        />
      )}
      {policy && (
        <Card className="lg:col-span-5 lg:col-start-8 lg:row-start-2">
          <LeaveRules
            policy={policy}
            canChange={canManage}
            onChange={changePolicy}
            showTitle={!desktop}
          />
        </Card>
      )}

      <div className="flex min-w-0 flex-col gap-2 lg:col-span-7 lg:col-start-1 lg:row-span-2 lg:row-start-2 lg:gap-4">
        {helpers.map((h) => (
          <Card key={h.id}>{memberBody(h)}</Card>
        ))}
      </div>

      {sideEnd && (
        <div
          data-testid="leave-side-end"
          className={`flex min-w-0 flex-col gap-2 lg:col-span-5 lg:col-start-8 lg:gap-4 ${policy ? "lg:row-start-3" : "lg:row-start-2"}`}
        >
          {sideEnd}
        </div>
      )}

      {record}
    </div>
  );
}
