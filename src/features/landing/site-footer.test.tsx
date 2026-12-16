// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SiteFooter } from "./components/site-footer";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<object>()),
  Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

type Callback = (entries: { isIntersecting: boolean }[]) => void;
let watchers: { callback: Callback; target?: Element }[] = [];
class Observer {
  me: { callback: Callback; target?: Element };
  constructor(callback: Callback) {
    this.me = { callback };
    watchers.push(this.me);
  }
  observe(target: Element) {
    this.me.target = target;
  }
  disconnect() {
    watchers = watchers.filter((w) => w !== this.me);
  }
}
const footerSeen = (...seen: boolean[]) =>
  act(() => {
    const watcher = watchers.find((w) => w.target?.tagName === "FOOTER");
    if (!watcher) throw new Error("nothing watches the footer");
    watcher.callback(seen.map((isIntersecting) => ({ isIntersecting })));
  });
const green = () => document.documentElement.hasAttribute("data-footer");

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  watchers = [];
});

describe("behind the page, past the footer", () => {
  it("is the footer's colour only while the footer is on screen", () => {
    vi.stubGlobal("IntersectionObserver", Observer);
    render(<SiteFooter />);
    expect(green()).toBe(false);
    footerSeen(true);
    expect(green()).toBe(true);
    footerSeen(false);
    expect(green()).toBe(false);
  });

  it("a fast flick, reported all at once, ends on where it stopped", () => {
    vi.stubGlobal("IntersectionObserver", Observer);
    render(<SiteFooter />);
    footerSeen(false, true);
    expect(green()).toBe(true);
    footerSeen(true, false);
    expect(green()).toBe(false);
  });

  it("does not follow the reader to the next page", () => {
    vi.stubGlobal("IntersectionObserver", Observer);
    const { unmount } = render(<SiteFooter />);
    footerSeen(true);
    unmount();
    expect(green()).toBe(false);
    expect(watchers).toHaveLength(0);
  });

  it("a browser that cannot watch still shows the footer", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    expect(render(<SiteFooter />).container.querySelector("footer")).not.toBeNull();
    expect(green()).toBe(false);
  });
});
