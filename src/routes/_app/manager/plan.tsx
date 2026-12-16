import { currentT } from "@/lib/i18n/current-t";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import { toast } from "sonner";

import { RouteError } from "@/components/shared/route-error";
import { MyPlanPage } from "@/features/plan/pages/my-plan-page";
import { ADDONS, CATALOG } from "@/features/plan/plan.sample";
import { isReturnFeature, RETURN_PAGES, type ReturnFeature } from "@/features/plan/plan.store";
import { useT } from "@/lib/i18n/locale-context";

type PlanSearch = {
  /** An add-on to start buying, from a limit message ("Add one"). */
  addon?: string;
  /** A plan to upgrade to, from a locked feature ("Upgrade to Pro"). */
  upgrade?: string;
  /** Back from Xendit's page with this payment (billing-checkout). */
  payment?: string;
  /** Which way Xendit sent them back: "paid" (success page) or "failed". */
  result?: "paid" | "failed";
  /** The locked screen the manager came from, to go back to once it opens. */
  from?: ReturnFeature;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/_app/manager/plan")({
  validateSearch: (search: Record<string, unknown>): PlanSearch => ({
    addon: ADDONS.some((a) => a.id === search.addon) ? (search.addon as string) : undefined,
    upgrade:
      typeof search.upgrade === "string" && CATALOG.some((p) => p.id === search.upgrade)
        ? search.upgrade
        : undefined,
    payment:
      typeof search.payment === "string" && UUID.test(search.payment) ? search.payment : undefined,
    result: search.result === "paid" || search.result === "failed" ? search.result : undefined,
    from: isReturnFeature(search.from) ? search.from : undefined,
  }),
  head: () => ({ meta: [{ title: currentT()("pages.titlePlan") }] }),
  component: ManagerPlanRoute,
  errorComponent: RouteError,
});

function ManagerPlanRoute() {
  const { addon, upgrade, payment, result, from } = Route.useSearch();
  const t = useT();
  const navigate = useNavigate({ from: Route.fullPath });
  const clearAddon = useCallback(() => {
    void navigate({ search: (s) => ({ ...s, addon: undefined }), replace: true });
  }, [navigate]);
  const clearUpgrade = useCallback(() => {
    void navigate({ search: (s) => ({ ...s, upgrade: undefined }), replace: true });
  }, [navigate]);
  const clearPayment = useCallback(() => {
    void navigate({
      search: (s) => ({ ...s, payment: undefined, result: undefined }),
      replace: true,
    });
  }, [navigate]);
  const openUnlocked = useCallback(
    (feature: ReturnFeature) => {
      // A trial says so itself; a payment's notice stays behind on this page.
      if (payment) toast.success(t("plan.returnPaid"));
      void navigate({ to: RETURN_PAGES[feature], replace: true });
    },
    [navigate, payment, t],
  );
  return (
    <MyPlanPage
      buyAddon={addon}
      onBuyAddonUsed={clearAddon}
      upgradeTo={upgrade}
      onUpgradeUsed={clearUpgrade}
      paymentId={payment}
      paymentResult={result}
      onPaymentSeen={clearPayment}
      from={from}
      onUnlocked={openUnlocked}
    />
  );
}
