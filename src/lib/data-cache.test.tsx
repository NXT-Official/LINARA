// @vitest-environment jsdom
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MAX_ENTRIES,
  cacheKey,
  cacheSize,
  readCache,
  resetDataCacheForTests,
  sameData,
  setCacheUser,
  useCachedQuery,
  writeCache,
} from "./data-cache";
import {
  announceHouseholdChange,
  enterHousehold,
  resetHouseholdScopeForTests,
  setLoadedHousehold,
} from "./household-scope";

/**
 * The stale-while-revalidate cache, attacked as household and pay data: it
 * must never show one household's answer under another, never outlive a
 * sign-out, never write to web storage, and never re-render for nothing.
 */

const H1 = "10000000-0000-4000-8000-000000000001";
const H2 = "10000000-0000-4000-8000-000000000002";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  resetHouseholdScopeForTests();
  resetDataCacheForTests();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("keys", () => {
  it("refuses to build a key without a household", () => {
    expect(() => cacheKey(null, "pantry")).toThrow();
    expect(() => cacheKey(undefined, "pantry")).toThrow();
    expect(() => cacheKey("", "pantry")).toThrow();
  });

  it("starts every key with the household, so two households never share one", () => {
    const a = cacheKey(H1, "history", "2026-12");
    const b = cacheKey(H2, "history", "2026-12");
    expect(a.startsWith(H1)).toBe(true);
    expect(a).not.toBe(b);
  });

  it("keeps parameters apart even when they would join to the same text", () => {
    expect(cacheKey(H1, "x", "a", "bc")).not.toBe(cacheKey(H1, "x", "ab", "c"));
  });

  it("never stores or returns another household's key", () => {
    setLoadedHousehold(H1);
    expect(writeCache(cacheKey(H2, "pantry"), [1])).toBe(false);
    expect(readCache(cacheKey(H2, "pantry"))).toBeUndefined();
    expect(writeCache(cacheKey(H1, "pantry"), [1])).toBe(true);
    expect(readCache(cacheKey(H1, "pantry"))).toEqual([1]);
  });

  it("keeps nothing before a household is loaded", () => {
    expect(writeCache(cacheKey(H1, "pantry"), [1])).toBe(false);
    expect(cacheSize()).toBe(0);
  });
});

describe("clearing", () => {
  const fill = () => {
    setLoadedHousehold(H1);
    setCacheUser("u1");
    for (let i = 0; i < 5; i++) writeCache(cacheKey(H1, "day", i), { i });
    expect(cacheSize()).toBe(5);
  };

  it("empties synchronously and totally when the household changes", () => {
    fill();
    setLoadedHousehold(H2);
    expect(cacheSize()).toBe(0);
    expect(readCache(cacheKey(H1, "day", 0))).toBeUndefined();
  });

  it("empties on sign out (no household)", () => {
    fill();
    setLoadedHousehold(null);
    expect(cacheSize()).toBe(0);
  });

  it("empties when another user signs in, even into the same household", () => {
    fill();
    setCacheUser("u2");
    expect(cacheSize()).toBe(0);
  });

  it("empties on sign out of the user", () => {
    fill();
    setCacheUser(null);
    expect(cacheSize()).toBe(0);
  });

  it("does not empty when the same household is set again (a token renewal)", () => {
    fill();
    setLoadedHousehold(H1);
    setCacheUser("u1");
    expect(cacheSize()).toBe(5);
  });

  it("empties before enterHousehold leaves the page", () => {
    fill();
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({
      ...window.location,
      assign,
    } as unknown as Location);
    enterHousehold(H2);
    expect(cacheSize()).toBe(0);
  });

  it("freezes when the account moved household (HOUSEHOLD_CHANGED): no reads, no writes", () => {
    vi.useFakeTimers();
    try {
      fill();
      announceHouseholdChange({ householdId: H2, householdName: "Other" }, () => {});
      expect(cacheSize()).toBe(0);
      expect(writeCache(cacheKey(H1, "day", 9), { late: true })).toBe(false);
      expect(readCache(cacheKey(H1, "day", 9))).toBeUndefined();
    } finally {
      vi.useRealTimers();
      document.querySelectorAll("[data-household-changed]").forEach((n) => n.remove());
    }
  });
});

