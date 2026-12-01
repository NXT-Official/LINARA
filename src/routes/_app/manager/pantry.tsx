import { currentT } from "@/lib/i18n/current-t";
import { createFileRoute } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { PantryPage } from "@/features/pantry/pages/pantry-page";
import { PlanGate } from "@/features/plan/components/plan-gate";

export const Route = createFileRoute("/_app/manager/pantry")({
  head: () => ({ meta: [{ title: currentT()("pages.titlePantry") }] }),
  component: ManagerPantryRoute,
  errorComponent: RouteError,
});

/**
 * The screen title and its "?" are in the frame's header. A plan without
 * Pantry shows the plan gate's lock card instead, which links to the plan page.
 */
function ManagerPantryRoute() {
  return (
    <PlanGate feature="pantry">
      <PantryPage />
    </PlanGate>
  );
}
