// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  RENDER_WAIT_MS,
  installRouterTransitions,
  markPageRendered,
  waitForPageRender,
  type RouterLike,
} from "./view-transitions";

/**
 * A page transition must take its "new" picture when the new page has drawn
 * its first frame (cached content or skeleton), not an empty well, and must
 * never hold a navigation up for long.
 */
afterEach(() => {
  vi.useRealTimers();
  delete (document as { startViewTransition?: unknown }).startViewTransition;
});

describe("waitForPageRender", () => {
  it("resolves as soon as that location has been drawn", async () => {
    let done = false;
    const p = waitForPageRender("/manager/pantry?x=1").then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
    markPageRendered("/manager/pantry?x=1");
    await p;
    expect(done).toBe(true);
  });

  it("is not satisfied by another location being drawn", async () => {
    vi.useFakeTimers();
    let done = false;
    void waitForPageRender("/manager/money").then(() => (done = true));
    markPageRendered("/manager/people");
    await vi.advanceTimersByTimeAsync(RENDER_WAIT_MS - 10);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(done).toBe(true);
  });

  it("gives up after a short timeout, so a navigation is never held", async () => {
    vi.useFakeTimers();
    let done = false;
    void waitForPageRender("/never").then(() => (done = true));
    await vi.advanceTimersByTimeAsync(RENDER_WAIT_MS + 1);
    expect(done).toBe(true);
  });
});

describe("router page transitions wait for the new page's first frame", () => {
  it("the transition's update finishes only after the new page reports it is drawn", async () => {
    const order: string[] = [];
    let update: (() => Promise<unknown>) | null = null;
    (document as unknown as { startViewTransition: unknown }).startViewTransition = (
      cb: () => Promise<unknown>,
    ) => {
      update = cb;
      const updateCallbackDone = cb().then(() => order.push("snapshot"));
      return { finished: updateCallbackDone, ready: Promise.resolve(), updateCallbackDone };
    };
    const router: RouterLike = {
      history: { subscribe: () => () => {} },
      startViewTransition: () => {},
      latestLocation: { pathname: "/manager/pantry", search: {}, href: "/manager/pantry" },
      state: { location: { pathname: "/manager/pass", search: {} } },
    };
    const uninstall = installRouterTransitions(router);
    const run = router.startViewTransition(async () => {
      order.push("commit");
    }) as Promise<void>;
    // Well past any microtask: the picture must still be waiting for the page.
    await new Promise((r) => setTimeout(r, 40));
    expect(update).not.toBeNull();
    expect(order).toEqual(["commit"]);
    markPageRendered("/manager/pantry");
    await run;
    expect(order).toEqual(["commit", "snapshot"]);
    uninstall();
  });
});
