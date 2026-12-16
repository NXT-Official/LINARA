// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  announceSwap,
  classifyNavigation,
  installRouterTransitions,
  runViewTransition,
  type NavLocation,
  type RouterLike,
} from "./view-transitions";

type Doc = { startViewTransition?: unknown };

function fakeTransition() {
  const calls: Array<() => unknown> = [];
  const start = vi.fn((update: () => unknown) => {
    calls.push(update);
    const done = Promise.resolve().then(() => update());
    return { updateCallbackDone: done, ready: done, finished: done };
  });
  (document as unknown as Doc).startViewTransition = start;
  return { start, calls };
}

afterEach(() => {
  delete (document as unknown as Doc).startViewTransition;
  delete document.documentElement.dataset.vt;
  vi.restoreAllMocks();
});

const loc = (pathname: string, search: Record<string, unknown> = {}): NavLocation => ({
  pathname,
  search,
});

describe("runViewTransition", () => {
  it("uses document.startViewTransition when it exists, with the kind and direction on <html>", async () => {
    const { start } = fakeTransition();
    const update = vi.fn(() => {
      // Seen from inside the update: the kind is set for the CSS.
      expect(document.documentElement.dataset.vt).toBe("page");
      expect(document.documentElement.style.getPropertyValue("--vt-dir")).toBe("-1");
    });
    await runViewTransition(update, { kind: "page", dir: -1 });
    expect(start).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(1);
    // Cleared once it has finished.
    await Promise.resolve();
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });

  it("just runs the update when the API is missing", async () => {
    const update = vi.fn();
    await runViewTransition(update, { kind: "page" });
    expect(update).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });

  it("still navigates, exactly once, when the API throws", async () => {
    (document as unknown as Doc).startViewTransition = () => {
      throw new Error("InvalidStateError");
    };
    const update = vi.fn();
    await expect(runViewTransition(update, { kind: "push" })).resolves.toBeUndefined();
    expect(update).toHaveBeenCalledTimes(1);
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });
});

describe("classifyNavigation", () => {
  it("sets the direction from the bar order", () => {
    expect(classifyNavigation(loc("/manager/pass"), loc("/manager/pantry"))).toEqual({
      kind: "page",
      dir: 1,
    });
    expect(classifyNavigation(loc("/manager/people/"), loc("/manager/schedule"))).toEqual({
      kind: "page",
      dir: -1,
    });
  });

  it("pushes a member's money page and pops back to the list", () => {
    expect(
      classifyNavigation(loc("/manager/money"), loc("/manager/money", { helper: "h1" })),
    ).toEqual({
      kind: "push",
      dir: 1,
    });
    expect(
      classifyNavigation(loc("/manager/money", { helper: "h1" }), loc("/manager/money")),
    ).toEqual({
      kind: "pop",
      dir: -1,
    });
  });

  it("orders the sign-up steps", () => {
    expect(classifyNavigation(loc("/signup"), loc("/signup", { step: "household" }))).toEqual({
      kind: "step",
      dir: 1,
    });
    expect(classifyNavigation(loc("/signup", { step: "join" }), loc("/signup"))).toEqual({
      kind: "step",
      dir: -1,
    });
  });

  it("animates a tab change only when a sub-tab announced it; nothing for anything else", () => {
    const a = loc("/manager/schedule");
    const b = loc("/manager/schedule", { tab: "events" });
    expect(classifyNavigation(a, b)).toBeNull();
    expect(classifyNavigation(a, b, { dir: 1 })).toEqual({ kind: "swap", dir: 1 });
    expect(classifyNavigation(undefined, b)).toBeNull();
    expect(classifyNavigation(loc("/login"), loc("/manager/pass"))).toBeNull();
    expect(
      classifyNavigation(
        loc("/manager/money", { helper: "a" }),
        loc("/manager/money", { helper: "b" }),
      ),
    ).toBeNull();
  });
});

describe("installRouterTransitions", () => {
  function fakeRouter(from: NavLocation, to: NavLocation) {
    let listener: ((o: { action: { type: string } }) => void) | null = null;
    const router: RouterLike = {
      history: {
        subscribe: (cb) => {
          listener = cb;
          return () => {
            listener = null;
          };
        },
      },
      startViewTransition: (fn) => fn(),
      latestLocation: to,
      state: { resolvedLocation: from, location: from },
    };
    return { router, emit: (type: string) => listener?.({ action: { type } }) };
  }

  it("animates a pushed page change", async () => {
    const { start } = fakeTransition();
    const { router, emit } = fakeRouter(loc("/manager/pass"), loc("/manager/money"));
    const off = installRouterTransitions(router);
    emit("PUSH");
    const commit = vi.fn(async () => {});
    await router.startViewTransition(commit);
    expect(start).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledTimes(1);
    off();
  });

  it.each(["BACK", "FORWARD", "GO"])(
    "skips the transition for a %s (traverse) navigation",
    async (type) => {
      const { start } = fakeTransition();
      const { router, emit } = fakeRouter(
        loc("/manager/money", { helper: "h" }),
        loc("/manager/money"),
      );
      const off = installRouterTransitions(router);
      emit(type);
      const commit = vi.fn(async () => {});
      await router.startViewTransition(commit);
      expect(start).not.toHaveBeenCalled();
      expect(commit).toHaveBeenCalledTimes(1);
      off();
    },
  );

  it("skips after a popstate the history did not report, and animates the next push again", async () => {
    const { start } = fakeTransition();
    const { router, emit } = fakeRouter(loc("/manager/pass"), loc("/manager/people"));
    const off = installRouterTransitions(router);
    window.dispatchEvent(new PopStateEvent("popstate"));
    await router.startViewTransition(async () => {});
    expect(start).not.toHaveBeenCalled();
    emit("PUSH");
    await router.startViewTransition(async () => {});
    expect(start).toHaveBeenCalledTimes(1);
    off();
  });

  it("uses the direction a sub-tab announced", async () => {
    const { start } = fakeTransition();
    const { router, emit } = fakeRouter(
      loc("/manager/pantry"),
      loc("/manager/pantry", { tab: "grocery" }),
    );
    const off = installRouterTransitions(router);
    announceSwap(-1);
    emit("PUSH");
    let seen: string | undefined;
    await router.startViewTransition(async () => {
      seen = `${document.documentElement.dataset.vt}:${document.documentElement.style.getPropertyValue("--vt-dir")}`;
    });
    expect(start).toHaveBeenCalledTimes(1);
    expect(seen).toBe("swap:-1");
    off();
  });

  it("gives the router its own hook back when uninstalled", () => {
    const { router } = fakeRouter(loc("/a"), loc("/b"));
    const original = router.startViewTransition;
    const off = installRouterTransitions(router);
    expect(router.startViewTransition).not.toBe(original);
    off();
    expect(router.startViewTransition).toBe(original);
  });
});
