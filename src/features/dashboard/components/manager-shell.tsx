import type { ReactNode } from "react";

import { BottomNav } from "@/components/shared/bottom-nav";
import { usePlanAccount } from "@/features/plan/hooks/use-plan-account";

import { MANAGER_NAV } from "../nav.constants";

/**
 * Wrapper shared by every manager page: cards 8px apart (16px on desktop), plus
 * the phone's bottom bar (the five pages are in the top bar from `lg`).
 */
export function ManagerShell({ children }: { children: ReactNode }) {
  usePlanAccount();
  return (
    <div className="space-y-2 lg:space-y-4">
      {children}
      <BottomNav items={MANAGER_NAV} />
    </div>
  );
}
