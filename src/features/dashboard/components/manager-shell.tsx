import type { ReactNode } from "react";

import { BottomNav } from "@/components/shared/bottom-nav";
import { usePlanAccount } from "@/features/plan/hooks/use-plan-account";
import { useRouteWarmup } from "@/lib/offline-navigation";

import { useAppStores } from "../app-store-context";
import { MANAGER_NAV } from "../nav.constants";

const MAIN_PAGES = MANAGER_NAV.flatMap((item) => (item.to ? [item.to] : []));

/**
 * Wrapper shared by every manager page: cards 8px apart (16px on desktop), plus
 * the phone's bottom bar (the five pages are in the top bar from `lg`).
 */
export function ManagerShell({ children }: { children: ReactNode }) {
  usePlanAccount();
  // The five pages' code, loaded while idle so they still open offline (F1).
  const { session, isOnline } = useAppStores();
  useRouteWarmup(MAIN_PAGES, session.status === "authed" && isOnline);
  return (
    <div className="space-y-2 lg:space-y-4">
      {children}
      <BottomNav items={MANAGER_NAV} />
    </div>
  );
}
