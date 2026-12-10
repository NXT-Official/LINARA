// @vitest-environment jsdom
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

type Store = Record<string, unknown>;
let store: Store;
vi.mock("@/features/dashboard/app-store-context", async (orig) => ({
  ...(await orig<typeof import("@/features/dashboard/app-store-context")>()),
  useAppStores: () => store,
}));

import en from "@/locales/en/dashboard.json";

import {
  ScreenHeaderProvider,
  ScreenHeaderTabs,
  ScreenHeaderTitle,
  type HeaderFallback,
} from "@/components/shared/screen-header";
import { PlanGate } from "@/features/plan/components/plan-gate";
import { changePlan, resetPlan } from "@/features/plan/plan.store";

import { screenInfoFor } from "../nav.constants";
import { TopBar } from "./top-bar";

window.scrollTo = () => {};
// Radix popper needs ResizeObserver, which jsdom lacks.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
const token = (email: string) =>
  `h.${Buffer.from(JSON.stringify({ email })).toString("base64url")}.s`;

const PATHS = [
  "/manager/pass",
  "/manager/schedule",
  "/manager/pantry",
  "/manager/money",
  "/manager/people",
  "/manager/plan",
  "/manager/people/detail",
  "/manager/unknown",
];

function baseStore(over: Record<string, unknown> = {}, offline = false): Store {
  return {
    isOnline: !offline,
    isOfflineSimulated: false,
    setOfflineSimulated: vi.fn(),
    session: {
      status: "authed",
      token: token("hal.rosa@gmail.com"),
      currentAdmin: { name: "Hal Rosa" },
      adminType: "primary",
      multiManager: true,
      householdName: "My Household",
      households: [{ id: "h1", name: "My Household", role: "primary_manager", isCurrent: true }],
      switchHousehold: vi.fn(),
      joinHousehold: vi.fn(),
      createHousehold: vi.fn(),
      logOut: vi.fn(),
      ...over,
    },
  };
}

