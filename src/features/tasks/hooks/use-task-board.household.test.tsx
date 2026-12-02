// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The board writes on its own (the board date on load, the reopen and date
 * at a day rollover). From a stale tab the server refuses them with
 * HOUSEHOLD_CHANGED: that must fall quietly into the one reload, never loop,
 * never toast over the notice. The transport is the boundary: each server
 * function goes through the real client middleware into a server that
 * answers like the real one for a tab showing the household the account
 * left.
 */

const H1 = "10000000-0000-4000-8000-000000000001";
const H2 = "10000000-0000-4000-8000-000000000002";

const calls = vi.hoisted(() => ({ writes: [] as string[], sent: [] as unknown[] }));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/i18n/locale-cookie", () => ({
  readLocale: () => "en",
  writeLocale: () => {},
  localeFromCookies: () => "en",
}));

vi.mock("../task.actions", async () => {
  const { sendShownHousehold } = await import("@/lib/household-scope.middleware");
  /** The server: the account is in H2 now, so a write naming H1 is refused. */
  const write = (name: string) =>
    vi.fn(() =>
      sendShownHousehold({
        next: async (ctx?: { sendContext?: Record<string, string> }) => {
          calls.writes.push(name);
          calls.sent.push(ctx?.sendContext);
          throw Object.assign(
            new Error(
              "You switched to QA Test Household on another device. This page will reload.",
            ),
            { code: "HOUSEHOLD_CHANGED", householdId: H2, householdName: "QA Test Household" },
          );
        },
      }),
    );
  return {
    listTicketsFn: vi.fn(async () => []),
    listRepeatingTicketsFn: vi.fn(async () => []),
    // The board was last rolled to a day ahead of today: the load corrects it.
    getBoardClosedFn: vi.fn(async () => ({ boardClosed: false, boardDate: "2999-01-01" })),
    setBoardDateFn: write("setBoardDateFn"),
    setBoardClosedFn: write("setBoardClosedFn"),
    openQueuedTicketsFn: write("openQueuedTicketsFn"),
    spawnRoutineTasksFn: write("spawnRoutineTasksFn"),
    insertRoutineTasksFn: write("insertRoutineTasksFn"),
    insertTicketFn: write("insertTicketFn"),
    updateTicketFn: write("updateTicketFn"),
    deleteTicketFn: write("deleteTicketFn"),
    stopRepeatFn: write("stopRepeatFn"),
  };
});

import {
  RELOAD_DELAY_MS,
  resetHouseholdScopeForTests,
  setLoadedHousehold,
} from "@/lib/household-scope";

import { useTaskBoard } from "./use-task-board";

const nav = { assign: vi.fn(), reload: vi.fn() };
const realLocation = window.location;
const notices = () => [...document.querySelectorAll("dialog[data-household-changed]")];

beforeEach(() => {
  resetHouseholdScopeForTests();
  setLoadedHousehold(H1);
  document.body.innerHTML = "";
  document.head.querySelectorAll("style[data-household-changed]").forEach((s) => s.remove());
  window.localStorage.clear();
  calls.writes = [];
  calls.sent = [];
  toast.error.mockReset();
  nav.assign.mockReset();
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...realLocation, assign: nav.assign, reload: nav.reload },
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "setInterval"] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
});

// Stable, as app-store-provider memoises them: a new array each render would
// re-run the hook's load effects by itself.
const HELPERS: never[] = [];
const NOW = Date.now();
const board = () =>
  renderHook(() =>
    useTaskBoard({ nowTs: NOW, helpers: HELPERS, token: "tok", ready: true, staffReady: true }),
  );

describe("automatic board writes from a stale tab", () => {
  it("the load's own writes are refused into one notice and one re-entry, quietly", async () => {
    board();
    await act(async () => {});
    await act(async () => {});
    // It did try, naming the household it shows.
    expect(calls.writes).toEqual(expect.arrayContaining(["setBoardDateFn"]));
    expect(
      calls.sent.every((s) => JSON.stringify(s) === JSON.stringify({ shownHouseholdId: H1 })),
    ).toBe(true);
    expect(notices()).toHaveLength(1);
    expect(toast.error).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(RELOAD_DELAY_MS);
    });
    expect(nav.assign).toHaveBeenCalledTimes(1);
    expect(nav.assign).toHaveBeenCalledWith("/manager/pass");
  });

  it("a day rollover's writes (reopen, date, repeating tasks) still make one notice, one re-entry, no loop", async () => {
    const hook = board();
    await act(async () => {});
    const before = calls.writes.length;
    await act(async () => {
      await hook.result.current.startNewDay(new Date());
    });
    expect(calls.writes.length).toBeGreaterThan(before);
    expect(calls.writes).toEqual(
      expect.arrayContaining(["setBoardClosedFn", "setBoardDateFn", "spawnRoutineTasksFn"]),
    );
    await act(async () => {
      vi.advanceTimersByTime(RELOAD_DELAY_MS * 10);
    });
    expect(notices()).toHaveLength(1);
    expect(nav.assign).toHaveBeenCalledTimes(1);
    // Nothing kept retrying on its own while the notice was up.
    const settled = calls.writes.length;
    await act(async () => {
      vi.advanceTimersByTime(120_000);
    });
    expect(calls.writes.length).toBe(settled);
  });
});
