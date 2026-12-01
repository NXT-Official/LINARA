import type { ReactNode } from "react";

import { BottomNav } from "@/components/shared/bottom-nav";
import { usePlanAccount } from "@/features/plan/hooks/use-plan-account";

import { MANAGER_NAV } from "../nav.constants";

/** Wrapper shared by every manager page: cards 8px apart, plus the primary nav. */
export function ManagerShell({ children }: { children: ReactNode }) {
  usePlanAccount();
  return (
    <div className="space-y-2">
      {children}
      <BottomNav items={MANAGER_NAV} />
    </div>
  );
}
