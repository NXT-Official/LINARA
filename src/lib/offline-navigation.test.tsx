// @vitest-environment jsdom
/**
 * F1: an offline click on a page whose code was never loaded must keep the
 * manager on the current page (state intact) with one toast, instead of the
 * router's reload-on-missing-module turning into the browser's "no internet"
 * page. Only the boundary is faked: the dynamic import (what Vite's code
 * splitting hands the router), navigator.onLine, fetch and the idle
 * scheduler. The router, its history, lazyRouteComponent and sonner are real.
 */
import {
  Link,
  Outlet,
  RouterProvider,
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  type AnyRouter,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { Toaster } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "@/locales/en/dashboard.json";

import { CODE_WAIT_MS, installOfflineNavigationGuard, useRouteWarmup } from "./offline-navigation";

const OFFLINE_TEXT = en.dashboard.offlinePageUnavailable;

window.scrollTo = () => {};

/** What the network is doing: `online` is the wire, `navigatorSays` what the browser reports. */
const net = {
  online: true,
  navigatorSays: true,
  /** A newer deployment replaced the chunks: the server answers, the old file 404s. */
  staleDeploy: false,
};

const moduleNotFound = (name: string) =>
  new TypeError(
    `Failed to fetch dynamically imported module: http://localhost:3000/assets/${name}-x1.js`,
  );

/** A code-split page, as the router plugin emits it: lazyRouteComponent(() => import(chunk)). */
function chunk(name: string, Page: () => React.ReactElement) {
  const importer = vi.fn(async () => {
    await Promise.resolve();
    if (!net.online || net.staleDeploy) throw moduleNotFound(name);
    return { default: Page };
  });
  return { importer, component: lazyRouteComponent(importer) };
}

function PassPage() {
  const [note, setNote] = useState("");
  return (
    <div>
      <h1>Today page</h1>
      <input aria-label="note" value={note} onChange={(e) => setNote(e.target.value)} />
    </div>
  );
}

let routers: AnyRouter[] = [];
let uninstalls: Array<() => void> = [];

function makeApp(opts: { guard?: boolean; warm?: { paths: string[]; enabled: boolean } } = {}) {
  const pantry = chunk("pantry", () => <h1>Pantry page</h1>);
  const money = chunk("money", () => <h1>Money page</h1>);

  function Warm({ paths, enabled }: { paths: string[]; enabled: boolean }) {
    useRouteWarmup(paths, enabled);
    return null;
  }

  const root = createRootRoute({
    component: () => (
      <div>
        <nav>
          <Link to="/manager/pass">Today</Link>
          <Link to="/manager/pantry">Pantry</Link>
          <Link to="/manager/money">Money</Link>
        </nav>
        {opts.warm && <Warm {...opts.warm} />}
        <Outlet />
      </div>
    ),
  });
  const routeTree = root.addChildren([
    createRoute({ getParentRoute: () => root, path: "/manager/pass", component: PassPage }),
    createRoute({
      getParentRoute: () => root,
      path: "/manager/pantry",
      component: pantry.component,
      errorComponent: () => <p>Pantry failed to load</p>,
    }),
    createRoute({ getParentRoute: () => root, path: "/manager/money", component: money.component }),
  ]);
  const router = createRouter({ routeTree, history: createBrowserHistory() }) as AnyRouter;
  routers.push(router);
  if (opts.guard !== false) uninstalls.push(installOfflineNavigationGuard(router));
  const view = render(
    <>
      <RouterProvider router={router} />
      <Toaster />
    </>,
  );
  return { router, pantry, money, view };
}

const reloadKeys = () =>
  Object.keys(sessionStorage).filter((k) => k.startsWith("tanstack_router_reload:"));

/** jsdom reports each location.reload() on its virtual console as an unimplemented navigation. */
let jsdomErrors: string[] = [];
const onJsdomError = (e: Error) => jsdomErrors.push(e.message);
const virtualConsole = (window as unknown as { _virtualConsole: NodeJS.EventEmitter })
  ._virtualConsole;
const reloadAttempts = () =>
  jsdomErrors.filter((m) => m.includes("navigation to another Document")).length;

let unhandled: unknown[] = [];
const onUnhandled = (reason: unknown) => unhandled.push(reason);

async function settle(ms = 50) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

async function openToday() {
  const app = makeApp();
  await screen.findByText("Today page");
  return app;
}

beforeEach(() => {
  net.online = true;
  net.navigatorSays = true;
  net.staleDeploy = false;
  sessionStorage.clear();
  window.history.replaceState(null, "", "/manager/pass");
  vi.spyOn(window.navigator, "onLine", "get").mockImplementation(() => net.navigatorSays);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      if (!net.online) throw new TypeError("Failed to fetch");
      return new Response(null, { status: 200 });
    }),
  );
  jsdomErrors = [];
  virtualConsole.on("jsdomError", onJsdomError);
  unhandled = [];
  process.on("unhandledRejection", onUnhandled);
});

