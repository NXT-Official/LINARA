import { Link } from "@tanstack/react-router";
import { AlertStrip } from "@/components/shared/alert-strip";
import { HelpTip } from "@/components/shared/help-tip";
import { ProgressBar } from "@/components/shared/progress-bar";
import { Card, CardTitle } from "@/components/ui/card";
import { hasFeature } from "@/features/plan/plan.logic";
import { usePlan } from "@/features/plan/plan.store";
import { PAY_HR_ENABLED } from "@/lib/pay-hr";
import { useGrocery } from "@/features/groceries/grocery-context";
import { fmtPeso } from "@/features/groceries/grocery.utils";
import { useAppStores } from "../app-store-context";
import { fmtHoursMinutes } from "@/features/ledger/ledger.utils";
import { useHouseholdPayroll } from "@/features/pay/hooks/use-household-payroll";
import { formatCutoffRange } from "@/features/pay/pay.utils";
import { earlierOwed } from "@/features/pay/period-estimate";
import type { Helper } from "@/features/people/people.types";
import { dateLocale } from "@/lib/i18n/date-locale";
import { useT } from "@/lib/i18n/locale-context";

/**
 * Spend and payday at a glance, as two cards: `SpendCard` (what the household
 * has spent against its budget) and `PaydayCard` (what it still owes for the
 * current cutoff). `SpendAndPayday` renders both, for the Pass board.
 *
 * Presentation only: every figure below comes from the same sources, through
 * the same helpers, as before the redesign.
 *
 * The payday half answers "what does this household still owe for the current
 * cutoff", NOT "what has one helper accrued". Two bugs made that necessary,
 * both first visible on 2026-08-17 when payouts finally reached `succeeded`:
 *
 *   - It never read `payslips`, so a PAID cutoff kept showing its full accrued
 *     amount -- money already sent, displayed as still owed.
 *   - With `helper` omitted it fell back to `activeHelpers[0]`, i.e. whichever
 *     helper was invited most recently, presented with nothing to say so. On a
 *     card designed to be read in two seconds, in a two-helper household, that
 *     is one arbitrary worker's number standing in for the household's.
 *
 * `helper` omitted (the Pass board) now means EVERY active helper, summed.
 * `helper` passed (the Money tab, whose switcher chooses) means just that one.
 * Both read `useHouseholdPayroll`, so the two views cannot disagree, and each
 * helper's figure is computed against their own `payday_interval`'s cutoff --
 * the MULTI_HELPER_HANDLING.md failure mode this card previously embodied.
 */
export function SpendAndPayday({
  helper,
  month = false,
}: {
  helper?: Helper | null;
  /** Desktop Today: the spend as one "This month" card instead of the small phone card. */
  month?: boolean;
} = {}) {
  const { subscription, known } = usePlan();
  // Palengke follows the plan rule the Pantry screen uses; Payroll due stays
  // behind the pay and HR switch. Whichever shows alone takes the full width.
  // Not shown before the plan is known, so it never appears and then goes.
  const showSpend = known && hasFeature(subscription, "pantry");
  const showPay = PAY_HR_ENABLED;
  if (!showSpend && !showPay) return null;
  // Today draws them as two small cards side by side (hm-09); Money keeps the full cards.
  return (
    // Desktop: this sits in the 320px right column under Quick request, so the two cards stack there.
    <div
      className={`mt-3 grid gap-2.5 lg:mt-0 lg:grid-cols-1 lg:gap-4 ${showSpend && showPay ? "grid-cols-2" : "grid-cols-1"}`}
    >
      {showSpend && (month ? <MonthSpendCard /> : <SpendCard compact />)}
      {showPay && <PaydayCard helper={helper} compact />}
    </div>
  );
}

