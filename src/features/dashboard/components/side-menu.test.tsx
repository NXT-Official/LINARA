// @vitest-environment jsdom
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

type Store = Record<string, unknown>;
let store: Store;
vi.mock("@/features/dashboard/app-store-context", async (orig) => ({
  ...(await orig<typeof import("@/features/dashboard/app-store-context")>()),
  useAppStores: () => store,
}));
let owner = true;
let live = true;
let planStatus = "active";
vi.mock("@/features/plan/plan.store", async (orig) => {
  const real = await orig<typeof import("@/features/plan/plan.store")>();
  return {
    ...real,
    usePlan: () => ({
      ...real.getPlanState(),
      owner,
      live,
      known: live,
      usage: { households: 1, kasambahay: 0, co_managers: 0 },
      subscription: { ...real.getPlanState().subscription, planId: "free", status: planStatus },
    }),
  };
});

import { ScreenHeaderProvider } from "@/components/shared/screen-header";

import { TopBar } from "./top-bar";

window.scrollTo = () => {};
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const PATHS = ["/manager/pass", "/manager/schedule", "/manager/pantry", "/manager/people"];

function baseStore(over: Record<string, unknown> = {}): Store {
  return {
    isOnline: true,
    invites: { invites: [] },
    isOfflineSimulated: false,
    setOfflineSimulated: vi.fn(),
    session: {
      status: "authed",
      token: "h.e30.s",
      currentAdmin: { name: "Hal Rosa" },
      admins: [],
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

async function renderAt(path: string) {
  const root = createRootRoute({
    component: () => (
      <ScreenHeaderProvider>
        <TopBar />
      </ScreenHeaderProvider>
    ),
  });
  const children = PATHS.map((p) => createRoute({ getParentRoute: () => root, path: p }));
  const router = createRouter({
    routeTree: root.addChildren(children),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole("banner");
}

const menu = () => document.querySelector<HTMLElement>("[data-side-menu]");

beforeEach(() => {
  owner = true;
  live = true;
  planStatus = "active";
  store = baseStore();
});
afterEach(cleanup);

describe("Side menu (desktop shell)", () => {
  it("holds the logo and the page links, outside the top band", async () => {
    await renderAt("/manager/pass");
    const side = menu();
    expect(side).not.toBeNull();
    const nav = screen.getByRole("navigation", { name: "Primary" });
    expect(side!.contains(nav)).toBe(true);
    const banner = screen.getByRole("banner");
    expect(banner.contains(nav)).toBe(false);
    expect(banner.contains(side)).toBe(false);
    expect(within(side!).getByRole("link", { name: "Linara" }).getAttribute("href")).toBe(
      "/manager/pass",
    );
    expect(within(banner).queryByRole("link")).toBeNull();
  });

  it("keeps the household switcher and the account button in the top band", async () => {
    await renderAt("/manager/pass");
    const banner = screen.getByRole("banner");
    expect(within(banner).getByRole("button", { name: /^Household: My Household/ })).toBeTruthy();
    expect(within(banner).getByRole("button", { name: "Account" })).toBeTruthy();
    expect(within(menu()!).queryByRole("button", { name: "Account" })).toBeNull();
  });

  it("lists the pages from MANAGER_NAV in order with their routes and no Money", async () => {
    await renderAt("/manager/schedule");
    const links = within(screen.getByRole("navigation", { name: "Primary" })).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(["Today", "Schedule", "Pantry", "People"]);
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/manager/pass",
      "/manager/schedule",
      "/manager/pantry",
      "/manager/people",
    ]);
    expect(links.filter((l) => l.getAttribute("aria-current") === "page")).toHaveLength(1);
    expect(links[1].getAttribute("aria-current")).toBe("page");
    expect(menu()!.querySelector('a[href*="money"]')).toBeNull();
  });

  it("tabs through the logo and links first, then the household, then the right-hand controls", async () => {
    await renderAt("/manager/pass");
    const order = Array.from(document.body.querySelectorAll<HTMLElement>("a[href], button")).map(
      (el) => el.getAttribute("aria-label") ?? el.textContent?.trim(),
    );
    const at = (s: string) => order.findIndex((x) => x?.startsWith(s));
    expect(at("Linara")).toBeLessThan(at("Today"));
    expect(at("People")).toBeLessThan(at("Household:"));
    expect(at("Household:")).toBeLessThan(at("Account"));
  });

  describe("plan block", () => {
    it("shows the plan name and a See plans link to the main manager", async () => {
      await renderAt("/manager/pass");
      const side = menu()!;
      expect(within(side).getByText("Your plan")).toBeTruthy();
      expect(within(side).getByText("Free")).toBeTruthy();
      expect(within(side).getByRole("link", { name: "See plans" }).getAttribute("href")).toBe(
        "/manager/plan",
      );
    });

    it.each([
      ["past_due", "Payment didn't go through"],
      ["restricted", "Payment overdue"],
    ])("says when a %s plan needs a look, and nothing when it is fine", async (status, text) => {
      planStatus = status;
      await renderAt("/manager/pass");
      expect(within(menu()!).getByText(text)).toBeTruthy();
      cleanup();
      planStatus = "active";
      await renderAt("/manager/pass");
      expect(within(menu()!).queryByText(text)).toBeNull();
      cleanup();
      // Before the real plan is in, the sample one never warns.
      planStatus = status;
      live = false;
      await renderAt("/manager/pass");
      expect(within(menu()!).queryByText(text)).toBeNull();
    });

    it("shows the link but not the sample plan's name before the real plan loads", async () => {
      live = false;
      await renderAt("/manager/pass");
      const side = menu()!;
      expect(within(side).getByRole("link", { name: "See plans" })).toBeTruthy();
      expect(within(side).queryByText(/Your plan/)).toBeNull();
      expect(within(side).queryByText(/Free/)).toBeNull();
    });

    it.each([["co"], ["remote"], [null]])(
      "shows nothing to a %s admin before the plan loads",
      async (adminType) => {
        live = false;
        store = baseStore({ adminType });
        await renderAt("/manager/pass");
        expect(within(menu()!).queryByRole("link", { name: "See plans" })).toBeNull();
        expect(within(menu()!).queryByText(/Your plan/)).toBeNull();
      },
    );

    it("trusts the loaded owner flag over the admin type", async () => {
      owner = false;
      await renderAt("/manager/pass");
      expect(within(menu()!).queryByRole("link", { name: "See plans" })).toBeNull();
      expect(within(menu()!).queryByText(/Your plan/)).toBeNull();
    });
  });

  it.each(["loading", "anon", "needs_bootstrap"])(
    "has no page links and no plan block while the session is %s",
    async (status) => {
      store = baseStore({ status });
      await renderAt("/manager/pass");
      expect(screen.queryByRole("navigation", { name: "Primary" })).toBeNull();
      expect(within(menu()!).queryByRole("link", { name: "See plans" })).toBeNull();
      expect(within(menu()!).queryByRole("link", { name: "Today" })).toBeNull();
    },
  );

  it("holds the menu's size with an inert, hidden copy of the links while the session loads", async () => {
    store = baseStore({ status: "loading" });
    await renderAt("/manager/pass");
    const ghost = menu()!.querySelector<HTMLElement>("[aria-hidden][inert]");
    expect(ghost).not.toBeNull();
    expect(ghost!.textContent).toContain("Today");
    expect(ghost!.textContent).toContain("People");
    expect(ghost!.querySelector("a")).toBeNull();
  });
});
