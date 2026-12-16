// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockMatchMedia } from "@/test/match-media";

import { DESKTOP_QUERY, useIsDesktop } from "./use-is-desktop";

function Probe() {
  return <p>{useIsDesktop() ? "desktop" : "phone"}</p>;
}

const original = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = original;
});

describe("useIsDesktop", () => {
  it("asks the lg breakpoint and answers desktop when it matches", () => {
    const mm = mockMatchMedia(true);
    render(<Probe />);
    expect(screen.getByText("desktop")).toBeTruthy();
    expect(mm.queries).toEqual([DESKTOP_QUERY]);
    expect(DESKTOP_QUERY).toBe("(min-width: 1024px)");
  });

  it("answers phone when it does not match", () => {
    mockMatchMedia(false);
    render(<Probe />);
    expect(screen.getByText("phone")).toBeTruthy();
  });

  it("is the phone layout on the very first render, then switches after mount", () => {
    mockMatchMedia(true);
    const seen: string[] = [];
    function Spy() {
      const d = useIsDesktop();
      seen.push(d ? "desktop" : "phone");
      return null;
    }
    render(<Spy />);
    expect(seen[0]).toBe("phone");
    expect(seen.at(-1)).toBe("desktop");
  });

  it("follows the window when it is resized across the breakpoint, and stops listening on unmount", () => {
    const mm = mockMatchMedia(false);
    const { unmount } = render(<Probe />);
    mm.set(true);
    expect(screen.getByText("desktop")).toBeTruthy();
    mm.set(false);
    expect(screen.getByText("phone")).toBeTruthy();
    expect(mm.listeners.size).toBe(1);
    unmount();
    expect(mm.listeners.size).toBe(0);
  });

  it("stays on the phone layout where there is no matchMedia", () => {
    // @ts-expect-error simulating an old or server-like environment
    window.matchMedia = undefined;
    render(<Probe />);
    expect(screen.getByText("phone")).toBeTruthy();
  });

  it("does not throw when unmounted before the media query answers", () => {
    mockMatchMedia(true);
    const { unmount } = render(<Probe />);
    expect(() => unmount()).not.toThrow();
    vi.restoreAllMocks();
  });
});
