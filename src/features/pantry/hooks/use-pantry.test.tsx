// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  qty: 0,
  calls: [] as { qty: number; resolve: () => void; reject: (e: Error) => void }[],
}));
const toastError = vi.hoisted(() => vi.fn());

vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));
vi.mock("../pantry.actions", () => ({
  listPantryItemsFn: vi.fn(async () => [
    {
      id: "p1",
      name: "Rice",
      qty: server.qty,
      unit: "kg",
      par: 2,
      category: "Pantry",
      updated_at: "",
    },
  ]),
  updatePantryItemQtyFn: vi.fn(
    ({ data }: { data: { qty: number } }) =>
      new Promise<void>((resolve, reject) => {
        server.calls.push({
          qty: data.qty,
          resolve: () => {
            // The server keeps whatever lands last.
            server.qty = data.qty;
            resolve();
          },
          reject,
        });
      }),
  ),
  insertPantryItemFn: vi.fn(),
  updatePantryItemFn: vi.fn(),
  deletePantryItemFn: vi.fn(),
}));

import { usePantry } from "./use-pantry";

const flush = () => act(async () => {});

async function setup(start: number) {
  server.qty = start;
  const hook = renderHook(() => usePantry({ token: "tok", ready: true }));
  await flush();
  expect(hook.result.current.items[0]?.qty).toBe(start);
  return hook;
}
const qty = (h: Awaited<ReturnType<typeof setup>>) => h.result.current.items[0]?.qty;
const tap = (h: Awaited<ReturnType<typeof setup>>, delta: number, times = 1) =>
  act(() => {
    for (let i = 0; i < times; i++) h.result.current.adjust("p1", delta);
  });
/** Settles every save in the order it was sent, until none are left waiting. */
async function settleAll() {
  for (let guard = 0; guard < 100; guard++) {
    const next = server.calls.shift();
    if (!next) return;
    next.resolve();
    await flush();
  }
}

beforeEach(() => {
  server.calls.length = 0;
  toastError.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("usePantry stepper", () => {
  it("ten fast 'one more' taps show 12 at once and save 12", async () => {
    const h = await setup(2);
    await tap(h, +1, 10);
    expect(qty(h)).toBe(12);
    await settleAll();
    expect(qty(h)).toBe(12);
    expect(server.qty).toBe(12);
  });

  it("sends one save at a time, then the latest value once (coalesced)", async () => {
    const h = await setup(2);
    await tap(h, +1, 10);
    // Only the first tap's save is out; the other nine wait behind it.
    expect(server.calls.map((c) => c.qty)).toEqual([3]);
    await act(async () => server.calls.shift()!.resolve());
    expect(server.calls.map((c) => c.qty)).toEqual([12]);
    await settleAll();
    expect(server.qty).toBe(12);
  });

  it("fifteen 'one less' taps from 12 stop at 0, never below, and save 0", async () => {
    const h = await setup(12);
    await tap(h, -1, 15);
    expect(qty(h)).toBe(0);
    await settleAll();
    expect(qty(h)).toBe(0);
    expect(server.qty).toBe(0);
  });

  it("twenty-one alternating taps end one higher, here and on the server", async () => {
    const h = await setup(5);
    for (let i = 0; i < 21; i++) await tap(h, i % 2 === 0 ? +1 : -1);
    expect(qty(h)).toBe(6);
    await settleAll();
    expect(qty(h)).toBe(6);
    expect(server.qty).toBe(6);
  });

  it("keeps the value the person saw when responses arrive out of order", async () => {
    const h = await setup(0);
    await tap(h, +1); // save of 1 goes out
    await tap(h, +1, 4); // waits, will go out as 5
    expect(qty(h)).toBe(5);
    // A late answer for the first save arrives after a refresh would have run.
    await act(async () => server.calls.shift()!.resolve());
    expect(qty(h)).toBe(5);
    await tap(h, -1); // 4, while the save of 5 is in flight
    expect(qty(h)).toBe(4);
    await act(async () => server.calls.shift()!.resolve()); // 5 lands
    expect(qty(h)).toBe(4);
    await settleAll();
    expect(qty(h)).toBe(4);
    expect(server.qty).toBe(4);
  });

  it("a refresh that started before a tap cannot undo it", async () => {
    const h = await setup(3);
    let refreshed!: Promise<void>;
    act(() => {
      refreshed = h.result.current.refresh(); // reads server qty 3
    });
    await tap(h, +1);
    await act(async () => {
      await refreshed;
    });
    expect(qty(h)).toBe(4);
    await settleAll();
    expect(qty(h)).toBe(4);
  });

  it("a failed save rolls back to the last confirmed value and says so", async () => {
    const h = await setup(7);
    await tap(h, +1); // 8 in flight
    await act(async () => server.calls.shift()!.resolve()); // 8 confirmed
    await tap(h, +1, 3); // 11 in flight (first send of 9), later 11
    expect(qty(h)).toBe(11);
    await act(async () => server.calls.shift()!.reject(new Error("boom")));
    expect(qty(h)).toBe(8);
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(toastError.mock.calls[0]![0]).toMatch(/wasn't saved/i);
    // Nothing is left queued behind the failure.
    await settleAll();
    expect(server.calls).toHaveLength(0);
    expect(qty(h)).toBe(8);
  });

  it("a failed save does not stop later taps from saving", async () => {
    const h = await setup(1);
    await tap(h, +1);
    await act(async () => server.calls.shift()!.reject(new Error("offline")));
    expect(qty(h)).toBe(1);
    await tap(h, +1);
    await settleAll();
    expect(qty(h)).toBe(2);
    expect(server.qty).toBe(2);
  });

  it("unmounting with a save pending still sends the latest value, quietly", async () => {
    const h = await setup(0);
    await tap(h, +1, 3);
    h.unmount();
    await act(async () => server.calls.shift()!.resolve());
    expect(server.calls.map((c) => c.qty)).toEqual([3]);
    await act(async () => server.calls.shift()!.reject(new Error("gone")));
    // No toast or state update for a screen that is no longer there.
    expect(toastError).not.toHaveBeenCalled();
  });

  it("counts down only as far as zero when the number is typed", async () => {
    const h = await setup(2);
    await act(async () => h.result.current.setQty("p1", -5));
    expect(qty(h)).toBe(0);
    await settleAll();
    expect(server.qty).toBe(0);
  });
});
