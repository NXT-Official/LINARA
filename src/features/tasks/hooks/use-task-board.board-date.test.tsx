// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { toISODate } from "@/lib/time";

/**
 * The Today header prints `simDate`. It starts as real today and is corrected to the
 * household's stored board date once that is read, a moment after the tasks arrive. So the
 * hook must say whether the date is settled (`boardDateKnown`), or the header shows a day
 * that then jumps ("Wed, Dec 2" then "Tue, Nov 3"). The server functions are the boundary.
 */

const server = vi.hoisted(() => ({
  boardDate: {
    resolve: (_v: { boardClosed: boolean; boardDate: string }) => {},
    reject: (_e: unknown) => {},
  },
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/i18n/locale-cookie", () => ({
  readLocale: () => "en",
  writeLocale: () => {},
  localeFromCookies: () => "en",
}));
vi.mock("../task.actions", () => ({
  listTicketsFn: vi.fn(async () => []),
  listRepeatingTicketsFn: vi.fn(async () => []),
  // Pending until the test releases it: the tasks load first, the board date later.
  getBoardClosedFn: vi.fn(
    () =>
      new Promise((resolve, reject) => {
        server.boardDate = { resolve, reject };
      }),
  ),
  setBoardDateFn: vi.fn(async () => ({})),
  setBoardClosedFn: vi.fn(async () => ({})),
  openQueuedTicketsFn: vi.fn(async () => ({})),
  spawnRoutineTasksFn: vi.fn(async () => ({})),
  insertRoutineTasksFn: vi.fn(async () => ({})),
  insertTicketFn: vi.fn(async () => ({})),
  updateTicketFn: vi.fn(async () => ({})),
  deleteTicketFn: vi.fn(async () => ({})),
  stopRepeatFn: vi.fn(async () => ({})),
}));

import { useTaskBoard } from "./use-task-board";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

// Stable, as app-store-provider memoises them.
const HELPERS: never[] = [];
const NOW = Date.now();
const board = () =>
  renderHook(() =>
    useTaskBoard({ nowTs: NOW, helpers: HELPERS, token: "tok", ready: true, staffReady: true }),
  );
const flush = () => act(async () => {});

describe("the board date shown in the Today header", () => {
  it("is not settled while the tasks are loaded but the stored board date has not arrived", async () => {
    const hook = board();
    await flush();
    await flush();
    // The tasks are in ...
    expect(hook.result.current.loaded).toBe(true);
    // ... but simDate is still the guess (real today), so the date must not be printed yet.
    expect(hook.result.current.boardDateKnown).toBe(false);
  });

  it("becomes settled once the stored date arrives, and the date has then moved to it", async () => {
    const hook = board();
    await flush();
    const guess = toISODate(hook.result.current.simDate);
    await act(async () => {
      server.boardDate.resolve({ boardClosed: false, boardDate: "2020-11-03" });
    });
    await flush();
    expect(hook.result.current.boardDateKnown).toBe(true);
    expect(toISODate(hook.result.current.simDate)).toBe("2020-11-03");
    expect(guess).not.toBe("2020-11-03");
  });

  it("does not wait forever when the stored date cannot be read", async () => {
    const hook = board();
    await flush();
    expect(hook.result.current.boardDateKnown).toBe(false);
    await act(async () => {
      server.boardDate.reject(new Error("offline"));
    });
    await flush();
    expect(hook.result.current.boardDateKnown).toBe(true);
  });
});