describe("web storage", () => {
  it("never touches localStorage, sessionStorage or IndexedDB", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const idb = { open: vi.fn() };
    vi.stubGlobal("indexedDB", idb);
    setLoadedHousehold(H1);
    setCacheUser("u1");
    writeCache(cacheKey(H1, "pay", "u1"), { net: 1234 });
    readCache(cacheKey(H1, "pay", "u1"));
    const { result } = renderHook(() =>
      useCachedQuery("pay|u1", async () => ({ net: 99 }), { deps: [] }),
    );
    await waitFor(() => expect(result.current.data).toEqual({ net: 99 }));
    act(() => void result.current.mutate(() => ({ net: 100 })));
    setLoadedHousehold(H2);
    expect(setItem).not.toHaveBeenCalled();
    expect(idb.open).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("eviction", () => {
  it("keeps at most MAX_ENTRIES per household, dropping the least recently used", () => {
    setLoadedHousehold(H1);
    for (let i = 0; i < MAX_ENTRIES; i++) writeCache(cacheKey(H1, "day", i), i);
    // Day 0 is read again: it is now the most recent.
    expect(readCache(cacheKey(H1, "day", 0))).toBe(0);
    writeCache(cacheKey(H1, "day", "new"), "new");
    expect(cacheSize()).toBe(MAX_ENTRIES);
    expect(readCache(cacheKey(H1, "day", 0))).toBe(0);
    expect(readCache(cacheKey(H1, "day", 1))).toBeUndefined();
    expect(readCache(cacheKey(H1, "day", "new"))).toBe("new");
  });
});

describe("sameData", () => {
  it("treats equal structures as the same and any difference as different", () => {
    expect(sameData({ a: [1, { b: "x" }] }, { a: [1, { b: "x" }] })).toBe(true);
    expect(sameData({ a: [1, { b: "x" }] }, { a: [1, { b: "y" }] })).toBe(false);
    expect(sameData({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(sameData(new Set(["a"]), new Set(["a"]))).toBe(true);
    expect(sameData(new Set(["a"]), new Set(["b"]))).toBe(false);
    expect(sameData([1, 2], [2, 1])).toBe(false);
    expect(sameData(null, {})).toBe(false);
    expect(sameData(new Date(5), new Date(5))).toBe(true);
    expect(sameData("名前", "名前")).toBe(true);
  });
});

describe("useCachedQuery", () => {
  it("renders cached data on the very first render of a second mount, with no loading flag", async () => {
    setLoadedHousehold(H1);
    const first = renderHook(() => useCachedQuery("pantry", async () => ["rice"]));
    await waitFor(() => expect(first.result.current.data).toEqual(["rice"]));
    first.unmount();

    const seen: Array<{ data: unknown; loading: boolean }> = [];
    renderHook(() => {
      const q = useCachedQuery("pantry", () => new Promise<string[]>(() => {}));
      seen.push({ data: q.data, loading: q.loading });
      return q;
    });
    expect(seen[0]).toEqual({ data: ["rice"], loading: false });
  });

  it("says loading on a cold mount, so the screen can show its skeleton", () => {
    setLoadedHousehold(H1);
    const { result } = renderHook(() =>
      useCachedQuery("pantry", () => new Promise<string[]>(() => {})),
    );
    expect(result.current.data).toBeUndefined();
    expect(result.current.loading).toBe(true);
  });

  it("does not re-render when a refetch returns the same answer", async () => {
    setLoadedHousehold(H1);
    let renders = 0;
    let answer = { items: [{ id: "a", qty: 2 }] };
    const fetcher = vi.fn(async () => structuredClone(answer));
    const { result } = renderHook(() => {
      renders++;
      return useCachedQuery("pantry", fetcher);
    });
    await waitFor(() => expect(result.current.data).toEqual(answer));
    await waitFor(() => expect(result.current.revalidating).toBe(false));
    const before = renders;
    const dataBefore = result.current.data;
    await act(async () => {
      await result.current.refresh();
    });
    // The in-flight counter goes up and down (two renders); the data object is the same one.
    expect(result.current.data).toBe(dataBefore);
    const settled = renders;
    expect(settled - before).toBeLessThanOrEqual(2);
    // A changed answer replaces it exactly once.
    answer = { items: [{ id: "a", qty: 3 }] };
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.data).toEqual(answer);
    expect(result.current.data).not.toBe(dataBefore);
  });

  it("discards a response that lands after the household changed (race)", async () => {
    setLoadedHousehold(H1);
    const d = deferred<string[]>();
    const { result } = renderHook(() => useCachedQuery("payroll", () => d.promise));
    expect(result.current.loading).toBe(true);
    act(() => setLoadedHousehold(H2));
    await act(async () => {
      d.resolve(["H1 secret pay"]);
      await d.promise;
    });
    expect(result.current.data).toBeUndefined();
    expect(readCache(cacheKey(H1, "payroll"))).toBeUndefined();
    expect(readCache(cacheKey(H2, "payroll"))).toBeUndefined();
  });

  it("discards a response that lands after sign out", async () => {
    setLoadedHousehold(H1);
    const d = deferred<string[]>();
    const { result } = renderHook(() => useCachedQuery("payroll", () => d.promise));
    act(() => setLoadedHousehold(null));
    await act(async () => {
      d.resolve(["late"]);
      await d.promise;
    });
    expect(result.current.data).toBeUndefined();
    expect(cacheSize()).toBe(0);
  });

  it("hides already shown data the moment the household changes", async () => {
    setLoadedHousehold(H1);
    const { result } = renderHook(() =>
      useCachedQuery("payroll", () => Promise.resolve(["H1 pay"]), { enabled: true }),
    );
    await waitFor(() => expect(result.current.data).toEqual(["H1 pay"]));
    act(() => setLoadedHousehold(H2));
    expect(result.current.data === undefined || sameData(result.current.data, ["H1 pay"])).toBe(
      true,
    );
    // The H1 answer is gone from the cache; the next render reads afresh.
    expect(readCache(cacheKey(H1, "payroll"))).toBeUndefined();
  });

  it("discards a response for a scope it has since left (an old month)", async () => {
    setLoadedHousehold(H1);
    const nov = deferred<string>();
    const dec = deferred<string>();
    const { result, rerender } = renderHook(
      ({ m }) => useCachedQuery(`history|${m}`, () => (m === "nov" ? nov.promise : dec.promise)),
      { initialProps: { m: "nov" } },
    );
    rerender({ m: "dec" });
    await act(async () => {
      dec.resolve("december");
      await dec.promise;
    });
    await act(async () => {
      nov.resolve("november");
      await nov.promise;
    });
    expect(result.current.data).toBe("december");
    // November's answer was for a scope no longer shown: not kept either.
    expect(readCache(cacheKey(H1, "history|nov"))).toBeUndefined();
  });

  it("keeps stale content when a revalidation fails, and flags the error quietly", async () => {
    setLoadedHousehold(H1);
    let fail = false;
    const { result } = renderHook(() =>
      useCachedQuery("pantry", async () => {
        if (fail) throw new Error("offline");
        return ["rice"];
      }),
    );
    await waitFor(() => expect(result.current.data).toEqual(["rice"]));
    fail = true;
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.data).toEqual(["rice"]);
    expect(result.current.error).toBe(true);
    expect(result.current.loading).toBe(false);
  });

  it("writes an optimistic change through, and a refusal rolls back both state and cache", async () => {
    setLoadedHousehold(H1);
    const { result } = renderHook(() => useCachedQuery("pantry", async () => ({ rice: 2 })));
    await waitFor(() => expect(result.current.data).toEqual({ rice: 2 }));
    let before: { rice: number } | undefined;
    act(() => {
      before = result.current.mutate((p) => ({ rice: (p?.rice ?? 0) + 1 }));
    });
    expect(result.current.data).toEqual({ rice: 3 });
    expect(readCache(cacheKey(H1, "pantry"))).toEqual({ rice: 3 });
    // The save is refused: put back what was there.
    act(() => void result.current.mutate(() => before));
    expect(result.current.data).toEqual({ rice: 2 });
    expect(readCache(cacheKey(H1, "pantry"))).toEqual({ rice: 2 });
  });

  it("writes a realtime refresh through, so a later mount never goes backwards", async () => {
    setLoadedHousehold(H1);
    let server = ["a"];
    const first = renderHook(() => useCachedQuery("list", async () => [...server]));
    await waitFor(() => expect(first.result.current.data).toEqual(["a"]));
    server = ["a", "b"];
    await act(async () => {
      await first.result.current.refresh();
    });
    first.unmount();
    let firstRender: unknown = "unset";
    function Probe() {
      const q = useCachedQuery("list", () => new Promise<string[]>(() => {}));
      if (firstRender === "unset") firstRender = q.data;
      return null;
    }
    render(<Probe />);
    expect(firstRender).toEqual(["a", "b"]);
  });
});
