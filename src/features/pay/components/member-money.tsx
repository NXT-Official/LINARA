import { useEffect, useRef, useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { ScreenHeaderDetail } from "@/components/shared/screen-header";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { PaydayCard } from "@/features/dashboard/components/spend-and-payday";
import { OffShiftWork, RestDefaultCard } from "@/features/ledger/components/after-hours-ledger";
import { monthSummaryFor } from "@/features/ledger/ledger.utils";
import { RestOffRequests } from "@/features/ledger/components/rest-off-requests";
import type { Helper } from "@/features/people/people.types";
import { useMounted } from "@/hooks/use-mounted";
import { useT } from "@/lib/i18n/locale-context";
import { PAY_HR_ENABLED } from "@/lib/pay-hr";
import { householdNow, toHouseholdClock } from "@/lib/time";

import { useHouseholdCutoff } from "../hooks/use-household-cutoff";
import { useUnpaidLeaveDue } from "../hooks/use-unpaid-leave-due";
import { periodEstimate } from "../period-estimate";
import { HelperWalletCard } from "./helper-wallet-card";
import { MissedPeriodsCard } from "./missed-periods-card";
import { PayslipHistory } from "./payslip-history";

/**
 * One member's money page (hm-46, hm-45): where to send their pay, rest owed
 * with its requests and off-shift work, and their default. Every figure here is
 * about THIS member (MULTI_HELPER_HANDLING.md): `helper` is the one the manager
 * opened, never an ambient default.
 *
 * Below the drawn cards, only while pay and HR is on (lib/pay-hr.ts): this
 * member's payday, payslips and unpaid periods.
 */
export function MemberMoney({
  helper,
  onBack,
  scrollToOwed,
}: {
  helper: Helper;
  onBack: () => void;
  /** Opened from a link about unpaid pay (Needs You): bring the unpaid periods into view. */
  scrollToOwed: boolean;
}) {
  const t = useT();
  const mounted = useMounted();
  const { ledger, invites, payslips, payPeriods, vales, session, timeOff } = useAppStores();
  // Every manager role pays, a remote admin included (KNOWN_GAPS O34).
  const canPay = session.adminType !== null;

  const helperLedgerEntries = ledger.entries.filter((e) => e.helperId === helper.id);
  const periods = payPeriods.byHelper[helper.id] ?? [];
  const currentPeriod = periods.find((p) => p.isCurrent);
  const unsettledVales = vales.vales
    .filter((v) => v.helperId === helper.id && v.status === "approved" && !v.settledInPayslipId)
    .reduce((sum, v) => sum + v.amount, 0);
  const payslipsVersion = payslips.payslips.map((p) => `${p.id}:${p.payoutStatus}`).join(",");
  // What this cutoff's payout will take for unpaid leave, from Postgres.
  const unpaidLeaveDue = useUnpaidLeaveDue(
    session.token,
    currentPeriod ? [{ helperId: helper.id, cutoffEnd: currentPeriod.workedEnd }] : [],
    `${payslipsVersion}|${timeOff.leave.map((l) => `${l.id}:${l.status}`).join(",")}`,
  );

  // Opened from Needs You: once her unpaid periods have loaded, bring them
  // into view, since they sit below this cutoff's payslip.
  const missed = payPeriods.missed(helper.id);
  const scrolledToOwed = useRef(false);
  useEffect(() => {
    if (!scrollToOwed || scrolledToOwed.current || missed.length === 0) return;
    // The router's scroll restoration puts a newly opened page back at the top
    // after this effect, which cancelled a scroll started here (the page never
    // moved). Two frames later it has run, so the scroll sticks.
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        scrolledToOwed.current = true;
        document.getElementById("owed-pay")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [scrollToOwed, missed.length]);

  // Keyed on THIS member's interval, not the household default -- see
  // useHouseholdCutoff's note and MULTI_HELPER_HANDLING.md.
  const cutoff = useHouseholdCutoff({
    token: session.token,
    ready: session.status === "authed",
    paydayInterval: helper.paydayInterval,
  });

  // The month is read on the client only: the server's clock may be in another month.
  // Months are the household's, not the device's. `back` counts months before the
  // current one for the member whose id it carries (another member starts at 0).
  const [browsed, setBrowsed] = useState({ id: helper.id, back: 0 });
  const nowClock = mounted ? householdNow() : null;
  const current = nowClock ? { y: nowClock.getFullYear(), m: nowClock.getMonth() } : null;
  const currentIdx = current ? current.y * 12 + current.m : 0;
  // Back stops at the month of this member's earliest entry (or this month if none).
  let earliestIdx = currentIdx;
  for (const e of helperLedgerEntries) {
    const c = toHouseholdClock(e.doneTs);
    earliestIdx = Math.min(earliestIdx, c.getFullYear() * 12 + c.getMonth());
  }
  const maxBack = currentIdx - earliestIdx;
  const back = browsed.id === helper.id ? Math.min(Math.max(browsed.back, 0), maxBack) : 0;
  const step = (delta: number) =>
    setBrowsed((s) => {
      const from = s.id === helper.id ? s.back : 0;
      return { id: helper.id, back: Math.min(Math.max(from + delta, 0), maxBack) };
    });
  const viewIdx = currentIdx - back;
  const viewYear = Math.floor(viewIdx / 12);
  const viewMonth = viewIdx - viewYear * 12;
  // The Rest owed chip is always about the CURRENT month, whatever is browsed.
  const month = current ? monthSummaryFor(helperLedgerEntries, current.y, current.m) : null;
  const viewed =
    current && back > 0 ? monthSummaryFor(helperLedgerEntries, viewYear, viewMonth) : month;

  return (
    // Phone: one stack in the drawn order. Desktop: two columns on one grid, the
    // summary cards left and the rest-owed card (requests and off-shift work)
    // right, spanning the left cards' rows so neither side stretches the other.
    <div className="space-y-3 lg:grid lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-6 lg:gap-y-4 lg:space-y-0">
      <ScreenHeaderDetail
        onBack={onBack}
        backLabel={t("pay.money.back")}
        avatar={<Avatar single initials={helper.initials} colorKey={helper.id} size="lg" />}
        title={helper.short}
        subtitle={`${helper.station} ${t("dashboard.screenMoney")}`}
      />

      <div className="min-w-0 lg:col-span-5 lg:col-start-1 lg:row-start-1">
        <HelperWalletCard helper={helper} token={session.token} />
      </div>

      <div className="min-w-0 lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1">
        <RestOffRequests
          helper={helper}
          token={session.token}
          ready={session.status === "authed"}
          onDecided={timeOff.reload}
          addedThisMonthMin={month?.restMin ?? null}
          premiumThisMonthMin={month?.premiumMin ?? 0}
          offShift={
            viewed && current ? (
              <OffShiftWork
                entries={viewed.monthEntries}
                onUpdateEntry={ledger.updateEntry}
                now={new Date(viewYear, viewMonth, 1)}
                past={back > 0}
                showYear={viewYear !== current.y}
                nav={{
                  canPrev: back < maxBack,
                  canNext: back > 0,
                  onPrev: () => step(1),
                  onNext: () => step(-1),
                }}
              />
            ) : undefined
          }
        />
      </div>

      <div className="min-w-0 lg:col-span-5 lg:col-start-1 lg:row-start-2">
        <RestDefaultCard
          helperName={helper.short}
          // Per-member (Session E / E2), not household-wide.
          ledgerDefault={helper.effectiveResolution ?? "rest"}
          isExplicitDefault={helper.defaultResolution != null}
          onSetDefault={async (resolution) => {
            await ledger.setHelperDefault(helper.id, resolution);
            // effective_resolution is a generated column, so the new value has to
            // come back from Postgres rather than be assumed here.
            await invites.refresh();
          }}
        />
      </div>

      {PAY_HR_ENABLED && (
        <div className="min-w-0 space-y-3 lg:col-span-7 lg:col-start-1 lg:row-start-3 lg:space-y-4">
          <PaydayCard helper={helper} />
          <PayslipHistory
            helper={helper}
            payslips={payslips.payslips}
            cutoff={cutoff}
            estimate={
              currentPeriod
                ? Math.max(
                    0,
                    periodEstimate(helper, currentPeriod) -
                      unsettledVales -
                      unpaidLeaveDue(helper.id, currentPeriod.workedEnd).deduction,
                  )
                : undefined
            }
            onPayNow={payslips.payNow}
            onReconcile={payslips.reconcile}
            onRecordOffApp={
              canPay ? (id, payment) => payslips.recordOffApp(id, payment) : undefined
            }
            onWithdrawOffApp={canPay ? payslips.withdrawOffApp : undefined}
          />
          <MissedPeriodsCard
            id="owed-pay"
            helper={helper}
            missed={missed}
            token={session.token}
            payslipsVersion={payslipsVersion}
            unsettledVales={unsettledVales}
            canPay={canPay}
            onPayNow={payslips.payNow}
            onRecordOffApp={payslips.recordOffApp}
          />
        </div>
      )}
    </div>
  );
}
