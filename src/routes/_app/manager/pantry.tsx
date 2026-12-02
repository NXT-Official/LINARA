import { currentT } from "@/lib/i18n/current-t";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { GROCERY_VIEWS, type GroceryView } from "@/features/groceries/grocery.utils";
import { PANTRY_TABS, PantryPage, type PantryTab } from "@/features/pantry/pages/pantry-page";
import { PlanGate } from "@/features/plan/components/plan-gate";
import { useT } from "@/lib/i18n/locale-context";

type PantrySearch = {
  /** Which sub-tab is open. Shareable, so it lives in the URL. */
  tab?: PantryTab;
  /** Which part of the Grocery list tab is open. */
  view?: GroceryView;
};

export const Route = createFileRoute("/_app/manager/pantry")({
  validateSearch: (search: Record<string, unknown>): PantrySearch => {
    const tab = PANTRY_TABS.find((x) => x === search.tab);
    const view = GROCERY_VIEWS.find((x) => x === search.view);
    return {
      tab: tab === "grocery" ? tab : undefined,
      // A part of the grocery list only means something on its tab.
      view: tab === "grocery" && view && view !== "needed" ? view : undefined,
    };
  },
  head: () => ({ meta: [{ title: currentT()("pages.titlePantry") }] }),
  component: ManagerPantryRoute,
  errorComponent: RouteError,
});

/**
 * The screen title, its "?" and the two sub-tabs are the page's own header
 * pieces. A plan without Pantry shows the plan gate's lock card under the
 * frame's default title instead, which links to the plan page.
 */
function ManagerPantryRoute() {
  const t = useT();
  const { tab, view } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  return (
    <PlanGate
      feature="pantry"
      bullets={[t("pantry.gateBullet1"), t("pantry.gateBullet2"), t("pantry.gateBullet3")]}
    >
      <PantryPage
        tab={tab ?? "pantry"}
        view={view ?? "needed"}
        onTabChange={(next) => navigate({ search: { tab: next === "pantry" ? undefined : next } })}
        onViewChange={(next) =>
          navigate({
            search: { tab: "grocery", view: next === "needed" ? undefined : next },
          })
        }
      />
    </PlanGate>
  );
}
