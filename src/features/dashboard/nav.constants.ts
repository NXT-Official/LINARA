import { Calendar, CreditCard, ShoppingBasket, Sun, User } from "lucide-react";

import { currentT } from "@/lib/i18n/current-t";
import type { MessageKey } from "@/lib/i18n/instance";
import type { BottomNavItem } from "@/components/shared/bottom-nav";

/** Fixed order. Labels are read when shown, so they follow a language change. */
export const MANAGER_NAV: BottomNavItem[] = [
  {
    to: "/manager/pass",
    get label() {
      return currentT()("dashboard.navToday");
    },
    Icon: Sun,
  },
  {
    to: "/manager/schedule",
    get label() {
      return currentT()("dashboard.navSchedule");
    },
    Icon: Calendar,
  },
  {
    to: "/manager/pantry",
    get label() {
      return currentT()("dashboard.navPantry");
    },
    Icon: ShoppingBasket,
  },
  {
    to: "/manager/money",
    get label() {
      return currentT()("dashboard.navMoney");
    },
    Icon: CreditCard,
  },
  {
    to: "/manager/people",
    get label() {
      return currentT()("dashboard.navPeople");
    },
    Icon: User,
  },
];

export type ScreenInfo = { title: MessageKey; tip: MessageKey };

/** The header title and its help text, by route. Plans is not a tab. */
export const SCREEN_INFO: Record<string, ScreenInfo> = {
  "/manager/pass": { title: "dashboard.screenToday", tip: "dashboard.tipToday" },
  "/manager/schedule": { title: "dashboard.screenSchedule", tip: "dashboard.tipSchedule" },
  "/manager/pantry": { title: "dashboard.screenPantry", tip: "dashboard.tipPantry" },
  "/manager/money": { title: "dashboard.screenMoney", tip: "dashboard.tipMoney" },
  "/manager/people": { title: "dashboard.screenPeople", tip: "dashboard.tipPeople" },
  "/manager/plan": { title: "dashboard.screenPlans", tip: "dashboard.tipPlans" },
};

/** The screen a pathname belongs to ("/manager/people/" and sub-paths count); null if none. */
export function screenInfoFor(pathname: string): ScreenInfo | null {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const hit = Object.keys(SCREEN_INFO).find((p) => clean === p || clean.startsWith(`${p}/`));
  return hit ? SCREEN_INFO[hit] : null;
}
