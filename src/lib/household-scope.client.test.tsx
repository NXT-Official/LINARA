// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The browser's half of the stale-tab fix, attacked from the outside:
 * what the server functions receive (the transport is the boundary, so the
 * server functions are mocked), what the manager sees, and where the page
 * goes. The hooks, the middleware and the queue replay are the real code.
 */

const H1 = "10000000-0000-4000-8000-000000000001";
const H2 = "10000000-0000-4000-8000-000000000002";

const server = vi.hoisted(() => ({
  profileHousehold: "10000000-0000-4000-8000-000000000001" as string | null,
  households: [] as { household_id: string; name: string; role: string; is_current: boolean }[],
  profileCalls: 0,
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/i18n/locale-cookie", () => ({
  readLocale: () => "en",
  writeLocale: () => {},
  localeFromCookies: () => "en",
}));
vi.mock("@/features/people/people.actions", () => ({
  getManagerProfileFn: vi.fn(async () => {
    server.profileCalls++;
    return server.profileHousehold
      ? {
          status: "authed",
          userId: "u1",
          householdId: server.profileHousehold,
          fullName: "Ben Cruz",
          userType: "primary_manager",
          timeZone: "Asia/Manila",
        }
      : { status: "needs_bootstrap", userId: "u1" };
  }),
  refreshManagerSessionFn: vi.fn(),
  resolveManagerLoginFn: vi.fn(),
  finishBootstrapFn: vi.fn(),
}));
vi.mock("@/features/people/household.actions", () => ({
  listMyHouseholdsFn: vi.fn(async () => ({
    available: true,
    households: server.households.map((h) => ({
      id: h.household_id,
      name: h.name,
      role: h.role,
      isCurrent: h.is_current,
    })),
  })),
  managerRosterFn: vi.fn(async () => ({ available: true, managers: [] })),
  switchHouseholdFn: vi.fn(),
  createHouseholdFn: vi.fn(),
  claimManagerInviteFn: vi.fn(),
  leaveHouseholdFn: vi.fn(),
  setManagerRoleFn: vi.fn(),
  removeManagerFn: vi.fn(),
}));

import { useSession } from "@/features/people/hooks/use-session";
import {
  RELOAD_DELAY_MS,
  getLoadedHousehold,
  resetHouseholdScopeForTests,
  setLoadedHousehold,
} from "./household-scope";
import { sendShownHousehold } from "./household-scope.middleware";
import { newQueueItem, replayQueue, type OfflineQueueItem } from "./offline-queue";

const MESSAGE = "You switched to QA Test Household on another device. This page will reload.";
const refused = () =>
  Object.assign(new Error(MESSAGE), {
    code: "HOUSEHOLD_CHANGED",
    householdId: H2,
    householdName: "QA Test Household",
  });

const nav = { assign: vi.fn(), reload: vi.fn() };
const realLocation = window.location;

const notices = () => [...document.querySelectorAll("dialog[data-household-changed]")];

beforeEach(() => {
  resetHouseholdScopeForTests();
  document.body.innerHTML = "";
  document.head.querySelectorAll("style[data-household-changed]").forEach((s) => s.remove());
  window.localStorage.clear();
  nav.assign.mockReset();
  nav.reload.mockReset();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...realLocation, assign: nav.assign, reload: nav.reload },
  });
  server.profileHousehold = H1;
  server.profileCalls = 0;
  server.households = [
    { household_id: H1, name: "QA Second House", role: "primary_manager", is_current: true },
    { household_id: H2, name: "QA Test Household", role: "primary_manager", is_current: false },
  ];
  toast.error.mockReset();
  toast.success.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
});

describe("what every server function call sends", () => {
  it("sends nothing before a household has loaded (the server treats it as a legacy tab)", async () => {
    const next = vi.fn(async () => "ok");
    await sendShownHousehold({ next });
    expect(next).toHaveBeenCalledWith(undefined);
  });

  it("sends the household this tab loaded, once useSession has entered it", async () => {
    window.localStorage.setItem("linara_manager_token", "tok");
    const hook = renderHook(() => useSession());
    await act(async () => {});
    expect(hook.result.current.status).toBe("authed");
    expect(getLoadedHousehold()).toBe(H1);

    const next = vi.fn(async () => "ok");
    await expect(sendShownHousehold({ next })).resolves.toBe("ok");
    expect(next).toHaveBeenCalledWith({ sendContext: { shownHouseholdId: H1 } });
  });

  it("keeps sending the household the tab loaded, even after the account moves elsewhere", async () => {
    window.localStorage.setItem("linara_manager_token", "tok");
    renderHook(() => useSession());
    await act(async () => {});
    server.profileHousehold = H2; // switched on the phone; this tab hasn't noticed yet
    const next = vi.fn(async () => "ok");
    await sendShownHousehold({ next });
    expect(next).toHaveBeenCalledWith({ sendContext: { shownHouseholdId: H1 } });
  });

  it("stops sending a household once signed out", async () => {
    window.localStorage.setItem("linara_manager_token", "tok");
    const hook = renderHook(() => useSession());
    await act(async () => {});
    act(() => hook.result.current.logOut());
    expect(getLoadedHousehold()).toBeNull();
  });
});

