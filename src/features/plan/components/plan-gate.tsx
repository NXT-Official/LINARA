import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import type { ReactNode } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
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
  type AddCheck,
} from "../plan.logic";
import { FEATURES } from "../plan.sample";
import { usePlan } from "../plan.store";
import type { FeatureKey } from "../plan.types";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * Shows its children when the plan includes the feature, a quiet lock when it
 * doesn't. The primary manager gets the upgrade in one tap: Your plan opens
 * Change plan with the cheapest plan that has it picked. Inside the Android
 * app, and for a co-manager, it only points at the plan.
 */
export function PlanGate({ feature, children }: { feature: FeatureKey; children: ReactNode }) {
  const t = useT();
  const { subscription, owner, paymentsOpen } = usePlan();
  if (hasFeature(subscription, feature)) return <>{children}</>;
  const f = FEATURES.find((x) => x.key === feature);
  const from = cheapestPlanWith(feature);
  const canUpgrade = !!from && owner && paymentsOpen && !inMobileApp();
  return (
    <Card role="status" className="flex items-start gap-3">
      <Lock className="mt-0.5 size-4 shrink-0 text-muted-ink" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-card-title font-semibold break-words text-foreground">
          {t("plan.isntOnYourPlan", { name: f?.name ?? t("plan.thisFeature") })}
        </p>
        <p className="mt-0.5 text-body break-words text-muted-ink">
          {from
            ? t("plan.includedFromSavedStays", { plan: from.name })
            : t("plan.anythingSavedStays")}
        </p>
        <Link
          to="/manager/plan"
          search={canUpgrade && from ? { upgrade: from.id } : undefined}
          className={cn(
            buttonVariants({ variant: canUpgrade && from ? "default" : "outline" }),
            "mt-3 whitespace-normal text-center",
          )}
        >
          {canUpgrade && from ? t("plan.upgradeTo", { plan: from.name }) : t("plan.seeYourPlan")}
        </Link>
      </div>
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
  const { subscription, paymentsOpen } = usePlan();
  if (check.ok) return null;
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
