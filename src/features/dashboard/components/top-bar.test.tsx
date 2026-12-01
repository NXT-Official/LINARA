// @vitest-environment jsdom
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
  it("shows household name, role, date and the title", async () => {
    await renderAt("/manager/pass");
    const pill = screen.getByRole("button", { name: /^Household: My Household/ });
    expect(within(pill).getByText("My Household")).toBeTruthy();
    expect(within(pill).getByText("Primary manager")).toBeTruthy();
    expect(screen.getByText("Tuesday, 1 December")).toBeTruthy();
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

describe("TopBar date line past midnight", () => {
  const setVisibility = (state: "visible" | "hidden") => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  async function mountAt(local: Date) {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(local);
    const root = createRootRoute({ component: () => <TopBar /> });
    const router = createRouter({
      routeTree: root.addChildren([
        createRoute({ getParentRoute: () => root, path: "/manager/pass" }),
      ]),
      history: createMemoryHistory({ initialEntries: ["/manager/pass"] }),
    });
    render(<RouterProvider router={router} />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByRole("banner")).toBeTruthy();
  }
  afterEach(() => {
    setVisibility("visible");
    delete (document as unknown as Record<string, unknown>).visibilityState;
  });

  it("rolls the date over at the next midnight without a reload", async () => {
    await mountAt(new Date(2026, 11, 1, 23, 59, 0));
    expect(screen.getByText("Tuesday, 1 December")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByText("Tuesday, 1 December")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(32_000);
    });
    expect(screen.getByText("Wednesday, 2 December")).toBeTruthy();
    // And it keeps going: the next midnight is armed again.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    });
    expect(screen.getByText("Thursday, 3 December")).toBeTruthy();
  });

  it("recomputes when the page becomes visible again, and not while hidden", async () => {
    await mountAt(new Date(2026, 11, 1, 22, 0, 0));
    expect(screen.getByText("Tuesday, 1 December")).toBeTruthy();
    // The phone slept: the clock moved on but no timer fired.
    vi.setSystemTime(new Date(2026, 11, 2, 9, 0, 0));
    await act(async () => setVisibility("hidden"));
    expect(screen.getByText("Tuesday, 1 December")).toBeTruthy();
    await act(async () => setVisibility("visible"));
    expect(screen.getByText("Wednesday, 2 December")).toBeTruthy();
  });

  it("clears its timer and listener on unmount", async () => {
    await mountAt(new Date(2026, 11, 1, 23, 59, 0));
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
    // A visibility event after unmount must not throw or set state.
    expect(() => setVisibility("visible")).not.toThrow();
  });
});
