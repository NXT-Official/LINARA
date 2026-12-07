// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * One month of grocery history, stale-while-revalidate: a month seen before
 * is "ready" on the first render (no spinner, no skeleton), a cold month is
 * "loading" (the skeleton), a failed re-read keeps what is shown, and a
 * response from before a household switch is never shown. The server
 * function is the boundary (mocked); the hook and the cache are real.
 */
const server = vi.hoisted(() => ({ listGroceryHistoryFn: vi.fn() }));
vi.mock("../grocery-runs.actions", () => ({
  listGroceryHistoryFn: server.listGroceryHistoryFn,
}));
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({ session: { token: "tok" } }),
}));

import { resetHouseholdScopeForTests, setLoadedHousehold } from "@/lib/household-scope";

import { useGroceryHistory } from "./use-grocery-history";

const H1 = "10000000-0000-4000-8000-000000000001";
const H2 = "10000000-0000-4000-8000-000000000002";
const DEC = new Date(2026, 11, 1);
const history = (name: string) => ({
  runs: [],
  outside: [{ id: name, name, price: 12 }],
  outsideReceipts: [],
});

beforeEach(() => {
  resetHouseholdScopeForTests();
  setLoadedHousehold(H1);
  server.listGroceryHistoryFn.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useGroceryHistory with the data cache", () => {
  it("a cold month is loading (the skeleton's cue), with an empty history", () => {
    server.listGroceryHistoryFn.mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useGroceryHistory(DEC));
    expect(result.current.state).toBe("loading");
    expect(result.current.history.outside).toEqual([]);
  });

  it("a month seen before is ready on the first render of a return visit", async () => {
    server.listGroceryHistoryFn.mockResolvedValue(history("eggs"));
    const first = renderHook(() => useGroceryHistory(DEC));
    await waitFor(() => expect(first.result.current.state).toBe("ready"));
    first.unmount();
    server.listGroceryHistoryFn.mockReturnValue(new Promise(() => {}));
    const states: string[] = [];
    renderHook(() => {
      const h = useGroceryHistory(DEC);
      states.push(`${h.state}:${h.history.outside.map((g) => g.name).join()}`);
      return h;
    });
    expect(states[0]).toBe("ready:eggs");
  });

  it("a failed re-read keeps the month on screen (no error page over good content)", async () => {
    server.listGroceryHistoryFn.mockResolvedValue(history("eggs"));
    const { result } = renderHook(() => useGroceryHistory(DEC));
    await waitFor(() => expect(result.current.state).toBe("ready"));
    server.listGroceryHistoryFn.mockRejectedValue(new Error("offline"));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.state).toBe("ready");
    expect(result.current.history.outside[0]?.name).toBe("eggs");
  });

  it("with nothing read and the read failing, it says error (the retry line), not loading forever", async () => {
    server.listGroceryHistoryFn.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useGroceryHistory(DEC));
    await waitFor(() => expect(result.current.state).toBe("error"));
  });

  it("a household switch between mount and response shows nothing from the old household", async () => {
    let resolve!: (v: unknown) => void;
    server.listGroceryHistoryFn.mockReturnValue(new Promise((r) => (resolve = r)));
    const { result } = renderHook(() => useGroceryHistory(DEC));
    act(() => setLoadedHousehold(H2));
    await act(async () => {
      resolve(history("H1 receipt"));
    });
    expect(result.current.history.outside).toEqual([]);
    expect(result.current.state).not.toBe("ready");
  });
});