async function renderWithPage(path: string, page: ReactNode, fallback: HeaderFallback = null) {
  const root = createRootRoute({
    component: () => (
      <ScreenHeaderProvider fallback={fallback}>
        <TopBar />
        {page}
      </ScreenHeaderProvider>
    ),
  });
  const children = PATHS.map((p) => createRoute({ getParentRoute: () => root, path: p }));
  const router = createRouter({
    routeTree: root.addChildren(children),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const view = render(<RouterProvider router={router} />);
  await screen.findByRole("banner");
  return view;
}

async function renderAt(path: string) {
  const root = createRootRoute({ component: () => <TopBar /> });
  const children = PATHS.map((p) => createRoute({ getParentRoute: () => root, path: p }));
  const router = createRouter({
    routeTree: root.addChildren(children),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole("banner");
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T04:00:00Z"));
  store = baseStore();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("TopBar", () => {
  it("shows household name, role and the title, and no date line", async () => {
    await renderAt("/manager/pass");
    const pill = screen.getByRole("button", { name: /^Household: My Household/ });
    expect(within(pill).getByText("My Household")).toBeTruthy();
    expect(within(pill).getByText("Main manager")).toBeTruthy();
    expect(screen.queryByText("Tuesday, 1 December")).toBeNull();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Today");
    expect(screen.getByRole("button", { name: "About Today" })).toBeTruthy();
  });

  it.each([
    ["/manager/pass", "Today", en.dashboard.tipToday],
    ["/manager/schedule", "Schedule", en.dashboard.tipSchedule],
    ["/manager/pantry", "Pantry", en.dashboard.tipPantry],
    ["/manager/money", "Money", en.dashboard.tipMoney],
    ["/manager/people", "People", en.dashboard.tipPeople],
    ["/manager/plan", "Plans", en.dashboard.tipPlans],
  ])("titles %s as %s, with its help tip", async (path, title, tip) => {
    await renderAt(path);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
    fireEvent.click(screen.getByRole("button", { name: `About ${title}` }));
    expect(await screen.findByText(tip)).toBeTruthy();
  });

  it("shows no title or tip on a route it does not know, and does not crash", async () => {
    await renderAt("/manager/unknown");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("");
    expect(screen.queryByRole("button", { name: /^About / })).toBeNull();
  });

  it("shows initials from the manager's name on the account button", async () => {
    await renderAt("/manager/pass");
    expect(within(screen.getByRole("button", { name: "Account" })).getByText("HR")).toBeTruthy();
  });

  it("falls back to the email's first letter when the name is blank", async () => {
    store = baseStore({ currentAdmin: { name: "  " } });
    await renderAt("/manager/pass");
    expect(within(screen.getByRole("button", { name: "Account" })).getByText("H")).toBeTruthy();
  });

  it.each(["loading", "anon", "needs_bootstrap"])(
    "flashes no controls, date or household while the session is %s",
    async (status) => {
      store = baseStore({ status });
      await renderAt("/manager/pass");
      expect(screen.queryByRole("button", { name: "Account" })).toBeNull();
      expect(screen.queryByText("My Household")).toBeNull();
      expect(screen.queryByText("Tuesday, 1 December")).toBeNull();
    },
  );

  it("shows the offline pill only when offline (production build)", async () => {
    vi.stubEnv("DEV", false);
    await renderAt("/manager/pass");
    expect(screen.queryByRole("status")).toBeNull();
    cleanup();
    store = baseStore({}, true);
    await renderAt("/manager/pass");
    expect(screen.getByRole("status").textContent).toBe("Offline");
  });

  it("has no offline pill and a quiet simulate switch in a dev build", async () => {
    vi.stubEnv("DEV", true);
    await renderAt("/manager/pass");
    expect(screen.queryByRole("status")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Simulate offline" }));
    expect(store.setOfflineSimulated).toHaveBeenCalledWith(true);
  });

  it("hides the simulate switch in a production build", async () => {
    vi.stubEnv("DEV", false);
    await renderAt("/manager/pass");
    expect(screen.queryByRole("button", { name: /Simulate/ })).toBeNull();
  });

  it("truncates a very long household name instead of widening the header", async () => {
    const long = "Casa de la Familia Extraordinariamente Larga ".repeat(8).trim();
    store = baseStore({
      households: [{ id: "h1", name: long, role: "co_manager", isCurrent: true }],
    });
    await renderAt("/manager/pass");
    const name = screen.getByText(long);
    expect(name.className).toContain("truncate");
    expect(screen.getByText("Co-manager")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Account" })).toBeTruthy();
  });

  it("names the household and role without a button when it cannot switch", async () => {
    store = baseStore({ multiManager: false, households: [], adminType: "remote" });
    await renderAt("/manager/pass");
    expect(screen.getByText("My Household")).toBeTruthy();
    expect(screen.getByText("Remote manager")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Household:/ })).toBeNull();
  });
});

describe("TopBar slot", () => {
  const tabsPage = (
    <>
      <ScreenHeaderTitle title="Schedule from the page" />
      <ScreenHeaderTabs
        label="Sections"
        tabs={[
          { key: "plan", label: "Plan" },
          { key: "events", label: "Events" },
        ]}
        value="plan"
        onChange={() => {}}
      />
    </>
  );

  it("shows the page's title instead of the route fallback, so there is one h1", async () => {
    await renderWithPage("/manager/schedule", tabsPage);
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s.map((h) => h.textContent)).toEqual(["Schedule from the page"]);
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "About Schedule" })).toBeNull();
  });

  it("falls back to the route title when the page renders no header piece", async () => {
    await renderWithPage("/manager/pantry", null);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Pantry");
    expect(screen.getByRole("button", { name: "About Pantry" })).toBeTruthy();
  });

  it("brings the route title back when the page's header unmounts", async () => {
    const { rerender } = await renderWithPage("/manager/schedule", tabsPage);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Schedule from the page");
    // Same route tree, page removed.
    cleanup();
    await renderWithPage("/manager/schedule", null);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Schedule");
    void rerender;
  });

  it("drops the bottom padding for tabs so the underline sits on the header edge", async () => {
    await renderWithPage("/manager/schedule", tabsPage);
    const inner = screen.getByRole("banner").firstElementChild as HTMLElement;
    expect(inner.className).toContain("pb-0");
    cleanup();
    await renderWithPage("/manager/pass", null);
    expect((screen.getByRole("banner").firstElementChild as HTMLElement).className).toContain(
      "pb-11",
    );
  });
});

describe("TopBar over a page the plan locks (PlanGate, hm-31)", () => {
  afterEach(() => {
    act(() => resetPlan());
  });

  // The fallback AppShell gives the route until its page claims a header piece.
  const shellFallback = (path: string): HeaderFallback => {
    const info = screenInfoFor(path);
    return info?.shape ? { shape: info.shape, overlap: info.overlap } : null;
  };
  const placeholderBars = () => screen.getByRole("banner").querySelectorAll("span.h-2\\.5.w-14");

  it("Pantry on Free: the route title and its ?, and no sub-tab placeholders under it (PHC-01)", async () => {
    act(() => {
      changePlan("free", "monthly", []);
    });
    // Pantry's route shape is "tabs" (its sub-tabs); the locked page draws none.
    expect(shellFallback("/manager/pantry")?.shape).toBe("tabs");
    await renderWithPage(
      "/manager/pantry",
      <PlanGate feature="pantry">{null}</PlanGate>,
      shellFallback("/manager/pantry"),
    );
    // The lock card is on screen ...
    expect(screen.getByRole("status")).toBeTruthy();
    const banner = screen.getByRole("banner");
    // ... under the route title and its "?", as drawn ...
    expect(within(banner).getByRole("heading", { level: 1 }).textContent).toBe("Pantry");
    expect(within(banner).getByRole("button", { name: "About Pantry" })).toBeTruthy();
    // ... with no grey bars waiting for tabs that never come ...
    expect(placeholderBars()).toHaveLength(0);
    // ... and the card below the header, not over it (hm-31).
    const inner = banner.firstElementChild as HTMLElement;
    expect(inner.className.split(/\s+/)).toContain("pb-7");
  });

  it("Pantry on a plan with it: the page's own title and tabs replace the fallback", async () => {
    act(() => {
      changePlan("normal", "monthly", []);
    });
    await renderWithPage(
      "/manager/pantry",
      <PlanGate feature="pantry">
        <ScreenHeaderTitle title="Pantry from the page" />
        <ScreenHeaderTabs
          label="Sections"
          tabs={[
            { key: "pantry", label: "Pantry" },
            { key: "grocery", label: "Grocery list" },
          ]}
          value="pantry"
          onChange={() => {}}
        />
      </PlanGate>,
      shellFallback("/manager/pantry"),
    );
    const banner = screen.getByRole("banner");
    expect(within(banner).getByRole("heading", { level: 1 }).textContent).toBe(
      "Pantry from the page",
    );
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(placeholderBars()).toHaveLength(0);
  });
});

describe("TopBar page links (desktop side menu)", () => {
  const nav = () => screen.getByRole("navigation", { name: "Primary" });
  const links = () => within(nav()).getAllByRole("link");

  // Money is hidden for now (lib/money-section.ts): four pages, and no way in to Money.
  it("lists the four pages in order, in a labelled navigation, to the right routes", async () => {
    await renderAt("/manager/pass");
    expect(links().map((l) => l.textContent)).toEqual(["Today", "Schedule", "Pantry", "People"]);
    expect(links().map((l) => l.getAttribute("href"))).toEqual([
      "/manager/pass",
      "/manager/schedule",
      "/manager/pantry",
      "/manager/people",
    ]);
  });

  it.each(["/manager/pass", "/manager/people", "/manager/money", "/manager/plan"])(
    "has no link to Money anywhere in the header or side menu at %s",
    async (path) => {
      await renderAt(path);
      // The links live in the side menu, outside the banner: scan the whole bar.
      const hrefs = Array.from(document.body.querySelectorAll("a[href]")).map((a) =>
        a.getAttribute("href"),
      );
      expect(hrefs).toContain("/manager/pass");
      expect(hrefs.filter((h) => h?.includes("money"))).toEqual([]);
      expect(within(nav()).queryByRole("link", { name: "Money" })).toBeNull();
    },
  );

  it.each([
    ["/manager/pass", "Today"],
    ["/manager/schedule", "Schedule"],
    ["/manager/pantry", "Pantry"],
    ["/manager/people", "People"],
    ["/manager/people/detail", "People"],
  ])("marks exactly one link as the current page at %s", async (path, name) => {
    await renderAt(path);
    const current = links().filter((l) => l.getAttribute("aria-current") === "page");
    expect(current.map((l) => l.textContent)).toEqual([name]);
  });

  it.each(["/manager/plan", "/manager/money"])(
    "marks none on a page that is not in the bar (%s)",
    async (path) => {
      await renderAt(path);
      expect(links().filter((l) => l.hasAttribute("aria-current"))).toHaveLength(0);
    },
  );

  it("moves the mark when the page changes", async () => {
    await renderAt("/manager/pass");
    fireEvent.click(within(nav()).getByRole("link", { name: "People" }));
    await screen.findByRole("heading", { level: 1, name: "People" });
    const current = links().filter((l) => l.getAttribute("aria-current") === "page");
    expect(current.map((l) => l.textContent)).toEqual(["People"]);
  });

  it("has no page links before the session is signed in", async () => {
    store = baseStore({ status: "loading" });
    await renderAt("/manager/pass");
    expect(screen.queryByRole("navigation", { name: "Primary" })).toBeNull();
  });

  it("tabs through logo, the four links, the plan link, household, then the simulate switch and account", async () => {
    vi.stubEnv("DEV", true);
    await renderAt("/manager/pass");
    const tabbable = Array.from(document.body.querySelectorAll<HTMLElement>("a[href], button")).map(
      (el) => el.getAttribute("aria-label") ?? el.textContent?.trim(),
    );
    expect(tabbable).toEqual([
      "Linara",
      "Today",
      "Schedule",
      "Pantry",
      "People",
      "See plans",
      "Household: My Household. Switch household",
      "Simulate offline",
      "Account",
      "About Today",
    ]);
  });
});
