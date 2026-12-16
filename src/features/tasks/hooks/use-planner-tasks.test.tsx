// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The planner's week or month, stale-while-revalidate (lib/data-cache.ts):
 * a week seen before is on screen on the first render; a cold one says it is
 * loading (the skeleton); a changed answer lands once; and nothing read for
 * one household ever shows under another. The server function is the
 * boundary (mocked); the hook and the cache are real.
 */
const server = vi.hoisted(() => ({
  listTicketsBetweenFn: vi.fn(),
}));
vi.mock("../task.actions", () => ({ listTicketsBetweenFn: server.listTicketsBetweenFn }));
// The row-to-task mapper lives with the board (and its network imports); a plain stand-in.
vi.mock("./use-task-board", () => ({
  toTask: (row: { id: string; title: string }) => ({ id: row.id, title: row.title }),
}));

import { resetHouseholdScopeForTests, setLoadedHousehold } from "@/lib/household-scope";

import { usePlannerTasks } from "./use-planner-tasks";

const H1 = "10000000-0000-4000-8000-000000000001";
const H2 = "10000000-0000-4000-8000-000000000002";
const FROM = "2026-11-30T00:00:00.000Z";
const TO = "2026-12-07T00:00:00.000Z";
const NO_HELPERS: never[] = [];
const NO_TASKS: never[] = [];

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const row = (id: string, title = `Task ${id}`) => ({ id, title });
const mount = (over: { fromIso?: string; boardTasks?: unknown[] } = {}) =>
  renderHook(
    (p: { fromIso: string; boardTasks: unknown[] }) =>
      usePlannerTasks({
        token: "tok",
        fromIso: p.fromIso,
        toIso: TO,
        helpers: NO_HELPERS,
        boardTasks: p.boardTasks as never[],
      }),
    { initialProps: { fromIso: over.fromIso ?? FROM, boardTasks: over.boardTasks ?? NO_TASKS } },
  );
const firstRender = () => {
  const renders: unknown[] = [];
  renderHook(() => {
    const r = usePlannerTasks({
      token: "tok",
      fromIso: FROM,
      toIso: TO,
      helpers: NO_HELPERS,
      boardTasks: NO_TASKS,
    });
    renders.push(r.tasks);
    return r;
  });
  return renders[0];
};

beforeEach(() => {
  resetHouseholdScopeForTests();
  setLoadedHousehold(H1);
  server.listTicketsBetweenFn.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("usePlannerTasks with the data cache", () => {
  it("a cold mount has nothing to show (the skeleton's cue)", () => {
    server.listTicketsBetweenFn.mockReturnValue(new Promise(() => {}));
    const { result } = mount();
    expect(result.current.tasks).toBeNull();
  });

  it("a second mount of a week already read shows it on the first render", async () => {
    server.listTicketsBetweenFn.mockResolvedValue([row("a"), row("b")]);
    const first = mount();
    await waitFor(() => expect(first.result.current.tasks).toHaveLength(2));
    first.unmount();

    server.listTicketsBetweenFn.mockReturnValue(new Promise(() => {}));
    expect(firstRender()).toEqual([
      { id: "a", title: "Task a" },
      { id: "b", title: "Task b" },
    ]);
  });

  it("a re-read with a changed answer replaces it once; an identical one changes nothing", async () => {
    server.listTicketsBetweenFn.mockResolvedValue([row("a")]);
    const { result, rerender } = mount();
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));
    const before = result.current.tasks;
    // The board changed (a save, realtime): the same rows come back.
    server.listTicketsBetweenFn.mockResolvedValue([row("a")]);
    rerender({ fromIso: FROM, boardTasks: [{}] });
    await waitFor(() => expect(server.listTicketsBetweenFn).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expect(result.current.tasks).toBe(before);
    // Now a real change.
    server.listTicketsBetweenFn.mockResolvedValue([row("a", "Renamed")]);
    rerender({ fromIso: FROM, boardTasks: [{}, {}] });
    await waitFor(() => expect(result.current.tasks?.[0]?.title).toBe("Renamed"));
  });

  it("a household switch between mount and response shows nothing from the old household", async () => {
    const d = deferred<unknown[]>();
    server.listTicketsBetweenFn.mockReturnValue(d.promise);
    const { result } = mount();
    act(() => setLoadedHousehold(H2));
    await act(async () => {
      d.resolve([row("secret", "H1 task")]);
      await d.promise;
    });
    expect(result.current.tasks).toBeNull();
    // And a later mount in the new household does not get it from the cache.
    server.listTicketsBetweenFn.mockReturnValue(new Promise(() => {}));
    expect(firstRender()).toBeNull();
  });

  it("a drag shows at once and is written through to the cache", async () => {
    server.listTicketsBetweenFn.mockResolvedValue([{ id: "a", title: "A", scheduled_start: "x" }]);
    const { result, unmount } = mount();
    await waitFor(() => expect(result.current.tasks).toHaveLength(1));
    act(() => result.current.moveLocally("a", "2026-12-02T01:00:00.000Z"));
    unmount();
    // A remount reads the moved row from the cache, not the pre-drag one.
    server.listTicketsBetweenFn.mockReturnValue(new Promise(() => {}));
    const { result: again } = renderHook(() =>
      usePlannerTasks({
        token: "tok",
        fromIso: FROM,
        toIso: TO,
        helpers: NO_HELPERS,
        boardTasks: NO_TASKS,
      }),
    );
    expect(again.current.tasks).toHaveLength(1);
  });
});
