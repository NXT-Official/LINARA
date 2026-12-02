// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useHouseholdToday } from "./use-household-today";

function Today() {
  const d = useHouseholdToday();
  return <p>{`${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`}</p>;
}

const setVisibility = (state: "visible" | "hidden") => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
};

async function mountAt(local: Date) {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(local);
  render(<Today />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

afterEach(() => {
  setVisibility("visible");
  delete (document as unknown as Record<string, unknown>).visibilityState;
  cleanup();
  vi.useRealTimers();
});

describe("useHouseholdToday", () => {
  it("rolls the date over at the next midnight without a reload, and arms the next one", async () => {
    await mountAt(new Date(2026, 11, 1, 23, 59, 0));
    expect(screen.getByText("2026-12-1")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(screen.getByText("2026-12-1")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(32_000);
    });
    expect(screen.getByText("2026-12-2")).toBeTruthy();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    });
    expect(screen.getByText("2026-12-3")).toBeTruthy();
  });

  it("recomputes when the page becomes visible again, and not while hidden", async () => {
    await mountAt(new Date(2026, 11, 1, 22, 0, 0));
    vi.setSystemTime(new Date(2026, 11, 2, 9, 0, 0));
    await act(async () => setVisibility("hidden"));
    expect(screen.getByText("2026-12-1")).toBeTruthy();
    await act(async () => setVisibility("visible"));
    expect(screen.getByText("2026-12-2")).toBeTruthy();
  });

  it("clears its timer and listener on unmount", async () => {
    await mountAt(new Date(2026, 11, 1, 23, 59, 0));
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
    expect(() => setVisibility("visible")).not.toThrow();
  });
});
