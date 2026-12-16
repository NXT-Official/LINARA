// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "@/locales/en/tasks.json";

/** Adding a task tells the form whether it was saved, so the form can keep what was typed. */

const server = vi.hoisted(() => ({
  insert: vi.fn(async (_opts: { data: Record<string, unknown> }) => ({})),
  list: vi.fn(async () => [] as unknown[]),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/i18n/locale-cookie", () => ({
  readLocale: () => "en",
  writeLocale: () => {},
  localeFromCookies: () => "en",
}));
vi.mock("../task.actions", () => ({
  listTicketsFn: server.list,
  listRepeatingTicketsFn: vi.fn(async () => []),
  getBoardClosedFn: vi.fn(async () => ({ boardClosed: false, boardDate: null })),
  setBoardDateFn: vi.fn(async () => ({})),
  setBoardClosedFn: vi.fn(async () => ({})),
  openQueuedTicketsFn: vi.fn(async () => ({})),
  spawnRoutineTasksFn: vi.fn(async () => ({})),
  insertRoutineTasksFn: vi.fn(async () => ({})),
  insertTicketFn: server.insert,
  updateTicketFn: vi.fn(async () => ({})),
  deleteTicketFn: vi.fn(async () => ({})),
  stopRepeatFn: vi.fn(async () => ({})),
}));

import { useTaskBoard } from "./use-task-board";

// Stable, as app-store-provider memoises them.
const HELPERS: never[] = [];
const NOW = Date.now();
const board = () =>
  renderHook(() =>
    useTaskBoard({ nowTs: NOW, helpers: HELPERS, token: "tok", ready: true, staffReady: true }),
  );
const flush = () => act(async () => {});

const DRAFT = { title: "Mop", helperId: "rosa", time: "8:00 PM", recurrence: "none" as const };

beforeEach(() => {
  server.insert.mockReset().mockResolvedValue({});
  server.list.mockReset().mockResolvedValue([]);
  toast.error.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("addTask", () => {
  const add = async () => {
    const { result } = board();
    await flush();
    let saved: unknown;
    await act(async () => {
      saved = await result.current.addTask(DRAFT);
    });
    return saved;
  };

  it("resolves true once the server has it", async () => {
    expect(await add()).toBe(true);
    expect(server.insert).toHaveBeenCalledTimes(1);
  });

  it("resolves false and says so when the server refuses", async () => {
    server.insert.mockRejectedValue(new Error("offline"));
    expect(await add()).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(en.tasks.hindiNaSaveAngBagong);
  });

  it("a saved task whose board reload fails is still saved (trying again would double it)", async () => {
    server.insert.mockImplementation(async () => {
      server.list.mockRejectedValue(new Error("dropped"));
      return {};
    });
    expect(await add()).toBe(true);
    expect(toast.error).not.toHaveBeenCalledWith(en.tasks.hindiNaSaveAngBagong);
  });
});