describe("when the server refuses with HOUSEHOLD_CHANGED", () => {
  it("passes the error on (nothing is kept as saved), shows one notice, re-enters once", async () => {
    vi.useFakeTimers();
    setLoadedHousehold(H1);
    const next = vi.fn(async () => {
      throw refused();
    });
    // A burst: three writes refused at once (or a page of automatic ones).
    const results = await Promise.allSettled([
      sendShownHousehold({ next }),
      sendShownHousehold({ next }),
      sendShownHousehold({ next }),
    ]);
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    expect(notices()).toHaveLength(1);
    expect(notices()[0].textContent).toBe(MESSAGE);
    expect(nav.assign).not.toHaveBeenCalled(); // the message is read first

    vi.advanceTimersByTime(RELOAD_DELAY_MS);
    expect(nav.assign).toHaveBeenCalledTimes(1);
    expect(nav.assign).toHaveBeenCalledWith("/manager/pass");
    expect(window.localStorage.getItem("linara_manager_household_id")).toBe(H2);

    // More refusals after the notice: still one notice, still one re-entry.
    await sendShownHousehold({ next }).catch(() => undefined);
    vi.advanceTimersByTime(RELOAD_DELAY_MS * 3);
    expect(notices()).toHaveLength(1);
    expect(nav.assign).toHaveBeenCalledTimes(1);
  });

  it("an account left with no household re-enters with none (set-up), with the plain message", async () => {
    vi.useFakeTimers();
    setLoadedHousehold(H1);
    window.localStorage.setItem("linara_manager_household_id", H1);
    const next = vi.fn(async () => {
      throw Object.assign(new Error("x"), {
        code: "HOUSEHOLD_CHANGED",
        householdId: null,
        householdName: null,
      });
    });
    await sendShownHousehold({ next }).catch(() => undefined);
    expect(notices()[0].textContent).toBe(
      "You switched households on another device. This page will reload.",
    );
    vi.advanceTimersByTime(RELOAD_DELAY_MS);
    expect(window.localStorage.getItem("linara_manager_household_id")).toBeNull();
    expect(nav.assign).toHaveBeenCalledWith("/manager/pass");
  });

  it.each([
    ["any other error", new Error("Couldn't save that.")],
    ["a look-alike code", Object.assign(new Error("x"), { code: "household_changed" })],
    ["a string", "HOUSEHOLD_CHANGED"],
    ["null", null],
  ])("leaves %s alone: no notice, no reload", async (_label, err) => {
    vi.useFakeTimers();
    setLoadedHousehold(H1);
    await sendShownHousehold({ next: async () => Promise.reject(err) }).catch(() => undefined);
    vi.advanceTimersByTime(RELOAD_DELAY_MS * 2);
    expect(notices()).toHaveLength(0);
    expect(nav.assign).not.toHaveBeenCalled();
  });

  it("the screen's own 'couldn't save' toasts don't show over it: one message on screen", async () => {
    const toaster = document.createElement("ol");
    toaster.setAttribute("data-sonner-toaster", "");
    toaster.textContent = "The pantry item wasn't added.";
    document.body.append(toaster);
    expect(getComputedStyle(toaster).display).not.toBe("none");
    setLoadedHousehold(H1);
    await sendShownHousehold({ next: async () => Promise.reject(refused()) }).catch(() => {});
    expect(getComputedStyle(toaster).display).toBe("none");
    expect(notices()).toHaveLength(1);
  });

  it("Escape doesn't dismiss the notice: the reload is coming either way", async () => {
    setLoadedHousehold(H1);
    await sendShownHousehold({ next: async () => Promise.reject(refused()) }).catch(() => {});
    const cancel = new Event("cancel", { cancelable: true });
    notices()[0].dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
  });
});