/** "This month" beside the day on desktop: the spend on one line, its bar, what it is out of. */
function MonthSpendCard() {
  const t = useT();
  const { spent, budget, remaining, runsAvailable } = useGrocery();
  const over = budget > 0 && spent > budget;
  // Without market runs the figure is the week's petty cash, not a month's.
  const title = runsAvailable ? t("dashboard.spendThisMonth") : t("pay.spendWeek");
  return (
    <Card className="relative min-w-0 p-5">
      <div className="flex items-center gap-2.5">
        <CardTitle className="font-bold">{title}</CardTitle>
        <span className="relative z-10 flex">
          <HelpTip
            title={title}
            body={runsAvailable ? t("dashboard.spendThisMonthHelp") : t("pay.helpSpend")}
            label={t("dashboard.aboutScreen", { title })}
          />
        </span>
      </div>
      <div className="mt-4 flex items-baseline justify-between gap-3">
        {/* The whole card opens the Grocery list tab: this link is stretched over it. */}
        <Link
          to="/manager/pantry"
          search={{ tab: "grocery" }}
          className="min-w-0 truncate rounded-field text-item text-foreground after:absolute after:inset-0 after:rounded-card hover:underline focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-header-green focus-visible:after:ring-offset-2"
        >
          {runsAvailable ? t("dashboard.todayPalengke") : t("dashboard.pettyCashSpend")}
        </Link>
        <span
          className={`shrink-0 text-[1.0625rem] font-bold tabular-nums ${over ? "text-rose-ink" : "text-foreground"}`}
        >
          {fmtPeso(spent)}
        </span>
      </div>
      {budget > 0 && (
        <div className="mt-2">
          <ProgressBar value={spent} max={budget} label={title} tone="apricot" />
        </div>
      )}
      <div className="mt-1.5 text-small tabular-nums text-muted-ink">
        {runsAvailable && budget === 0 ? (
          <>
            {t("dashboard.todayNoBudgetYet")}{" "}
            <Link
              to="/manager/pantry"
              search={{ tab: "grocery" }}
              className="relative z-10 inline-flex min-h-8 items-center rounded-field font-semibold text-header-green hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              {t("dashboard.todaySetOne")}
            </Link>
          </>
        ) : over ? (
          <span className="font-semibold text-rose-ink">
            {t("dashboard.overBy", { amount: fmtPeso(spent - budget) })}
          </span>
        ) : runsAvailable ? (
          t("dashboard.todayBudgetOf", { amount: fmtPeso(budget) })
        ) : (
          t("dashboard.amountAvailable", { amount: fmtPeso(remaining) })
        )}
      </div>
    </Card>
  );
}

