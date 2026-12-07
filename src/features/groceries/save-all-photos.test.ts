import { describe, expect, it, vi } from "vitest";

import type { SaveOutcome } from "@/lib/save-photo";

import { saveAllPhotos, type SaveAllItem, type SaveAllState } from "./save-all-photos";

const items = (n: number): SaveAllItem[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `r${i + 1}`,
    path: `h/receipts/${i + 1}.jpg`,
    filename: `f${i + 1}.jpg`,
  }));

const run = (
  list: SaveAllItem[],
  outcomes: (SaveOutcome | Error)[] | ((i: number) => SaveOutcome),
  ac = new AbortController(),
  onSaved?: (i: number) => void,
) => {
  const order: string[] = [];
  const states: SaveAllState[] = [];
  const save = vi.fn(async (item: SaveAllItem) => {
    order.push(item.id);
    const i = order.length - 1;
    onSaved?.(i);
    const o = typeof outcomes === "function" ? outcomes(i) : (outcomes[i] ?? "saved");
    if (o instanceof Error) throw o;
    return o;
  });
  const done = saveAllPhotos({
    items: list,
    save,
    onProgress: (s) => states.push(s),
    signal: ac.signal,
    gapMs: 0,
  });
  return { done, order, states, save, ac };
};

describe("saveAllPhotos", () => {
  it("saves in the given order, one at a time, counting up to the total", async () => {
    const { done, order, states } = run(items(3), () => "saved");
    const end = await done;
    expect(order).toEqual(["r1", "r2", "r3"]);
    expect(states.map((s) => s.finished)).toEqual([0, 1, 2, 3, 3]);
    expect(end).toEqual({ status: "done", total: 3, finished: 3, saved: 3, gone: 0, failed: 0 });
  });

  it("never runs two saves at once", async () => {
    let active = 0;
    let max = 0;
    const done = saveAllPhotos({
      items: items(5),
      signal: new AbortController().signal,
      gapMs: 0,
      onProgress: () => {},
      save: async () => {
        active++;
        max = Math.max(max, active);
        await new Promise((r) => setTimeout(r, 1));
        active--;
        return "saved";
      },
    });
    await done;
    expect(max).toBe(1);
  });

  it("carries on past a deleted photo and a failure in the middle, and counts each", async () => {
    const { done, order } = run(items(5), ["saved", "gone", "failed", "saved", "gone"]);
    const end = await done;
    expect(order).toEqual(["r1", "r2", "r3", "r4", "r5"]);
    expect(end).toMatchObject({
      status: "done",
      total: 5,
      finished: 5,
      saved: 2,
      gone: 2,
      failed: 1,
    });
  });

  it("a save that throws is a failure, not a crash", async () => {
    const { done } = run(items(3), ["saved", new Error("boom"), "saved"]);
    expect(await done).toMatchObject({ saved: 2, failed: 1, finished: 3, status: "done" });
  });

  it("all deleted: nothing saved, every one counted as gone", async () => {
    const { done } = run(items(4), () => "gone");
    expect(await done).toEqual({
      status: "done",
      total: 4,
      finished: 4,
      saved: 0,
      gone: 4,
      failed: 0,
    });
  });

  it("cancel midway stops before the next photo and reports what was saved", async () => {
    const ac = new AbortController();
    const { done, order } = run(
      items(6),
      () => "saved",
      ac,
      (i) => {
        if (i === 2) ac.abort(); // cancelled while the third is in flight, which still finishes
      },
    );
    const end = await done;
    expect(order).toEqual(["r1", "r2", "r3"]);
    expect(end).toMatchObject({ status: "cancelled", total: 6, finished: 3, saved: 3 });
  });

  it("a photo aborted in flight is not counted as saved, gone or failed", async () => {
    const ac = new AbortController();
    const { done } = run(
      items(4),
      (i) => (i === 1 ? "aborted" : "saved"),
      ac,
      (i) => {
        if (i === 1) ac.abort();
      },
    );
    expect(await done).toMatchObject({
      status: "cancelled",
      finished: 1,
      saved: 1,
      gone: 0,
      failed: 0,
    });
  });

  it("cancelled before the first photo: nothing is attempted", async () => {
    const ac = new AbortController();
    ac.abort();
    const { done, save } = run(items(3), () => "saved", ac);
    expect(await done).toMatchObject({ status: "cancelled", finished: 0, saved: 0 });
    expect(save).not.toHaveBeenCalled();
  });

  it("cancelling during the gap between photos ends it without waiting", async () => {
    vi.useFakeTimers();
    const ac = new AbortController();
    const order: string[] = [];
    const p = saveAllPhotos({
      items: items(3),
      signal: ac.signal,
      gapMs: 60_000,
      onProgress: () => {},
      save: async (i) => (order.push(i.id), "saved"),
    });
    await vi.advanceTimersByTimeAsync(10);
    ac.abort();
    const end = await p;
    vi.useRealTimers();
    expect(order).toEqual(["r1"]);
    expect(end.status).toBe("cancelled");
  });

  it("an empty list finishes at once with zeroes", async () => {
    const { done, save } = run([], () => "saved");
    expect(await done).toEqual({
      status: "done",
      total: 0,
      finished: 0,
      saved: 0,
      gone: 0,
      failed: 0,
    });
    expect(save).not.toHaveBeenCalled();
  });
});