describe("noticing a switch made on another device", () => {
  async function signedIn() {
    window.localStorage.setItem("linara_manager_token", "tok");
    const hook = renderHook(() => useSession());
    await act(async () => {});
    expect(hook.result.current.status).toBe("authed");
    await act(async () => {}); // households and managers load
    server.profileCalls = 0;
    return hook;
  }
  const fire = (target: EventTarget, type: string) =>
    act(async () => {
      target.dispatchEvent(new Event(type));
    });

  it("checks when the window gets focus", async () => {
    await signedIn();
    await fire(window, "focus");
    expect(server.profileCalls).toBe(1);
  });

  it("checks when the page is shown again (back/forward cache)", async () => {
    await signedIn();
    await fire(window, "pageshow");
    expect(server.profileCalls).toBe(1);
  });

  it("checks on visibilitychange even right after loading (no 30 s skip)", async () => {
    await signedIn();
    await fire(document, "visibilitychange");
    expect(server.profileCalls).toBe(1);
  });

  it("focus and visibility together check once", async () => {
    await signedIn();
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
      window.dispatchEvent(new Event("pageshow"));
    });
    expect(server.profileCalls).toBe(1);
  });

  it("says where the account went before reloading into it, instead of a silent jump", async () => {
    await signedIn();
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    vi.setSystemTime(Date.now() + 60_000);
    server.profileHousehold = H2;
    await fire(window, "focus");
    await act(async () => {});
    expect(notices()).toHaveLength(1);
    expect(notices()[0].textContent).toBe(MESSAGE);
    expect(nav.assign).not.toHaveBeenCalled();
    vi.advanceTimersByTime(RELOAD_DELAY_MS);
    expect(nav.assign).toHaveBeenCalledTimes(1);
    expect(nav.assign).toHaveBeenCalledWith("/manager/pass");
    expect(window.localStorage.getItem("linara_manager_household_id")).toBe(H2);
  });

  it("a switch in another tab of this browser: the same notice, then a reload", async () => {
    await signedIn();
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", { key: "linara_manager_household_id", newValue: H2 }),
      );
    });
    expect(notices()[0]?.textContent).toBe(MESSAGE);
    vi.advanceTimersByTime(RELOAD_DELAY_MS);
    expect(nav.reload).toHaveBeenCalledTimes(1);
  });

  it("no change: no notice, no reload", async () => {
    await signedIn();
    await fire(window, "focus");
    expect(notices()).toHaveLength(0);
    expect(nav.assign).not.toHaveBeenCalled();
  });
});

describe("offline changes replayed after reconnecting", () => {
  const item = (id: string, householdId: string | null | undefined): OfflineQueueItem => ({
    id,
    action: "update_status",
    payload: { id: `t-${id}`, status: "done" },
    timestamp: 1,
    ...(householdId === undefined ? {} : { householdId }),
  });

  it("a queued change is stamped with the household the tab shows", () => {
    setLoadedHousehold(H1);
    expect(newQueueItem("update_status", { id: "t1", status: "done" }).householdId).toBe(H1);
  });

  it("a change made in another household is dropped, not replayed here", async () => {
    const replay = vi.fn(async () => true);
    const remove = vi.fn(async (_id: string) => {});
    const r = await replayQueue({
      items: [item("a", H1)],
      householdId: H2,
      replay,
      remove,
      stopped: () => false,
    });
    expect(replay).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith("a");
    expect(r).toEqual({ replayed: 0, dropped: 0, elsewhere: 1 });
  });

  it("once the server says the account moved, the rest are dropped, none reported as done", async () => {
    let moved = false;
    const replay = vi.fn(async (it: OfflineQueueItem) => {
      if (it.id === "a") {
        moved = true; // the middleware announced HOUSEHOLD_CHANGED
        return false;
      }
      return true;
    });
    const remove = vi.fn(async (_id: string) => {});
    const r = await replayQueue({
      items: [item("a", H1), item("b", H1), item("c", undefined)],
      householdId: H1,
      replay,
      remove,
      stopped: () => moved,
    });
    expect(replay).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls.map((c) => c[0])).toEqual(["a", "b", "c"]);
    expect(r).toEqual({ replayed: 0, dropped: 3, elsewhere: 0 });
  });

  it("changes for this household, and ones queued before the stamp existed, replay as before", async () => {
    const replay = vi.fn(async () => true);
    const r = await replayQueue({
      items: [item("a", H1), item("b", undefined), item("c", null)],
      householdId: H1,
      replay,
      remove: async () => {},
      stopped: () => false,
    });
    expect(replay).toHaveBeenCalledTimes(3);
    expect(r).toEqual({ replayed: 3, dropped: 0, elsewhere: 0 });
  });

  it("a replay that fails for another reason isn't counted as done", async () => {
    const r = await replayQueue({
      items: [item("a", H1)],
      householdId: H1,
      replay: async () => false,
      remove: async () => {},
      stopped: () => false,
    });
    expect(r).toEqual({ replayed: 0, dropped: 0, elsewhere: 0 });
  });
});
