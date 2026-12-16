import type { MessageKey } from "@/lib/i18n/instance";
import type { LeaveRequest } from "@/features/leave/leave.types";
import type { ValeRequest } from "@/features/ledger/ledger.types";
import type { Payslip } from "@/features/pay/pay.types";
import type { Helper, Invite } from "@/features/people/people.types";
import { findHelper } from "@/features/people/people.utils";
import type { Task } from "@/features/tasks/task.types";

/** What NeedsYou lists, in the order it lists it. */
export type NeedsYouData = {
  blocked: Task[];
  pastDue: Task[];
  pendingVales: ValeRequest[];
  helpers: Helper[];
  flaggedInvites: Invite[];
  owedPay?: { invite: Invite; count: number }[];
  disputedPayments?: { payslip: Payslip; name: string; left: boolean }[];
  notices?: Invite[];
  pendingLeave?: LeaveRequest[];
};

export function needsYouTotal(d: NeedsYouData): number {
  const flags = d.flaggedInvites.reduce((s, i) => s + i.flags.length, 0);
  return (
    d.blocked.length +
    d.pastDue.length +
    (d.disputedPayments?.length ?? 0) +
    (d.notices?.length ?? 0) +
    (d.owedPay?.length ?? 0) +
    d.pendingVales.length +
    (d.pendingLeave?.length ?? 0) +
    flags
  );
}

/** A line of the alert: words the manager or a member wrote, or a translation key plus its values. */
export type NeedText =
  { text: string } | { key: MessageKey; values: Record<string, string | number> };

/**
 * The single most important thing, as a translation key plus its values. Null when nothing waits.
 *
 * `key`/`values` always say the whole thing in one sentence. For a task that is stuck or late and
 * belongs to a named member, the alert is drawn as "Lorna needs you: <reason>" over a second
 * muted line: `lead` is that name, `reason` the rest of the first line, `detail` the second.
 */
export type FirstNeed = {
  key: MessageKey;
  values: Record<string, string | number>;
  lead?: string;
  reason?: NeedText;
  detail?: NeedText;
};

/**
 * Same priority as the list in NeedsYou: stuck tasks, past-due tasks, payments
 * she says did not arrive, notice, pay owed, vale requests, leave, flagged details.
 */
export function firstNeed(
  d: NeedsYouData,
  when: (task: Task) => string,
  formatAmount: (n: number) => string,
): FirstNeed | null {
  const ownerOf = (task: Task) =>
    task.helperId ? d.helpers.find((h) => h.id === task.helperId)?.short : undefined;
  const blocked = d.blocked[0];
  if (blocked) {
    const lead = ownerOf(blocked);
    const base: FirstNeed = blocked.blockReason
      ? {
          key: "dashboard.todayAlertBlocked",
          values: { task: blocked.title, reason: blocked.blockReason },
        }
      : { key: "dashboard.todayAlertBlockedNoReason", values: { task: blocked.title } };
    if (!lead) return base;
    return {
      ...base,
      lead,
      reason: blocked.blockReason ? { text: blocked.blockReason } : undefined,
      detail: { key: "dashboard.todayAlertOnHold", values: { task: blocked.title } },
    };
  }
  const late = d.pastDue[0];
  if (late) {
    const lead = ownerOf(late);
    const base: FirstNeed = {
      key: "dashboard.todayAlertPastDue",
      values: { task: late.title, when: when(late) },
    };
    if (!lead) return base;
    return {
      ...base,
      lead,
      reason: { key: "dashboard.todayAlertLateTask", values: { task: late.title } },
      detail: { key: "dashboard.todayAlertLateWhen", values: { when: when(late) } },
    };
  }
  const disputed = d.disputedPayments?.[0];
  if (disputed) return { key: "dashboard.todayAlertDisputed", values: { name: disputed.name } };
  const notice = d.notices?.[0];
  if (notice) {
    return {
      key: "dashboard.todayAlertNotice",
      values: { name: notice.claimedName || notice.name },
    };
  }
  const owed = d.owedPay?.[0];
  if (owed) {
    return {
      key: "dashboard.todayAlertOwed",
      values: { name: owed.invite.claimedName || owed.invite.name },
    };
  }
  const vale = d.pendingVales[0];
  if (vale) {
    return {
      key: "dashboard.todayAlertVale",
      values: {
        name: findHelper(vale.helperId, d.helpers).short,
        amount: formatAmount(vale.amount),
      },
    };
  }
  const leave = d.pendingLeave?.[0];
  if (leave) {
    return {
      key: "dashboard.todayAlertLeave",
      values: { name: findHelper(leave.helperId, d.helpers).short },
    };
  }
  for (const inv of d.flaggedInvites) {
    if (inv.flags.length > 0) {
      return { key: "dashboard.todayAlertFlag", values: { name: inv.claimedName || inv.name } };
    }
  }
  return null;
}
