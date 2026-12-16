import { Link } from "@tanstack/react-router";
import { Check, Lock } from "lucide-react";
import type { ReactNode } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { ScreenHeaderRouteTitle } from "@/components/shared/screen-header";
import { Bar, SkeletonRegion } from "@/components/shared/skeletons";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { inMobileApp } from "@/lib/mobile-app";
import { cn } from "@/lib/utils";

import {
  addonFor,
  addonsBlocked,
  cheapestPlanWith,
  formatCentavos,
  hasFeature,
  planById,
  type AddCheck,
} from "../plan.logic";
import { useUnlockWhenPaid } from "../hooks/use-plan-recheck";
import { CATALOG, FEATURES } from "../plan.sample";
import { isReturnFeature, usePlan } from "../plan.store";
import type { FeatureKey } from "../plan.types";
import { useListText, useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * Shows its children when the plan includes the feature, a locked card when it
 * doesn't (hm-31): an apricot lock holder, the feature name in Bold, what to
 * do, and a full-width button to the plan page. The primary manager gets the
 * upgrade in one tap: Your plan opens Change plan with the cheapest plan that
 * has it picked. Inside the Android app, and for a co-manager, the button is
 * the quiet "See your plan" and nothing offers an upgrade.
 *
 * With `bullets` (the feature's own selling points, already translated) the
 * body is the drawn copy: "Available on the Pro and Premium plans" (the plans
 * that have it, from the plan data), the keep-your-data line and a ticked list.
 * Without, the body is the short "included from {plan}" line.
 *
 * When the plan does include the feature but its payment is overdue past the
 * grace days, nothing is sold: the card says the payment is overdue and leads
 * to paying it. Either way the lock opens by itself once the plan has it.
 */
export function PlanGate({
  feature,
  children,
  bullets,
}: {
  feature: FeatureKey;
  children: ReactNode;
  bullets?: string[];
}) {
  const t = useT();
  const listText = useListText();
  const { subscription, owner, paymentsOpen, known } = usePlan();
  const unlocked = hasFeature(subscription, feature);
  useUnlockWhenPaid(known && !unlocked);
  // Not known yet: hold a card where either side will land, rather than flash the wrong one.
  if (!known) {
    return (
      <SkeletonRegion>
        <Card className="flex flex-col items-center px-4 py-6 lg:mx-auto lg:mt-7 lg:w-full lg:max-w-[35rem] lg:px-11 lg:py-10">
          <Bar className="size-14 rounded-[14px]" />
          <Bar className="mt-3 h-4 w-44 max-w-full" />
          <Bar className="mt-2 h-3 w-56 max-w-full" />
          <Bar className="mt-5 h-11 w-full rounded-button" />
        </Card>
      </SkeletonRegion>
    );
  }
  if (unlocked) return <>{children}</>;
  const f = FEATURES.find((x) => x.key === feature);
  const from = cheapestPlanWith(feature);
  const canPay = owner && paymentsOpen && !inMobileApp();
  // Theirs already, only unpaid: effectively Free until it's paid (effectivePlanId).
  const own = planById(subscription.planId);
  const overdue = subscription.status === "restricted" && !!own?.features[feature];
  const canUpgrade = !!from && canPay && !overdue;
  const back = isReturnFeature(feature) ? { from: feature } : {};
  const name = f?.name ?? t("plan.thisFeature");
  const plans = CATALOG.filter((p) => p.features[feature]).map((p) => p.name);
  const detailed = !overdue && !!bullets && bullets.length > 0;
  return (
    <Card
      role="status"
      // Desktop (marketing's prototype): a centred 560px card, not the width of the page.
      className="flex flex-col items-center px-4 py-6 text-center lg:mx-auto lg:mt-7 lg:w-full lg:max-w-[35rem] lg:px-11 lg:py-10"
    >
      {/* Renders nothing: the header keeps the route title, with no tab
          placeholders, and the card sits below it (hm-31, audit PHC-01). */}
      <ScreenHeaderRouteTitle overlap={false} />
      <span
        aria-hidden
        className="grid size-14 shrink-0 place-items-center rounded-[14px] bg-apricot-tint text-apricot-deep lg:size-[60px] lg:rounded-[18px]"
      >
        <Lock className="size-6" />
      </span>
      <h2 className="mt-3 max-w-full text-[0.9375rem] font-bold leading-[1.2] tracking-[-0.02em] break-words text-foreground lg:mt-4 lg:text-[1.375rem]">
        {detailed || overdue ? name : t("plan.isntOnYourPlan", { name })}
      </h2>
      {detailed ? (
        <>
          {plans.length > 0 && (
            <p className="mt-1 max-w-full text-body break-words text-muted-ink lg:mt-1.5 lg:text-item">
              {richText(t("pantry.gateLine"), {
                plans: <span className="font-bold text-accent-word">{listText(plans)}</span>,
              })}
            </p>
          )}
          <p className="mt-1 max-w-full text-body break-words text-muted-ink lg:mt-1.5 lg:text-item">
            {t("pantry.gateNote")}
          </p>
          <ul className="mt-4 w-full max-w-72 space-y-2.5 text-left lg:mt-6 lg:max-w-[21.25rem] lg:space-y-3">
            {bullets.map((line) => (
              <li key={line} className="flex items-center gap-3 text-item text-foreground">
                <span
                  aria-hidden
                  className="grid size-6 shrink-0 place-items-center rounded-[8px] bg-sage-tint text-header-green lg:size-[22px] lg:rounded-[6px] lg:bg-header-green lg:text-white"
                >
                  <Check className="size-3.5" />
                </span>
                <span className="min-w-0 break-words">{line}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-1 max-w-full text-body break-words text-muted-ink lg:mt-1.5 lg:text-item">
          {overdue
            ? t("plan.lockedOverdue", { plan: own.name })
            : from
              ? t("plan.includedFromSavedStays", { plan: from.name })
              : t("plan.anythingSavedStays")}
        </p>
      )}
      <Link
        to="/manager/plan"
        search={
          canUpgrade && from
            ? { upgrade: from.id, ...back }
            : overdue && canPay
              ? { ...back }
              : undefined
        }
        className={cn(
          buttonVariants({ variant: canUpgrade || (overdue && canPay) ? "default" : "outline" }),
          "mt-5 w-full whitespace-normal text-center lg:mt-7 lg:min-h-[50px] lg:max-w-[21.25rem]",
        )}
      >
        {canUpgrade && from
          ? detailed
            ? t("pantry.gateUpgrade")
            : t("plan.upgradeTo", { plan: from.name })
          : overdue && canPay
            ? t("plan.payNow")
            : t("plan.seeYourPlan")}
      </Link>
    </Card>
  );
}

/**
 * Why an add button is off, with the way out: buying one more as an add-on
 * when that's what's missing and the plan takes add-ons, otherwise the plan.
 * Renders nothing when it fits.
 */
export function LimitNotice({ check, className = "" }: { check: AddCheck; className?: string }) {
  const t = useT();
  const { subscription, paymentsOpen, known } = usePlan();
  // No notice (and no upgrade prompt) off a plan that isn't known yet.
  if (check.ok || !known) return null;
  const addon = check.reason === "limit" && check.limitKey ? addonFor(check.limitKey) : undefined;
  const canBuy = !!addon && paymentsOpen && !addonsBlocked(subscription) && !inMobileApp();
  const link =
    "font-semibold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";
  return (
    <AlertStrip tone={check.reason === "restricted" ? "rose" : "apricot"} className={className}>
      {check.message}{" "}
      {canBuy && addon ? (
        <Link to="/manager/plan" search={{ addon: addon.id }} className={link}>
          {richText(t("plan.addOneForAMonth"), { value: formatCentavos(addon.monthlyPrice) })}
        </Link>
      ) : (
        <Link to="/manager/plan" className={link}>
          {t("plan.seeYourPlan")}
        </Link>
      )}
    </AlertStrip>
  );
}
