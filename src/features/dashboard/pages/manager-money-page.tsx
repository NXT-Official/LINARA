import { currentT } from "@/lib/i18n/current-t";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AfterHoursLedger } from "@/features/ledger/components/after-hours-ledger";
import { RestOffRequests } from "@/features/ledger/components/rest-off-requests";
import { HelperWalletCard } from "@/features/pay/components/helper-wallet-card";
import { MissedPeriodsCard } from "@/features/pay/components/missed-periods-card";
import { periodEstimate } from "@/features/pay/period-estimate";
import { PayslipHistory } from "@/features/pay/components/payslip-history";
import { PayrollSummary } from "@/features/pay/components/payroll-summary";
import { useHouseholdCutoff } from "@/features/pay/hooks/use-household-cutoff";
import { HelperPicker } from "@/features/teams/components/helper-picker";
import { useUnpaidLeaveDue } from "@/features/pay/hooks/use-unpaid-leave-due";
import { PAY_HR_ENABLED } from "@/lib/pay-hr";

import { useAppStores } from "../app-store-context";
import { PaydayCard, SpendCard } from "../components/spend-and-payday";
import { useT } from "@/lib/i18n/locale-context";

/** Household spend, the next payday, the after-hours ledger, and payslip history. */
export function ManagerMoneyPage({ focusHelperId }: { focusHelperId?: string }) {
  const t = useT();
  const {
    ledger,
    helper,
    helpers,
    // Only the staff this household pays; shared staff are paid at home.
    employedHelpers: activeHelpers,
    invites,
    payslips,
    payPeriods,
    vales,
    session,
    timeOff,
  } = useAppStores();
  // Every manager role pays, a remote admin included (KNOWN_GAPS O34).
  const canPay = session.adminType !== null;

  // Whose pay is being viewed -- defaults to helper (currentHelperId) until
  // explicitly switched. Local to this page: unlike the Quick Utos
  // recipient, nothing else (no write path, no realtime channel) depends on
  // this selection. See MULTI_HELPER_HANDLING.md.
  // A link from Needs You names the helper it's about (?helper=), so it opens
  // on her, not on the default.
  const [pickedPayHelperId, setPickedPayHelperId] = useState<string | null>(null);
  const selectedHelperId = pickedPayHelperId ?? focusHelperId ?? helper?.id ?? null;
  const selectedHelper = helpers.find((h) => h.id === selectedHelperId) ?? helper ?? null;
  const helperLedgerEntries = ledger.entries.filter((e) => e.helperId === selectedHelper?.id);
  const periods = selectedHelper ? (payPeriods.byHelper[selectedHelper.id] ?? []) : [];
  const currentPeriod = periods.find((p) => p.isCurrent);
  const unsettledVales = vales.vales
    .filter(
      (v) => v.helperId === selectedHelper?.id && v.status === "approved" && !v.settledInPayslipId,
    )
    .reduce((sum, v) => sum + v.amount, 0);
  const payslipsVersion = payslips.payslips.map((p) => `${p.id}:${p.payoutStatus}`).join(",");
  // What this cutoff's payout will take for unpaid leave, from Postgres.
  const unpaidLeaveDue = useUnpaidLeaveDue(
    session.token,
    selectedHelper && currentPeriod
      ? [{ helperId: selectedHelper.id, cutoffEnd: currentPeriod.workedEnd }]
      : [],
    `${payslipsVersion}|${timeOff.leave.map((l) => `${l.id}:${l.status}`).join(",")}`,
  );

  // Opened from Needs You: once her unpaid periods have loaded, bring them
  // into view, since they sit below this cutoff's payslip.
  const missed = selectedHelper ? payPeriods.missed(selectedHelper.id) : [];
  const scrolledToOwed = useRef(false);
  useEffect(() => {
    if (!focusHelperId || scrolledToOwed.current || missed.length === 0) return;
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
  }, [focusHelperId, missed.length]);

  // Keyed on the SELECTED helper's interval, not the household default -- see
  // useHouseholdCutoff's note and MULTI_HELPER_HANDLING.md.
  const cutoff = useHouseholdCutoff({
    token: session.token,
    ready: session.status === "authed",
    paydayInterval: selectedHelper?.paydayInterval,
  });

  return (
    <div className="space-y-2">
      {/* The title and its "?" are in the header; the cards start here. */}
      {PAY_HR_ENABLED && <SpendCard />}
      {PAY_HR_ENABLED && (
        <PayrollSummary
          selectedId={selectedHelper?.id ?? null}
          onSelect={(id) => {
            setPickedPayHelperId(id);
            document
              .getElementById("pay-details")
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        />
      )}
      <div id="pay-details" className="scroll-mt-20 space-y-2 empty:hidden">
        {/* Every figure below this line is about ONE helper, and which one is
            a decision the manager has to be able to see they are making --
            these are wage, vale and payout numbers, and mistaking whose they
            are is the MULTI_HELPER_HANDLING.md failure mode. The old version
            was a muted "Viewing" label beside an unstyled select, quiet enough
            to miss entirely; the maintainer did miss it. Now it reads as a
            control, names the person, and carries the avatar. */}
        {activeHelpers.length > 1 && (
          <Card className="flex items-center gap-2">
            <span className="text-item font-semibold text-foreground">
              {t("dashboard.showing")}
            </span>
            <Avatar initials={selectedHelper?.initials ?? "??"} colorKey={selectedHelper?.id} />
            <HelperPicker
              helpers={activeHelpers}
              value={selectedHelperId ?? ""}
              onChange={setPickedPayHelperId}
              ariaLabel={currentT()("dashboard.whoseMoney")}
              align="right"
              className="ml-auto min-h-11 min-w-0 cursor-pointer rounded-field border-[1.5px] border-neutral-tint bg-white px-3 text-item font-semibold text-foreground outline-none focus-visible:border-header-green"
            />
          </Card>
        )}
        {selectedHelper && <HelperWalletCard helper={selectedHelper} token={session.token} />}
      </div>
      {PAY_HR_ENABLED && (
        <>
          <PaydayCard helper={selectedHelper} />
          <PayslipHistory
            helper={selectedHelper}
            payslips={payslips.payslips}
            cutoff={cutoff}
            estimate={
              selectedHelper && currentPeriod
                ? Math.max(
                    0,
                    periodEstimate(selectedHelper, currentPeriod) -
                      unsettledVales -
                      unpaidLeaveDue(selectedHelper.id, currentPeriod.workedEnd).deduction,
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
          {selectedHelper && (
            <MissedPeriodsCard
              id="owed-pay"
              helper={selectedHelper}
              missed={missed}
              token={session.token}
              payslipsVersion={payslipsVersion}
              unsettledVales={unsettledVales}
              canPay={canPay}
              onPayNow={payslips.payNow}
              onRecordOffApp={payslips.recordOffApp}
            />
          )}
        </>
      )}
      <RestOffRequests
        helper={selectedHelper}
        token={session.token}
        ready={session.status === "authed"}
        onDecided={timeOff.reload}
      />
      {!selectedHelper ? (
        // Nobody employed yet: rest owed is per helper, so there is nothing to show.
        <Card className="text-center">
          <p className="text-item font-semibold text-foreground">{t("dashboard.noHelpersYet")}</p>
          <p className="mx-auto mt-1 max-w-xs text-body text-muted-ink">
            {t("dashboard.restOwedAndPayShow")}
          </p>
          <Button asChild className="mt-2">
            <Link to="/manager/people">{t("dashboard.inviteAHelper")}</Link>
          </Button>
        </Card>
      ) : (
        <AfterHoursLedger
          entries={helperLedgerEntries}
          // Per-helper now, not household-wide (Session E / E2). The old props
          // read a useState in useLedger that applied to every helper at once
          // and reset on reload.
          ledgerDefault={selectedHelper?.effectiveResolution ?? "rest"}
          isExplicitDefault={selectedHelper?.defaultResolution != null}
          onSetDefault={async (resolution) => {
            if (!selectedHelper) return;
            await ledger.setHelperDefault(selectedHelper.id, resolution);
            // effective_resolution is a generated column, so the new value has to
            // come back from Postgres rather than be assumed here.
            await invites.refresh();
          }}
          onUpdateEntry={ledger.updateEntry}
          audience="manager"
          helperName={selectedHelper.short}
        />
      )}
    </div>
  );
}
