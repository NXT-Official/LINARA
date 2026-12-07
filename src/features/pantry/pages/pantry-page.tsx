import { useEffect, useId } from "react";

import {
  ScreenHeaderDetail,
  ScreenHeaderTabs,
  ScreenHeaderTitle,
} from "@/components/shared/screen-header";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { SkeletonListCard, SkeletonRegion } from "@/components/shared/skeletons";
import { GrocerySection } from "@/features/groceries/components/grocery-section";
import { useGrocery } from "@/features/groceries/grocery-context";
import type { GroceryView } from "@/features/groceries/grocery.utils";
import { useT } from "@/lib/i18n/locale-context";

import { PantrySection } from "../components/pantry-section";

/** The two sub-tabs under the title, and the search param value of each. */
export const PANTRY_TABS = ["pantry", "grocery"] as const;
export type PantryTab = (typeof PANTRY_TABS)[number];

/**
 * Stock levels and the shared grocery list, as two sub-tabs under the screen
 * title (hm-24, hm-26). The title, its "?" and the tabs fill the frame's
 * header; the tab, and the part of the grocery list that is open, are the
 * route's search params so links and Back work.
 *
 * Neither table is in the realtime publication, so while this page is open
 * it re-reads both every 30 seconds to pick up what the helper changed.
 */
const POLL_MS = 30_000;

export function PantryPage({
  tab = "pantry",
  onTabChange,
  view = "needed",
  onViewChange,
}: {
  tab?: PantryTab;
  onTabChange?: (tab: PantryTab) => void;
  view?: GroceryView;
  onViewChange?: (view: GroceryView) => void;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const { pantry } = useAppStores();
  const grocery = useGrocery();
  const panelId = useId();
  const refreshPantry = pantry.refresh;
  const refreshGrocery = grocery.refresh;
  useEffect(() => {
    const tick = () => {
      refreshPantry().catch((err) => console.error("[PantryPage] Pantry refresh failed:", err));
      refreshGrocery().catch((err) => console.error("[PantryPage] Grocery refresh failed:", err));
    };
    const timer = window.setInterval(tick, POLL_MS);
    return () => window.clearInterval(timer);
  }, [refreshPantry, refreshGrocery]);

  const title = t("pantry.pantry");
  const changeTab = (next: PantryTab) => onTabChange?.(next);
  // Desktop: Grocery history is its own screen under the header (back and title, no tabs, hm-30).
  const inHistory = desktop && tab === "grocery" && view === "history" && grocery.runsAvailable;
  return (
    <>
      {inHistory ? (
        <ScreenHeaderDetail
          onBack={() => onViewChange?.("needed")}
          backLabel={t("groceries.back")}
          title={t("groceries.groceryHistory")}
        />
      ) : (
        <>
          <ScreenHeaderTitle
            title={title}
            help={{
              title,
              body: t("pantry.sharedWithYourStaffWhat"),
              label: t("dashboard.aboutScreen", { title }),
            }}
          />
          <ScreenHeaderTabs
            label={t("pantry.sections")}
            tabs={[
              { key: "pantry", label: title, controls: panelId },
              {
                key: "grocery",
                label: t("groceries.groceryList"),
                count: grocery.toBuyCount,
                controls: panelId,
              },
            ]}
            value={tab}
            onChange={changeTab}
          />
        </>
      )}
      <div role="tabpanel" id={panelId}>
        {/* Not "nothing in the pantry" until the first read has finished. */}
        {tab === "grocery" ? (
          grocery.loaded === false ? (
            <SkeletonRegion>
              <SkeletonListCard rows={4} rowHeight={52} />
            </SkeletonRegion>
          ) : (
            <GrocerySection view={view} onViewChange={(next) => onViewChange?.(next)} />
          )
        ) : pantry.loaded === false ? (
          <SkeletonRegion>
            <SkeletonListCard rows={5} rowHeight={56} />
          </SkeletonRegion>
        ) : (
          <PantrySection pantry={pantry} onViewGrocery={() => changeTab("grocery")} />
        )}
      </div>
    </>
  );
}
