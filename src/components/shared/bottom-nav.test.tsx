// @vitest-environment jsdom
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { Box, Calendar, NotepadText, Users, Wallet } from "lucide-react";
import { afterEach, describe, expect, it } from "vitest";

import { BottomNav, type BottomNavItem } from "./bottom-nav";

afterEach(cleanup);
window.scrollTo = () => {};

const PATHS = [
  "/manager/pass",
  "/manager/schedule",
  "/manager/pantry",
  "/manager/money",
  "/manager/people",
  "/manager/plan",
] as const;

function items(labels: string[]): BottomNavItem[] {
  const icons = [NotepadText, Calendar, Box, Wallet, Users];
  return labels.map((label, i) => ({ to: PATHS[i], label, Icon: icons[i] }));
}

async function renderAt(path: string, nav: BottomNavItem[]) {
  const root = createRootRoute({ component: () => <BottomNav items={nav} /> });
  const children = PATHS.map((p) => createRoute({ getParentRoute: () => root, path: p }));
  const router = createRouter({
    routeTree: root.addChildren(children),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole("navigation");
}

const LABELS = ["Today", "Schedule", "Pantry", "Money", "People"];

describe("BottomNav", () => {
  it("shows five tabs in the fixed order", async () => {
    await renderAt("/manager/money", items(LABELS));
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(LABELS);
    expect(links.map((l) => l.getAttribute("href"))).toEqual(PATHS.slice(0, 5));
  });

  it.each(PATHS.slice(0, 5).map((p, i) => [p, i] as const))(
    "marks exactly one tab current on %s",
    async (path, index) => {
      await renderAt(path, items(LABELS));
      const current = screen.getAllByRole("link").filter((l) => l.hasAttribute("aria-current"));
      expect(current).toHaveLength(1);
      expect(current[0].textContent).toBe(LABELS[index]);
      expect(current[0].getAttribute("aria-current")).toBe("page");
    },
  );

  it("puts the sage pill behind the current tab's icon only, with a Bold label", async () => {
    await renderAt("/manager/pantry", items(LABELS));
    const links = screen.getAllByRole("link");
    const withPill = links.filter((l) => l.querySelector('[data-pill="on"]'));
    expect(withPill.map((l) => l.textContent)).toEqual(["Pantry"]);
    expect(withPill[0].querySelector('[data-pill="on"]')!.className).toContain("bg-sage-tint");
    expect(withPill[0].className).toContain("font-bold");
    expect(withPill[0].className).toContain("text-header-green");
    const idle = links.find((l) => l.textContent === "Today")!;
    expect(idle.className).toContain("text-muted-ink");
    expect(idle.className).toContain("font-medium");
    expect(idle.querySelector('[data-pill="on"]')).toBeNull();
  });

  it.each(PATHS.slice(0, 5))(
    "gives the current tab on %s only its own colour and weight, so no idle class can win",
    async (path) => {
      // TanStack adds activeProps to the base classes. A muted colour or a medium
      // weight left in the base wins in the built CSS, and the current tab looks
      // idle on the phone (audit PHA-01: rgb(85,98,90), weight 500).
      await renderAt(path, items(LABELS));
      const links = screen.getAllByRole("link");
      const current = links.find((l) => l.getAttribute("aria-current") === "page")!;
      const classes = current.className.split(/\s+/);
      expect(classes).toEqual(expect.arrayContaining(["font-bold", "text-header-green"]));
      for (const idleOnly of ["font-medium", "text-muted-ink", "hover:text-foreground"]) {
        expect(classes, `current tab carries ${idleOnly}`).not.toContain(idleOnly);
      }
      for (const idle of links.filter((l) => l !== current)) {
        const c = idle.className.split(/\s+/);
        expect(c).toEqual(expect.arrayContaining(["font-medium", "text-muted-ink"]));
        expect(c).not.toContain("font-bold");
        expect(c).not.toContain("text-header-green");
      }
    },
  );

  it("marks no tab current on a page that is not a tab (Plans)", async () => {
    await renderAt("/manager/plan", items(LABELS));
    expect(screen.getAllByRole("link").filter((l) => l.hasAttribute("aria-current"))).toHaveLength(
      0,
    );
  });

  it("keeps all five tabs, with truncating labels, when translations are very long", async () => {
    const long = LABELS.map((l) => `${l} ${"extraordinarily long label ".repeat(6)}`.trim());
    await renderAt("/manager/pantry", items(long));
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(5);
    for (const link of links) {
      expect(link.className).toContain("min-w-0");
      expect(link.querySelector("span.truncate")).not.toBeNull();
    }
  });

  it("survives an empty label and CJK labels", async () => {
    await renderAt("/manager/pass", items(["", "日程", "储藏室", "资金", "人员"]));
    expect(screen.getAllByRole("link")).toHaveLength(5);
  });
});