afterEach(async () => {
  cleanup();
  for (const u of uninstalls) u();
  for (const r of routers) r.history.destroy();
  routers = [];
  uninstalls = [];
  process.off("unhandledRejection", onUnhandled);
  virtualConsole.off("jsdomError", onJsdomError);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function goOffline() {
  net.online = false;
  net.navigatorSays = false;
  window.dispatchEvent(new Event("offline"));
}
function goOnline() {
  net.online = true;
  net.navigatorSays = true;
  window.dispatchEvent(new Event("online"));
}

describe("offline click on a page whose code is not loaded", () => {
  it("stays on the current page with its input, shows one toast, never reloads", async () => {
    const { router, pantry } = await openToday();
    fireEvent.change(screen.getByLabelText("note"), { target: { value: "buy rice" } });
    goOffline();

    fireEvent.click(screen.getByText("Pantry"));

    await settle(200);
    // Today's F1: the URL moves to /pantry and the router calls location.reload().
    expect(reloadAttempts()).toBe(0);
    expect(window.location.pathname).toBe("/manager/pass");
    expect(router.state.location.pathname).toBe("/manager/pass");
    expect(await screen.findByText(OFFLINE_TEXT)).toBeTruthy();
    expect(screen.getAllByText(OFFLINE_TEXT)).toHaveLength(1);
    expect(screen.getByText("Today page")).toBeTruthy();
    expect((screen.getByLabelText("note") as HTMLInputElement).value).toBe("buy rice");
    expect(screen.queryByText("Pantry page")).toBeNull();
    // Known offline: no doomed request, for the chunk (a browser may remember
    // the failure) or the reachability check.
    expect(pantry.importer).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(reloadKeys()).toEqual([]);
    expect(reloadAttempts()).toBe(0);
    expect(unhandled).toEqual([]);
  });

  it("five rapid clicks: one toast, no navigation, no reload, no unhandled rejection", async () => {
    const { router } = await openToday();
    goOffline();

    const link = screen.getByText("Pantry");
    for (let i = 0; i < 5; i++) fireEvent.click(link);
    fireEvent.click(screen.getByText("Money"));

    expect(await screen.findByText(OFFLINE_TEXT)).toBeTruthy();
    await settle(100);
    expect(screen.getAllByText(OFFLINE_TEXT)).toHaveLength(1);
    expect(window.location.pathname).toBe("/manager/pass");
    expect(router.state.location.pathname).toBe("/manager/pass");
    expect(window.history.length).toBe(1);
    expect(reloadKeys()).toEqual([]);
    expect(reloadAttempts()).toBe(0);
    expect(unhandled).toEqual([]);
  });

  it("the browser says online but the network is gone: still stays with the toast", async () => {
    const { router, pantry } = await openToday();
    net.online = false; // navigator.onLine still true (dead Wi-Fi)

    fireEvent.click(screen.getByText("Pantry"));

    expect(await screen.findByText(OFFLINE_TEXT)).toBeTruthy();
    await settle();
    expect(window.location.pathname).toBe("/manager/pass");
    expect(router.state.location.pathname).toBe("/manager/pass");
    // The server did not answer, so the chunk was never requested (Chromium
    // would remember that failure until a reload).
    expect(pantry.importer).not.toHaveBeenCalled();
    expect(reloadKeys()).toEqual([]);
    expect(reloadAttempts()).toBe(0);
    expect(unhandled).toEqual([]);
  });

  it("a page already opened in this tab still opens offline, with no toast", async () => {
    await openToday();
    fireEvent.click(screen.getByText("Pantry"));
    expect(await screen.findByText("Pantry page")).toBeTruthy();
    fireEvent.click(screen.getByText("Today"));
    expect(await screen.findByText("Today page")).toBeTruthy();

    goOffline();
    fireEvent.click(screen.getByText("Pantry"));

    expect(await screen.findByText("Pantry page")).toBeTruthy();
    expect(window.location.pathname).toBe("/manager/pantry");
    expect(screen.queryByText(OFFLINE_TEXT)).toBeNull();
  });

  it("never asks 'leave site?' on unload (the guard is not a beforeunload blocker)", async () => {
    await openToday();
    const ev = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(false);
  });
});

describe("back online", () => {
  it("offline click, then online: the same click opens the page", async () => {
    const { router } = await openToday();
    goOffline();
    fireEvent.click(screen.getByText("Pantry"));
    expect(await screen.findByText(OFFLINE_TEXT)).toBeTruthy();

    goOnline();
    fireEvent.click(screen.getByText("Pantry"));

    expect(await screen.findByText("Pantry page")).toBeTruthy();
    expect(window.location.pathname).toBe("/manager/pantry");
    expect(router.state.location.pathname).toBe("/manager/pantry");
    expect(reloadKeys()).toEqual([]);
  });

  it("the network drops mid-import: toast, and the import is tried again once back", async () => {
    const { router, pantry } = await openToday();
    // The server answered, then the line went while the chunk was coming.
    pantry.importer.mockImplementationOnce(async () => {
      net.online = false;
      throw moduleNotFound("pantry");
    });
    fireEvent.click(screen.getByText("Pantry"));
    expect(await screen.findByText(OFFLINE_TEXT)).toBeTruthy();
    await settle();
    expect(router.state.location.pathname).toBe("/manager/pass");
    expect(reloadAttempts()).toBe(0);
    const failedCalls = pantry.importer.mock.calls.length;
    expect(failedCalls).toBe(1);

    net.online = true;
    fireEvent.click(screen.getByText("Pantry"));

    expect(await screen.findByText("Pantry page")).toBeTruthy();
    expect(pantry.importer.mock.calls.length).toBeGreaterThan(failedCalls);
    expect(window.location.pathname).toBe("/manager/pantry");
    expect(reloadKeys()).toEqual([]);
  });
});

describe("online, but the chunk is gone (a newer deployment)", () => {
  it("keeps the router's single reload, and a second failure in the same tab does not reload again", async () => {
    await openToday();
    net.staleDeploy = true;

    fireEvent.click(screen.getByText("Pantry"));

    await waitFor(() => expect(reloadKeys()).toHaveLength(1));
    await settle();
    expect(reloadAttempts()).toBe(1);
    expect(screen.queryByText(OFFLINE_TEXT)).toBeNull();

    // The reload brings a "new document" in the same tab (same sessionStorage),
    // and the chunk is still missing: the error page, not a second reload.
    cleanup();
    for (const r of routers) r.history.destroy();
    routers = [];
    window.history.replaceState(null, "", "/manager/pass");
    makeApp();
    await screen.findByText("Today page");
    fireEvent.click(screen.getByText("Pantry"));

    expect(await screen.findByText("Pantry failed to load")).toBeTruthy();
    expect(reloadAttempts()).toBe(1);
    expect(reloadKeys()).toHaveLength(1);
    expect(screen.queryByText(OFFLINE_TEXT)).toBeNull();
    expect(unhandled).toEqual([]);
  });
});

describe("rapid navigation while online", () => {
  it("the last click wins even when an earlier page's code arrives later", async () => {
    const { router, pantry } = await openToday();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    pantry.importer.mockImplementationOnce(async () => {
      await gate;
      return { default: () => <h1>Pantry page</h1> };
    });

    fireEvent.click(screen.getByText("Pantry")); // slow
    await waitFor(() => expect(pantry.importer).toHaveBeenCalled()); // its chunk is on the way
    fireEvent.click(screen.getByText("Money")); // fast, clicked last
    expect(await screen.findByText("Money page")).toBeTruthy();

    release();
    await settle(100);
    expect(window.location.pathname).toBe("/manager/money");
    expect(router.state.location.pathname).toBe("/manager/money");
    expect(screen.getByText("Money page")).toBeTruthy();
  });

  it("a page whose code is slow to arrive: the click is not swallowed, the router takes over", async () => {
    const { router, pantry } = await openToday();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    pantry.importer.mockImplementation(async () => {
      await gate;
      return { default: () => <h1>Pantry page</h1> };
    });

    fireEvent.click(screen.getByText("Pantry"));
    await settle(500);
    expect(router.state.location.pathname).toBe("/manager/pass"); // still waiting for the code

    await waitFor(() => expect(window.location.pathname).toBe("/manager/pantry"), {
      timeout: CODE_WAIT_MS + 1000,
    });
    release();
    expect(await screen.findByText("Pantry page")).toBeTruthy();
    expect(screen.queryByText(OFFLINE_TEXT)).toBeNull();
    expect(reloadKeys()).toEqual([]);
  });
});

describe("warm-up of the main pages", () => {
  type IdleCb = (d: { didTimeout: boolean; timeRemaining: () => number }) => void;
  let idle: Map<number, IdleCb>;
  let nextId: number;
  let requestIdle: ReturnType<typeof vi.fn>;
  let cancelIdle: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    idle = new Map();
    nextId = 1;
    requestIdle = vi.fn((cb: IdleCb) => {
      const id = nextId++;
      idle.set(id, cb);
      return id;
    });
    cancelIdle = vi.fn((id: number) => idle.delete(id));
    vi.stubGlobal("requestIdleCallback", requestIdle);
    vi.stubGlobal("cancelIdleCallback", cancelIdle);
  });

  async function runIdle() {
    const cbs = [...idle.values()];
    idle.clear();
    await act(async () => {
      for (const cb of cbs) cb({ didTimeout: false, timeRemaining: () => 50 });
    });
    await settle();
  }

  it("signed in and online: the pages' code is loaded on idle, so they then open offline", async () => {
    const { pantry, money } = makeApp({
      warm: { paths: ["/manager/pantry", "/manager/money"], enabled: true },
    });
    await screen.findByText("Today page");
    expect(pantry.importer).not.toHaveBeenCalled();

    await runIdle();
    expect(pantry.importer).toHaveBeenCalled();
    expect(money.importer).toHaveBeenCalled();

    goOffline();
    fireEvent.click(screen.getByText("Money"));
    expect(await screen.findByText("Money page")).toBeTruthy();
    expect(window.location.pathname).toBe("/manager/money");
    expect(screen.queryByText(OFFLINE_TEXT)).toBeNull();
  });

  it("not enabled (signed out or offline): nothing is scheduled or fetched", async () => {
    const { pantry, money } = makeApp({
      warm: { paths: ["/manager/pantry", "/manager/money"], enabled: false },
    });
    await screen.findByText("Today page");
    await settle();
    expect(requestIdle).not.toHaveBeenCalled();
    expect(pantry.importer).not.toHaveBeenCalled();
    expect(money.importer).not.toHaveBeenCalled();
  });

  it("Data Saver on: nothing is scheduled or fetched", async () => {
    Object.defineProperty(navigator, "connection", {
      configurable: true,
      value: { saveData: true },
    });
    try {
      const { pantry } = makeApp({
        warm: { paths: ["/manager/pantry", "/manager/money"], enabled: true },
      });
      await screen.findByText("Today page");
      await settle();
      expect(requestIdle).not.toHaveBeenCalled();
      expect(pantry.importer).not.toHaveBeenCalled();
    } finally {
      delete (navigator as { connection?: unknown }).connection;
    }
  });

  it("the network drops before idle: nothing is imported, nothing shown, and the click works once back", async () => {
    const { pantry, money } = makeApp({
      warm: { paths: ["/manager/pantry", "/manager/money"], enabled: true },
    });
    await screen.findByText("Today page");
    net.online = false; // the browser has not noticed yet

    await runIdle();
    expect(pantry.importer).not.toHaveBeenCalled();
    expect(money.importer).not.toHaveBeenCalled();
    expect(screen.queryByText(OFFLINE_TEXT)).toBeNull();
    expect(unhandled).toEqual([]);
    expect(reloadKeys()).toEqual([]);

    net.online = true;
    fireEvent.click(screen.getByText("Pantry"));
    expect(await screen.findByText("Pantry page")).toBeTruthy();
    expect(reloadKeys()).toEqual([]);
  });

  it("the network drops mid warm-up: silent, no unhandled rejection, the click works once back", async () => {
    const { pantry, money } = makeApp({
      warm: { paths: ["/manager/pantry", "/manager/money"], enabled: true },
    });
    await screen.findByText("Today page");
    pantry.importer.mockImplementationOnce(async () => {
      net.online = false; // gone while this chunk was coming; the browser has not noticed
      throw moduleNotFound("pantry");
    });

    await runIdle();
    expect(pantry.importer).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(OFFLINE_TEXT)).toBeNull();
    expect(unhandled).toEqual([]);
    expect(reloadKeys()).toEqual([]);

    net.online = true;
    fireEvent.click(screen.getByText("Pantry"));
    expect(await screen.findByText("Pantry page")).toBeTruthy();
    expect(money.importer.mock.calls.length).toBeLessThanOrEqual(1);
    expect(reloadKeys()).toEqual([]);
  });

  it("unmounting before idle cancels the idle callback and fetches nothing", async () => {
    const { pantry, money, view } = makeApp({
      warm: { paths: ["/manager/pantry", "/manager/money"], enabled: true },
    });
    await screen.findByText("Today page");
    expect(requestIdle).toHaveBeenCalledTimes(1);
    const id = requestIdle.mock.results[0]!.value as number;

    view.unmount();

    expect(cancelIdle).toHaveBeenCalledWith(id);
    await runIdle(); // nothing left to run
    expect(pantry.importer).not.toHaveBeenCalled();
    expect(money.importer).not.toHaveBeenCalled();
  });

  it("unmounting mid warm-up stops before the next page's code", async () => {
    const { pantry, money, view } = makeApp({
      warm: { paths: ["/manager/pantry", "/manager/money"], enabled: true },
    });
    await screen.findByText("Today page");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    pantry.importer.mockImplementationOnce(async () => {
      await gate;
      return { default: () => <h1>Pantry page</h1> };
    });

    await runIdle();
    expect(pantry.importer).toHaveBeenCalledTimes(1);
    view.unmount();
    release();
    await settle();

    expect(money.importer).not.toHaveBeenCalled();
    expect(unhandled).toEqual([]);
  });

  it("without requestIdleCallback it falls back to a timer; unmount before it fires fetches nothing", async () => {
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.stubGlobal("cancelIdleCallback", undefined);
    const { pantry, view } = makeApp({ warm: { paths: ["/manager/pantry"], enabled: true } });
    await screen.findByText("Today page");
    view.unmount();
    await settle(2500);
    expect(pantry.importer).not.toHaveBeenCalled();
  });

  it("the timer fallback does warm the code when left mounted", async () => {
    vi.stubGlobal("requestIdleCallback", undefined);
    vi.stubGlobal("cancelIdleCallback", undefined);
    const { pantry } = makeApp({ warm: { paths: ["/manager/pantry"], enabled: true } });
    await screen.findByText("Today page");
    await waitFor(() => expect(pantry.importer).toHaveBeenCalled(), { timeout: 4000 });
  });
});
