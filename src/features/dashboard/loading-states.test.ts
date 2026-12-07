import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The owner's loading rule (2 December 2026), held for the manager pages:
 * past content first, a skeleton when there is none, and a spinner only
 * inside a button for that button's own action. These files draw the pages
 * and their loading states (Today, Schedule and its planner, Pantry and the
 * grocery history, Money, People, the session gate): none may draw a page or
 * card spinner, the old "Loading…" card, or a "…" stand-in for a value.
 *
 * A source check on purpose: a spinner sneaking back into a loading branch is
 * exactly what a render test with loaded data would miss.
 */
const ROOT = path.resolve(__dirname, "../..");
const PAGES = [
  "routes/_app/manager.tsx",
  "features/dashboard/components/manager-pass-tab.tsx",
  "features/dashboard/components/today-skeleton.tsx",
  "features/dashboard/pages/manager-pass-page.tsx",
  "features/dashboard/pages/manager-schedule-page.tsx",
  "features/dashboard/pages/manager-money-page.tsx",
  "features/tasks/components/task-planner.tsx",
  "features/pantry/pages/pantry-page.tsx",
  "features/groceries/components/history-view.tsx",
  "features/people/pages/people-page.tsx",
  "features/people/components/people-skeleton.tsx",
  "components/shared/screen-header.tsx",
  "components/shared/skeletons.tsx",
];

const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
// Comments may talk about spinners; only code counts.
const code = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

describe("manager pages follow the loading rule", () => {
  for (const rel of PAGES) {
    it(`${rel}: no page or card spinner, no "Loading…" card, no "…" placeholder`, () => {
      const src = code(read(rel));
      expect(src).not.toMatch(/animate-spin/);
      expect(src).not.toMatch(/\bLoader2\b/);
      expect(src).not.toMatch(/\bLoadingCard\b/);
      expect(src).not.toMatch(/["'`]…["'`]/);
      expect(src).not.toMatch(/dashboard\.dayLoading/);
    });
  }
});
