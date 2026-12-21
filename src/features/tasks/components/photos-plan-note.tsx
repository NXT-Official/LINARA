import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";

import { planById } from "@/features/plan/plan.logic";
import { CATALOG } from "@/features/plan/plan.sample";
import { usePlan } from "@/features/plan/plan.store";
import { useListText, useT } from "@/lib/i18n/locale-context";
import { inMobileApp } from "@/lib/mobile-app";

/**
 * In the add tile's place when the plan has no photos: which plans do, and the
 * way there. As in PlanGate, only a main manager in a browser is offered the
 * upgrade; a co-manager and the Android app get "See your plan". An overdue
 * plan that has photos says it's overdue instead of selling it again.
 */
export function PhotosPlanNote() {
  const t = useT();
  const listText = useListText();
  const { subscription, owner, paymentsOpen, known } = usePlan();
  const withPhotos = CATALOG.filter((p) => (p.photos?.perTask ?? 0) > 0);
  const own = planById(subscription.planId);
  const overdue = known && subscription.status === "restricted" && (own?.photos?.perTask ?? 0) > 0;
  const upgrade =
    known && owner && paymentsOpen && !overdue && !inMobileApp() ? withPhotos[0] : undefined;
  return (
    <div className="mt-1.5 flex items-start gap-2 text-body text-muted-ink">
      <Lock aria-hidden className="mt-0.5 size-4 shrink-0 text-apricot-deep" />
      <p className="min-w-0 break-words">
        {overdue && own
          ? t("plan.lockedOverdue", { plan: own.name })
          : withPhotos.length > 0
            ? t("tasks.photosOnPlans", { plans: listText(withPhotos.map((p) => p.name)) })
            : t("tasks.errPhotoPlan")}{" "}
        <Link
          to="/manager/plan"
          search={upgrade ? { upgrade: upgrade.id } : undefined}
          className="font-semibold text-header-green underline underline-offset-2 outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:opacity-60"
        >
          {upgrade ? t("plan.upgradeTo", { plan: upgrade.name }) : t("plan.seeYourPlan")}
        </Link>
      </p>
    </div>
  );
}