/** Spent against the budget: the amount in bold, "of budget" muted, the period on the right. */
export function SpendCard({ compact = false }: { compact?: boolean } = {}) {
  const t = useT();
  const { spent, budget, remaining, runsAvailable } = useGrocery();

  // A bar only when there is a budget to fill; rings standing in for content
  // are out (DESIGN.md, Don'ts). ProgressBar clamps, so over budget reads full
  // and a missing budget can never divide by zero.
  const isSpendOver = spent > budget;
  const title = runsAvailable ? t("dashboard.palengkeThisMonth") : t("dashboard.pettyCashSpend");
  const period = runsAvailable
    ? new Date().toLocaleDateString(dateLocale(), { month: "long" })
    : t("pay.spendWeek");
  const noBudget = runsAvailable && budget === 0;

  if (compact) {
    const compactTitle = runsAvailable ? t("dashboard.todayPalengke") : title;
    const compactPeriod = runsAvailable
      ? new Date().toLocaleDateString(dateLocale(), { month: "short" })
      : period;
    return (
      <Card className="relative min-w-0 border border-neutral-tint px-[17px] pb-[21px] pt-3 shadow-none lg:p-5 lg:shadow-soft">
        <div className="flex items-center justify-between gap-2 text-[11.5px] leading-[17px] text-muted-ink lg:text-item">
          {/* The whole card opens the Grocery list tab: the title is the link, stretched over the card. */}
          <Link
            to="/manager/pantry"
            search={{ tab: "grocery" }}
            className="min-w-0 truncate rounded-field after:absolute after:inset-0 after:rounded-card focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-header-green focus-visible:after:ring-offset-2"
          >
            {compactTitle}
          </Link>
          <span className="shrink-0">{compactPeriod}</span>
        </div>
        <p
          className={`mt-2 break-words text-[19.5px] font-bold lg:text-[1.625rem] leading-[1.2] tabular-nums ${
            isSpendOver && !noBudget ? "text-rose-ink" : "text-foreground"
          }`}
        >
          {fmtPeso(spent)}
        </p>
        {budget > 0 && (
          <div className="mt-[11px]">
            <ProgressBar value={spent} max={budget} label={title} tone="apricot" />
          </div>
        )}
        <div
          className={`${budget > 0 ? "mt-px" : "mt-1"} text-[10.5px] leading-[15px] lg:text-small tabular-nums text-muted-ink`}
        >
          {noBudget ? (
            <>
              {t("dashboard.todayNoBudgetYet")}{" "}
              <Link
                to="/manager/pantry"
                search={{ tab: "grocery" }}
                className="relative z-10 inline-flex min-h-11 items-center rounded-field font-bold text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
              >
                {t("dashboard.todaySetOne")}
              </Link>
            </>
          ) : isSpendOver ? (
            <span className="font-semibold text-rose-ink">
              {t("dashboard.overBy", { amount: fmtPeso(spent - budget) })}
            </span>
          ) : runsAvailable ? (
            t("dashboard.todayBudgetOf", { amount: fmtPeso(budget) })
          ) : (
            t("dashboard.amountAvailable", { amount: fmtPeso(remaining) })
          )}
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div className="flex items-center gap-1.5">
        <CardTitle>{title}</CardTitle>
        <HelpTip
          title={title}
          body={t("pay.helpSpend")}
          label={t("dashboard.aboutScreen", { title })}
        />
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
          <span
            className={`text-date-line font-bold tabular-nums ${
              isSpendOver && !noBudget ? "text-rose-ink" : "text-foreground"
            }`}
          >
            {fmtPeso(spent)}
          </span>
          {noBudget ? null : (
            <span className="text-small tabular-nums text-muted-ink">
              {t("pay.spendOf", { amount: fmtPeso(budget) })}
            </span>
          )}
        </div>
        <span className="shrink-0 text-small text-muted-ink">{period}</span>
      </div>
      {budget > 0 && (
        <div className="mt-2">
          <ProgressBar value={spent} max={budget} label={title} tone="apricot" />
        </div>
      )}
      <div className="mt-2">
        {noBudget ? (
          <>
            <p className="text-small text-muted-ink">{t("dashboard.noMonthlyBudget")}</p>
            <Link
              to="/manager/pantry"
              className="inline-flex min-h-11 items-center rounded-field text-body font-semibold text-header-green hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              {t("dashboard.setABudgetOnThe")}
            </Link>
          </>
        ) : isSpendOver ? (
          <AlertStrip tone="rose">
            <span className="tabular-nums text-rose-ink">
              {t("dashboard.overBy", { amount: fmtPeso(spent - budget) })}
            </span>
          </AlertStrip>
        ) : (
          <p className="text-small tabular-nums text-muted-ink">
            {t("dashboard.amountAvailable", { amount: fmtPeso(remaining) })}
          </p>
        )}
      </div>
    </Card>
  );
}

/** What is still owed for the current cutoff, for one member or everyone paid here. */
export function PaydayCard({
  helper: helperOverride,
  compact = false,
}: { helper?: Helper | null; compact?: boolean } = {}) {
  const t = useT();
  // Pay is for the staff this household employs, not those shared in.
  const {
    vales,
    payslips,
    payPeriods,
    employedHelpers: activeHelpers,
    session,
    timeOff,
  } = useAppStores();

  const scoped = helperOverride ? [helperOverride] : activeHelpers;
  const payroll = useHouseholdPayroll({
    token: session.token,
    ready: session.status === "authed",
    helpers: scoped,
    vales: vales.vales,
    payslips: payslips.payslips,
    payPeriods: payPeriods.byHelper,
    leaveVersion: timeOff.leave,
  });
  const isHouseholdView = !helperOverride;

  // Pay Dial -- everything below comes from useHouseholdPayroll, which owns
  // the arithmetic (net-pay.ts) AND the payslip lookup. Nothing about pay is
  // computed in this component any more; that separation is what lets the same
  // card serve one helper and a whole household without two sets of rules.
  //
  // After-hours work is TIME OWED, not pesos (KNOWN_GAPS.md C39), so rest owed
  // is rendered beside net pay and never inside it. What was here before:
  // `restOwedEarnings = (totalMin - premiumMin)/60 * 120` added into netPay --
  // money no payout ever contained, at an invented rate, computed off the wrong
  // half of the ledger. Do not reintroduce a peso term from the ledger here.
  const { dueTotal, paidTotal, inFlightTotal, needsReviewCount, restOwedMinutesTotal, rows } =
    payroll;
  const restOwedMin = restOwedMinutesTotal;

  // Cutoffs before this one that closed unpaid. Left out, the Pass said "All
  // paid this cutoff, ₱0" while Needs You listed unpaid periods right above it.
  const earlierByHelper = new Map(
    scoped.map((h) => [h.id, earlierOwed(h, payPeriods.missed(h.id))]),
  );
  const earlierTotal = [...earlierByHelper.values()].reduce((sum, n) => sum + n, 0);
  const stillToPay = dueTotal + earlierTotal;

  const allSettled = !payroll.loading && rows.length > 0 && stillToPay === 0;

  const valeDeductionsTotal = rows.reduce((sum, r) => sum + r.valeDeductions, 0);
  // Unpaid leave comes out of pay like a vale (LEAVE_PLAN.md step 5).
  const unpaidLeaveTotal = rows.reduce((sum, r) => sum + r.unpaidLeaveDeduction, 0);
  const owingCount = rows.filter(
    (r) => r.state !== "paid" || (earlierByHelper.get(r.helper.id) ?? 0) > 0,
  ).length;

  const title = isHouseholdView ? t("dashboard.payrollStillToPay") : t("dashboard.stillToPay");
  // Which cutoff, so "this cutoff" isn't a guess (client feedback 2026-10-02).
  // One helper has one; the household view can span two intervals, so it names
  // none. Once earlier cutoffs are owed too, the figure isn't one cutoff's.
  const range =
    !isHouseholdView && earlierTotal === 0 && rows[0]?.cutoff
      ? formatCutoffRange(rows[0].cutoff.cutoffStart, rows[0].cutoff.cutoffEnd)
      : "";

  if (compact) {
    const compactTitle = isHouseholdView ? t("dashboard.todayPayrollDue") : title;
    const paidCount = rows.length - owingCount;
    return (
      <Card className="min-w-0 border border-neutral-tint px-[17px] pb-[21px] pt-3 shadow-none lg:p-5 lg:shadow-soft">
        <div className="flex items-center gap-1 text-[11.5px] leading-[17px] text-muted-ink lg:text-item">
          <span className="truncate">{compactTitle}</span>
        </div>
        <p className="mt-2 break-words text-[19.5px] font-bold lg:text-[1.625rem] leading-[1.2] tabular-nums text-foreground">
          {payroll.loading ? "—" : fmtPeso(stillToPay)}
        </p>
        {rows.length > 0 && !payroll.loading && (
          <div className="mt-[11px]">
            <ProgressBar value={paidCount} max={rows.length} label={title} tone="apricot" />
          </div>
        )}
        <p
          className={`${rows.length > 0 && !payroll.loading ? "mt-px" : "mt-1"} text-[10.5px] leading-[15px] lg:text-small text-muted-ink`}
        >
          {payroll.loading ? (
            t("dashboard.checkingCutoff")
          ) : earlierTotal > 0 ? (
            <span className="font-semibold tabular-nums text-rose-ink">
              {dueTotal === 0
                ? t("dashboard.allFromEarlier")
                : t("dashboard.amountFromEarlier", { amount: fmtPeso(earlierTotal) })}
            </span>
          ) : rows.length === 0 ? (
            t("dashboard.noHelpersYet")
          ) : allSettled ? (
            <span className="font-semibold text-header-green">
              {isHouseholdView
                ? t("dashboard.allPaidThisCutoff", { count: rows.length })
                : t("dashboard.paidThisCutoff")}
            </span>
          ) : isHouseholdView ? (
            t("dashboard.todayMembersPaid", { paid: paidCount, count: rows.length })
          ) : (
            <>
              {t("dashboard.paidSoFar")}{" "}
              <span className="font-semibold tabular-nums text-foreground">
                {fmtPeso(paidTotal)}
              </span>
            </>
          )}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-1 text-small tabular-nums text-muted-ink">
          {needsReviewCount > 0 && (
            <span className="font-semibold text-rose-ink">
              {t("dashboard.needsReview", { count: needsReviewCount })}
            </span>
          )}
          {needsReviewCount > 0 && inFlightTotal > 0 && <span>·</span>}
          {inFlightTotal > 0 && (
            <span>{t("dashboard.amountSending", { amount: fmtPeso(inFlightTotal) })}</span>
          )}
          {inFlightTotal > 0 && valeDeductionsTotal > 0 && <span>·</span>}
          {valeDeductionsTotal > 0 && (
            <span className="text-rose-ink">
              {t("dashboard.minusVale", { amount: fmtPeso(valeDeductionsTotal) })}
            </span>
          )}
          {valeDeductionsTotal > 0 && unpaidLeaveTotal > 0 && <span>·</span>}
          {unpaidLeaveTotal > 0 && (
            <span className="text-rose-ink">
              {t("dashboard.minusUnpaidLeave", { amount: fmtPeso(unpaidLeaveTotal) })}
            </span>
          )}
          {(valeDeductionsTotal > 0 || unpaidLeaveTotal > 0) && restOwedMin > 0 && <span>·</span>}
          {restOwedMin > 0 && (
            <span className="text-apricot-deep">
              {t("dashboard.restOwedTime", { time: fmtHoursMinutes(restOwedMin) })}
            </span>
          )}
          {needsReviewCount === 0 &&
            inFlightTotal === 0 &&
            valeDeductionsTotal === 0 &&
            unpaidLeaveTotal === 0 &&
            restOwedMin === 0 && <span>{t("dashboard.todayRegularCutoff")}</span>}
        </p>
      </Card>
    );
  }

  return (
    <Card>
      <div className="flex items-center gap-1.5">
        <CardTitle>{title}</CardTitle>
        <HelpTip
          title={title}
          body={t("pay.helpPayday")}
          label={t("dashboard.aboutScreen", { title })}
        />
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-3">
        <span className="text-date-line font-bold tabular-nums text-foreground">
          {/* While the cutoff is unknown, show nothing rather than a
              number. Rendering a peso figure against a cutoff the server
              has not confirmed is what Session B removed from this app. */}
          {payroll.loading ? "—" : fmtPeso(stillToPay)}
        </span>
        {range ? (
          <span className="shrink-0 text-small tabular-nums text-muted-ink">{range}</span>
        ) : null}
      </div>
      <p className="mt-1 text-small text-muted-ink">
        {payroll.loading ? (
          t("dashboard.checkingCutoff")
        ) : earlierTotal > 0 ? (
          <span className="font-semibold tabular-nums text-rose-ink">
            {dueTotal === 0
              ? t("dashboard.allFromEarlier")
              : t("dashboard.amountFromEarlier", { amount: fmtPeso(earlierTotal) })}
          </span>
        ) : allSettled ? (
          <span className="font-semibold text-header-green">
            {isHouseholdView
              ? t("dashboard.allPaidThisCutoff", { count: rows.length })
              : t("dashboard.paidThisCutoff")}
          </span>
        ) : isHouseholdView ? (
          <>{t("dashboard.acrossHelpers", { owing: owingCount, count: rows.length })}</>
        ) : (
          <>
            {t("dashboard.paidSoFar")}{" "}
            <span className="font-semibold tabular-nums text-foreground">{fmtPeso(paidTotal)}</span>
          </>
        )}
      </p>

      {/* Breakdown details */}
      <div className="mt-2 flex flex-wrap items-center gap-x-1 border-t border-neutral-tint pt-2 text-small tabular-nums text-muted-ink">
        {/* needs_review first: it is the only state a manager must ACT on
            rather than wait out, and it means a payout whose outcome we
            could not determine (pay.actions.ts's failure taxonomy). */}
        {needsReviewCount > 0 && (
          <span className="font-semibold text-rose-ink">
            {t("dashboard.needsReview", { count: needsReviewCount })}
          </span>
        )}
        {needsReviewCount > 0 && inFlightTotal > 0 && <span>·</span>}
        {inFlightTotal > 0 && (
          // Sent, not yet confirmed. Shown so a manager doesn't read it as
          // still-owed and try to pay again -- the RPC would refuse, but
          // the card should not invite it.
          <span>{t("dashboard.amountSending", { amount: fmtPeso(inFlightTotal) })}</span>
        )}
        {inFlightTotal > 0 && valeDeductionsTotal > 0 && <span>·</span>}
        {valeDeductionsTotal > 0 && (
          <span className="text-rose-ink">
            {t("dashboard.minusVale", { amount: fmtPeso(valeDeductionsTotal) })}
          </span>
        )}
        {valeDeductionsTotal > 0 && unpaidLeaveTotal > 0 && <span>·</span>}
        {unpaidLeaveTotal > 0 && (
          <span className="text-rose-ink">
            {t("dashboard.minusUnpaidLeave", { amount: fmtPeso(unpaidLeaveTotal) })}
          </span>
        )}
        {(valeDeductionsTotal > 0 || unpaidLeaveTotal > 0) && restOwedMin > 0 && <span>·</span>}
        {restOwedMin > 0 && (
          // Time, not pesos, and deliberately NOT part of net pay -- it is
          // redeemed as time off, not added to the payout. The figure is
          // rest_owed_balance_minutes, the same number the rest-off card
          // and the helper's own app show, so the three cannot disagree.
          <span className="text-apricot-deep">
            {t("dashboard.restOwedTime", { time: fmtHoursMinutes(restOwedMin) })}
          </span>
        )}
        {needsReviewCount === 0 &&
          inFlightTotal === 0 &&
          valeDeductionsTotal === 0 &&
          unpaidLeaveTotal === 0 &&
          restOwedMin === 0 && <span>{t("dashboard.normalCutoffCycle")}</span>}
      </div>
    </Card>
  );
}
