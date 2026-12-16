// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppError } from "@/lib/app-error";
import en from "@/locales/en/tasks.json";

import type { Task } from "../task.types";

/**
 * Audit EXP-01, the board's side. The Edit dialog and the planner's drag used
 * to send every field, so a screen opened before someone else's change put
 * their time or helper back with the old one. Now only what the edit changed
 * is sent, each with the value it was read as (for the server to compare), and
 * a save refused because the task changed meanwhile says so and reloads the
 * board. The server functions are the boundary.
 */

const server = vi.hoisted(() => ({
  update: vi.fn(async (_opts: { data: Record<string, unknown> }) => ({})),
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
  insertTicketFn: vi.fn(async () => ({})),
  updateTicketFn: server.update,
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

/** The task as the dialog (or the planner) read it: Rosa's, 8 PM Manila. */
const BEFORE: Task = {
  id: "t1",
  title: "Water the plants",
  note: "Use the blue can",
  time: "8:00 PM",
  scheduledStart: "2026-12-10T12:00:00+00:00",
  helperId: "rosa",
  station: "Garden",
  status: "todo",
};
/** What the dialog sends when nothing was touched (it gives whole minutes). */
const UNTOUCHED = {
  title: BEFORE.title,
  note: BEFORE.note,
  scheduledStartIso: "2026-12-10T12:00:00.000Z",
  helperId: BEFORE.helperId,
};

type Edit = Parameters<ReturnType<typeof useTaskBoard>["editTask"]>[1];

async function edit(task: Task, change: Edit): Promise<boolean> {
  const hook = board();
  await flush();
  await flush();
  let ok: boolean | undefined;
  await act(async () => {
    ok = await hook.result.current.editTask(task, change);
  });
  return ok!;
}

const sent = () => server.update.mock.calls.map(([opts]) => opts.data);

beforeEach(() => {
  server.update.mockReset();
  server.update.mockImplementation(async () => ({}));
  server.list.mockClear();
  toast.error.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("editTask sends only what changed, with what it was", () => {
  it("a new title: only the title, and the title it was read as", async () => {
    expect(await edit(BEFORE, { ...UNTOUCHED, title: "Water the herbs" })).toBe(true);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ ticketId: "t1" });
    expect(sent()[0].patch).toEqual({ title: "Water the herbs" });
    expect(sent()[0].expected).toEqual({ title: "Water the plants" });
  });

  it("a planner drag: only the new start, and the start it was read as", async () => {
    await edit(BEFORE, {
      title: BEFORE.title,
      note: BEFORE.note,
      scheduledStartIso: "2026-12-11T01:00:00.000Z",
      helperId: BEFORE.helperId,
    });
    expect(sent()[0].patch).toEqual({ scheduledStartIso: "2026-12-11T01:00:00.000Z" });
    expect(sent()[0].expected).toEqual({ scheduledStartIso: "2026-12-10T12:00:00+00:00" });
  });

  it("the same minute is no change, even where the row holds seconds", async () => {
    const withSeconds = { ...BEFORE, scheduledStart: "2026-12-10T12:00:30.5+00:00" };
    await edit(withSeconds, { ...UNTOUCHED, helperId: "liza" });
    expect(sent()[0].patch).toEqual({ helperId: "liza" });
    expect(sent()[0].expected).toEqual({ helperId: "rosa" });
  });

  it("a cleared note and an unassigned task go as null, with what they were", async () => {
    await edit(BEFORE, { ...UNTOUCHED, note: undefined, helperId: null });
    expect(sent()[0].patch).toEqual({ notes: null, helperId: null });
    expect(sent()[0].expected).toEqual({ notes: "Use the blue can", helperId: "rosa" });
  });

  it("a trip end, the length and the repeat days go only when they changed", async () => {
    const trip: Task = {
      ...BEFORE,
      from: { kind: "house", id: "h1" },
      to: { kind: "place", id: "market" },
      durationMinutes: 30,
      recurrence: ["Mon", "Wed"],
    };
    // The dialog sends both trip ends when either changed; only `to` did here.
    await edit(trip, {
      ...UNTOUCHED,
      from: { kind: "house", id: "h1" },
      to: null,
      durationMinutes: 30,
      recurrence: ["Mon", "Wed", "Fri"],
    });
    expect(sent()[0].patch).toEqual({ to: null, recurrence: ["Mon", "Wed", "Fri"] });
    expect(sent()[0].expected).toEqual({
      to: { kind: "place", id: "market" },
      recurrence: ["Mon", "Wed"],
    });
  });

  it("nothing changed: no request at all, and the save counts as done", async () => {
    expect(await edit(BEFORE, UNTOUCHED)).toBe(true);
    expect(server.update).not.toHaveBeenCalled();
  });
});

describe("editTask when the server refuses", () => {
  it("a task changed meanwhile: says so, reloads the board, and resolves false", async () => {
    server.update.mockRejectedValue(new AppError("CONFLICT", en.tasks.errChangedElsewhere));
    const hook = board();
    await flush();
    await flush();
    const loadsBefore = server.list.mock.calls.length;
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.editTask(BEFORE, { ...UNTOUCHED, title: "Water the herbs" });
    });
    expect(ok).toBe(false);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(en.tasks.errChangedElsewhere);
    // The board shows the latest, so the manager sees what changed.
    expect(server.list.mock.calls.length).toBeGreaterThan(loadsBefore);
  });

  it("a conflict whose reload also fails still resolves false, with no unhandled error", async () => {
    server.update.mockRejectedValue(new AppError("CONFLICT", en.tasks.errChangedElsewhere));
    const hook = board();
    await flush();
    await flush();
    server.list.mockRejectedValueOnce(new Error("offline"));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await hook.result.current.editTask(BEFORE, { ...UNTOUCHED, title: "Water the herbs" });
    });
    expect(ok).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(en.tasks.errChangedElsewhere);
  });

  it("any other failure keeps the old message", async () => {
    server.update.mockRejectedValue(new Error("network down"));
    expect(await edit(BEFORE, { ...UNTOUCHED, title: "Water the herbs" })).toBe(false);
    expect(toast.error).toHaveBeenCalledWith(en.tasks.hindiNaSaveAngPagbabago);
  });
});
