// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { useEntrance } from "./use-entrance";

describe("useEntrance", () => {
  it("plays a rise on the first frame when the content is ready (cached)", () => {
    const { result } = renderHook(() => useEntrance("day-1"));
    expect(result.current).toEqual({ play: "a", mode: "rise" });
  });

  it("plays nothing while the skeleton shows, then one fade when the content lands", () => {
    const { result, rerender } = renderHook(({ k }) => useEntrance(k), {
      initialProps: { k: null as string | null },
    });
    expect(result.current.play).toBeUndefined();
    rerender({ k: "day-1" });
    expect(result.current).toEqual({ play: "a", mode: "fade" });
  });

  it("never replays for the same key (a re-read landing, a realtime update)", () => {
    const { result, rerender } = renderHook(({ k }) => useEntrance(k), {
      initialProps: { k: "day-1" as string | null },
    });
    for (let i = 0; i < 5; i++) rerender({ k: "day-1" });
    expect(result.current).toEqual({ play: "a", mode: "rise" });
  });

  it("rises again for another ready day, fades for one that had to load", () => {
    const { result, rerender } = renderHook(({ k }) => useEntrance(k), {
      initialProps: { k: "day-1" as string | null },
    });
    rerender({ k: "day-2" });
    expect(result.current).toEqual({ play: "b", mode: "rise" });
    rerender({ k: null });
    rerender({ k: "day-3" });
    expect(result.current).toEqual({ play: "a", mode: "fade" });
    rerender({ k: "day-4" });
    expect(result.current).toEqual({ play: "b", mode: "rise" });
  });
});
