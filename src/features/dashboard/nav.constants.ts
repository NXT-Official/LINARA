import { Box, Calendar, NotepadText, Users, Wallet } from "lucide-react";

import { currentT } from "@/lib/i18n/current-t";
import type { MessageKey } from "@/lib/i18n/instance";
import type { BottomNavItem } from "@/components/shared/bottom-nav";
import { MONEY_SECTION_ENABLED } from "@/lib/money-section";

/** Fixed order. Labels are read when shown, so they follow a language change. */
const ALL_NAV: BottomNavItem[] = [
  {
    to: "/manager/pass",
    get label() {
      return currentT()("dashboard.navToday");
    },
    Icon: NotepadText,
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
    Icon: Box,
  },
  {
    to: "/manager/money",
    get label() {
      return currentT()("dashboard.navMoney");
    },
    Icon: Wallet,
  },
  {
    to: "/manager/people",
    get label() {
      return currentT()("dashboard.navPeople");
    },
    Icon: Users,
  },
];

/** The bar's pages: all five, or four without Money while that section is hidden. A new list each call. */
export function managerNav(moneyEnabled: boolean): BottomNavItem[] {
  return ALL_NAV.filter((item) => moneyEnabled || item.to !== "/manager/money");
}

export const MANAGER_NAV: BottomNavItem[] = managerNav(MONEY_SECTION_ENABLED);

/**
 * `shape`: what the page's own header pieces will be (screen-header.tsx), so
 * the header can take that size before the page has rendered them (the
 * server's first paint, a session still being checked): no growth later.
 * `overlap`: whether its first card overlaps the band (as the page claims it).
 */
export type ScreenInfo = {
  title: MessageKey;
  tip: MessageKey;
  shape: "day" | "tabs" | "title";
  overlap?: boolean;
};

/** The header title and its help text, by route. Plans is not a tab. */
export const SCREEN_INFO: Record<string, ScreenInfo> = {
  "/manager/pass": { title: "dashboard.screenToday", tip: "dashboard.tipToday", shape: "day" },
  "/manager/schedule": {
    title: "dashboard.screenSchedule",
    tip: "dashboard.tipSchedule",
    shape: "tabs",
  },
  "/manager/pantry": { title: "dashboard.screenPantry", tip: "dashboard.tipPantry", shape: "tabs" },
  "/manager/money": {
    title: "dashboard.screenMoney",
    tip: "dashboard.tipMoney",
    shape: "title",
    overlap: false,
  },
  "/manager/people": { title: "dashboard.screenPeople", tip: "dashboard.tipPeople", shape: "tabs" },
  "/manager/plan": { title: "dashboard.screenPlans", tip: "dashboard.tipPlans", shape: "title" },
};

/** The screen a pathname belongs to ("/manager/people/" and sub-paths count); null if none. */
export function screenInfoFor(pathname: string): ScreenInfo | null {
  const clean = pathname.replace(/\/+$/, "") || "/";
  const hit = Object.keys(SCREEN_INFO).find((p) => clean === p || clean.startsWith(`${p}/`));
  return hit ? SCREEN_INFO[hit] : null;
}
