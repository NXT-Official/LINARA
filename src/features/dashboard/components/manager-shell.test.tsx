// @vitest-environment jsdom
/**
 * ManagerShell warms the code of the five main pages (F1) only for a settled,
 * signed-in session that is online. Boundary fakes only: the dynamic imports
 * (the route chunks), the idle scheduler, and the app store's session/online
 * values the shell reads.
 */
import {
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from "@tanstack/react-router";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));
vi.mock("@/features/plan/hooks/use-plan-account", () => ({ usePlanAccount: () => {} }));

type Store = { session: { status: string }; isOnline: boolean };
let store: Store;
vi.mock("@/features/dashboard/app-store-context", async (orig) => ({
  ...(await orig<typeof import("@/features/dashboard/app-store-context")>()),
  useAppStores: () => store,
}));

import { MANAGER_NAV } from "../nav.constants";
import { ManagerShell } from "./manager-shell";

window.scrollTo = () => {};

type IdleCb = (d: { didTimeout: boolean; timeRemaining: () => number }) => void;
let idle: Map<number, IdleCb>;
let requestIdle: ReturnType<typeof vi.fn>;

beforeEach(() => {
  idle = new Map();
  let id = 1;
  requestIdle = vi.fn((cb: IdleCb) => {
    idle.set(id, cb);
    return id++;
  });
  vi.stubGlobal("requestIdleCallback", requestIdle);
  vi.stubGlobal("cancelIdleCallback", (n: number) => idle.delete(n));
  // The network: our server answers.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(null, { status: 200 })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function renderShell(status: string, isOnline: boolean) {
  store = { session: { status }, isOnline };
  const importers = new Map<string, ReturnType<typeof vi.fn>>();
  const root = createRootRoute({
    component: () => (
      <ManagerShell>
        <Outlet />
      </ManagerShell>
    ),
  });
  const children = MANAGER_NAV.flatMap(({ to }) => (to ? [to] : [])).map((to) => {
    const importer = vi.fn(async () => ({ default: () => <h1>{`page ${to}`}</h1> }));
    importers.set(to, importer);
    return createRoute({
      getParentRoute: () => root,
      path: to,
      component: lazyRouteComponent(importer),
    });
  });
  const router = createRouter({
    routeTree: root.addChildren(children),
    history: createMemoryHistory({ initialEntries: ["/manager/pass"] }),
  });
  render(<RouterProvider router={router} />);
  await screen.findByText("page /manager/pass");
  return importers;
}

async function runIdle() {
  const cbs = [...idle.values()];
  idle.clear();
  await act(async () => {
    for (const cb of cbs) cb({ didTimeout: false, timeRemaining: () => 50 });
    await new Promise((r) => setTimeout(r, 30));
  });
}

const others = (importers: Map<string, ReturnType<typeof vi.fn>>) =>
  [...importers].filter(([to]) => to !== "/manager/pass").map(([, fn]) => fn);

describe("ManagerShell warm-up", () => {
  it("signed in and online: the other main pages' code is loaded on idle", async () => {
    const importers = await renderShell("authed", true);
    for (const fn of others(importers)) expect(fn).not.toHaveBeenCalled();
    expect(requestIdle).toHaveBeenCalledTimes(1);

    await runIdle();

    for (const fn of others(importers)) expect(fn).toHaveBeenCalledTimes(1);
  });

  for (const [status, online] of [
    ["loading", true],
    ["anon", true],
    ["needs_bootstrap", true],
    ["authed", false],
  ] as const) {
    it(`session ${status}, ${online ? "online" : "offline"}: nothing is scheduled or fetched`, async () => {
      const importers = await renderShell(status, online);
      await runIdle();
      expect(requestIdle).not.toHaveBeenCalled();
      for (const fn of others(importers)) expect(fn).not.toHaveBeenCalled();
    });
  }
});
