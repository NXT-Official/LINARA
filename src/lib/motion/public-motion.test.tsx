// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";

import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  LEAVE_MAX_MS,
  arriveStill,
  fade,
  leavePublicPage,
  plain,
  type PublicPage,
  slide,
  usePublicMotion,
} from "./public-motion";
import { installRouterTransitions, type NavLocation, type RouterLike } from "./view-transitions";

function Page({ page, pieces = 1 }: { page: PublicPage; pieces?: number }) {
  return (
    <div {...usePublicMotion(page)}>
      {Array.from({ length: pieces }, (_, i) => (
        <p key={i} id={`p${i}`} {...slide(i)} />
      ))}
    </div>
  );
}

const root = () => document.querySelector<HTMLElement>("[data-public]")!;
const flush = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

/** Pretends the browser is playing the exit; `end()` finishes it. */
function exitAnimation(name = "slide-out") {
  let end = () => {};
  let cancel = () => {};
  const finished = new Promise<void>((resolve, reject) => {
    end = resolve;
    cancel = () => reject(new DOMException("cancelled", "AbortError"));
  });
  Element.prototype.getAnimations = () => [
    { animationName: name, finished } as unknown as Animation,
  ];
  return { end, cancel };
}

beforeEach(async () => {
  // Back to the first visit's state: everything slides in.
  await leavePublicPage("/a", "/b", async () => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (Element.prototype as Partial<Element>).getAnimations;
  delete (window as Partial<Window>).matchMedia;
});

describe("leaving a public page", () => {
  it("opens the next page only once the old one has slid away", async () => {
    render(<Page page="landing" />);
    const { end } = exitAnimation();
    const commit = vi.fn(async () => {});
    const left = leavePublicPage("/", "/login", commit)!;
    await flush();
    expect(root().dataset.leave).toBe("all");
    expect(commit).not.toHaveBeenCalled();
    end();
    await left;
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it.each(["cancelled", "never ends"])("still opens it when the exit is %s", async (how) => {
    vi.useFakeTimers();
    render(<Page page="landing" />);
    const { cancel } = exitAnimation();
    const commit = vi.fn(async () => {});
    const left = leavePublicPage("/", "/signup", commit)!;
    if (how === "cancelled") cancel();
    else await vi.advanceTimersByTimeAsync(LEAVE_MAX_MS);
    await left;
    expect(commit).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits for nothing without an exit to play (reduced motion, an old browser, another animation)", async () => {
    vi.useFakeTimers();
    render(<Page page="landing" />);
    const commit = vi.fn(async () => {});
    await leavePublicPage("/", "/login", commit);
    exitAnimation("ln-fade");
    await leavePublicPage("/", "/login", commit);
    expect(commit).toHaveBeenCalledTimes(2);
  });

  it("shows the page again when the change fails, and passes the failure on", async () => {
    render(<Page page="landing" />);
    await expect(
      leavePublicPage("/", "/login", async () => {
        throw new Error("no chunk");
      }),
    ).rejects.toThrow("no chunk");
    expect(root().dataset.leave).toBeUndefined();
  });

  it("two quick taps: the first one ending does not bring the page back under the second", async () => {
    render(<Page page="landing" />);
    const a = exitAnimation();
    const first = leavePublicPage("/", "/login", async () => {})!;
    await flush();
    const b = exitAnimation();
    const second = leavePublicPage("/", "/signup", async () => {})!;
    a.end();
    await first;
    expect(root().dataset.leave).toBe("all");
    b.end();
    await second;
    expect(root().dataset.leave).toBeUndefined();
  });

  it("does nothing for the same page (a section link, a sign-up step) or outside the public pages", () => {
    const commit = vi.fn(async () => {});
    expect(leavePublicPage("/manager/pass", "/login", commit)).toBeNull();
    render(<Page page="auth" />);
    expect(leavePublicPage("/signup", "/signup/", commit)).toBeNull();
    expect(root().dataset.leave).toBeUndefined();
    expect(commit).not.toHaveBeenCalled();
  });
});

describe("what slides on the next page", () => {
  const arriveAfter = async (from: PublicPage, a: string, b: string, to: PublicPage) => {
    render(<Page page={from} />);
    let leave: string | undefined;
    await leavePublicPage(a, b, async () => {
      leave = root().dataset.leave;
    });
    cleanup();
    render(<Page page={to} />);
    return [leave, root().dataset.arrive];
  };

  it("everything on a first visit", () => {
    render(<Page page="landing" />);
    expect(root().dataset.arrive).toBe("all");
  });

  it("only the form between sign-in and sign-up, everything to and from the home page", async () => {
    expect(await arriveAfter("auth", "/login", "/signup", "auth")).toEqual(["card", "card"]);
    cleanup();
    expect(await arriveAfter("landing", "/", "/login", "auth")).toEqual(["all", "all"]);
    cleanup();
    expect(await arriveAfter("auth", "/login", "/", "landing")).toEqual(["all", "all"]);
    cleanup();
    expect(await arriveAfter("reading", "/terms", "/login", "auth")).toEqual(["all", "all"]);
  });

  it("nothing after Back or Forward, and everything again after the next link", async () => {
    arriveStill();
    expect(await arriveAfter("landing", "/", "/", "landing")).toEqual([undefined, "still"]);
    cleanup();
    expect(await arriveAfter("landing", "/", "/login", "auth")).toEqual(["all", "all"]);
  });
});

describe("pieces further down the page", () => {
  type Entry = Pick<IntersectionObserverEntry, "isIntersecting"> & { bottom: number };
  let tell: (el: Element, e: Entry) => void;
  const watched = new Set<Element>();
  const disconnect = vi.fn();

  function scrolling(tops: number[]) {
    watched.clear();
    disconnect.mockReset();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: IntersectionObserverCallback) {
          tell = (target, { isIntersecting, bottom }) =>
            cb(
              [
                { target, isIntersecting, boundingClientRect: { bottom } },
              ] as unknown as IntersectionObserverEntry[],
              this as unknown as IntersectionObserver,
            );
        }
        observe = (el: Element) => watched.add(el);
        unobserve = (el: Element) => watched.delete(el);
        disconnect = disconnect;
      },
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      return { top: tops[Number(this.id.slice(1))] ?? 0 } as DOMRect;
    });
  }
  const seen = (i: number) => document.getElementById(`p${i}`)!.dataset.seen;

  it("wait out of sight, and slide in once when reached; what is on screen is never hidden", () => {
    scrolling([0, window.innerHeight - 1, window.innerHeight + 1, 5000]);
    render(<Page page="landing" pieces={4} />);
    expect([0, 1, 2, 3].map(seen)).toEqual([undefined, undefined, "wait", "wait"]);
    const el = document.getElementById("p2")!;
    tell(el, { isIntersecting: false, bottom: 900 });
    expect(seen(2)).toBe("wait");
    tell(el, { isIntersecting: true, bottom: 700 });
    expect(seen(2)).toBe("in");
    expect(watched.has(el)).toBe(false);
  });

  it("are simply there when a link jumped past them", () => {
    scrolling([5000]);
    render(<Page page="landing" />);
    tell(document.getElementById("p0")!, { isIntersecting: false, bottom: -10 });
    expect(seen(0)).toBe("past");
    expect(watched.size).toBe(0);
  });

  it("are never hidden with reduced motion, or in a browser that cannot watch for them", () => {
    scrolling([5000]);
    window.matchMedia = ((q: string) => ({ matches: q.includes("reduce") })) as never;
    render(<Page page="landing" />);
    expect(seen(0)).toBeUndefined();
    cleanup();
    vi.stubGlobal("IntersectionObserver", undefined);
    window.matchMedia = (() => ({ matches: false })) as never;
    render(<Page page="landing" />);
    expect(seen(0)).toBeUndefined();
  });

  it("are never hidden on a page someone went Back to", () => {
    scrolling([5000]);
    arriveStill();
    render(<Page page="landing" />);
    expect(seen(0)).toBeUndefined();
    expect(watched.size).toBe(0);
  });

  it("are never hidden when they are simply there", () => {
    scrolling([5000, 5000]);
    function Mixed() {
      return (
        <div {...usePublicMotion("landing")}>
          <p id="p0" {...plain()} />
          <p id="p1" {...fade()} />
        </div>
      );
    }
    render(<Mixed />);
    expect([0, 1].map(seen)).toEqual([undefined, "wait"]);
    expect(watched.size).toBe(1);
  });

  it("stops watching when the page goes", () => {
    scrolling([5000]);
    render(<Page page="landing" />).unmount();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});

describe("through the router", () => {
  function go(from: string, to: string, action: string) {
    let listener: ((o: { action: { type: string } }) => void) | null = null;
    const at = (pathname: string): NavLocation => ({ pathname, search: {} });
    const router: RouterLike = {
      history: {
        subscribe: (cb) => {
          listener = cb;
          return () => {};
        },
      },
      startViewTransition: (fn) => fn(),
      latestLocation: at(to),
      state: { resolvedLocation: at(from), location: at(from) },
    };
    const off = installRouterTransitions(router);
    listener!({ action: { type: action } });
    let leave: string | undefined;
    const commit = vi.fn(async () => {
      leave = root().dataset.leave;
    });
    return Promise.resolve(router.startViewTransition(commit)).then(() => {
      off();
      expect(commit).toHaveBeenCalledTimes(1);
      return leave;
    });
  }

  it("a link slides the page away; Back does not, and the page it returns to is still", async () => {
    render(<Page page="landing" />);
    expect(await go("/", "/login", "PUSH")).toBe("all");
    expect(await go("/login", "/", "BACK")).toBeUndefined();
    cleanup();
    render(<Page page="landing" />);
    expect(root().dataset.arrive).toBe("still");
  });

  it("signing in slides the sign-in page away", async () => {
    render(<Page page="auth" />);
    expect(await go("/login", "/manager/pass", "REPLACE")).toBe("all");
  });
});

describe("the styles", () => {
  const css = fs.readFileSync(path.resolve(__dirname, "../../styles.css"), "utf8");
  const flat = css.replace(/\s+/g, " ");
  const reduced = flat.slice(flat.lastIndexOf("@media (prefers-reduced-motion: reduce)"));

  const rule = (kind: string) => {
    const head = kind ? `[data-slide="${kind}"] {` : " [data-slide] {";
    const at = flat.indexOf(head);
    expect(at).toBeGreaterThan(-1);
    return flat.slice(at + head.length, flat.indexOf("}", at));
  };

  it("come from where their kind says, from above without one", () => {
    expect(flat).toContain(
      "@keyframes slide-in { from { opacity: var(--slide-fade); transform: translate(var(--in-x), var(--in-y)) scale(var(--in-scale)); } 45% { opacity: 1; } }",
    );
    expect(rule("")).toContain(
      "--in-x: 0px; --in-y: calc(var(--slide-y) * -1); --in-scale: 1; animation: slide-in ",
    );
    expect(rule("left")).toMatch(/--in-x: calc\(clamp\([^)]*\) \* -1\); --in-y: 0px;/);
    expect(rule("right")).toMatch(/--in-x: clamp\([^)]*\); --in-y: 0px;/);
    expect(rule("up")).toMatch(/--in-y: \d+px;/);
    expect(rule("grow")).toMatch(/--in-y: 0px; --in-scale: 0\.\d+;/);
    expect(rule("fade")).toContain("animation-name: slide-in-fade;");
    expect(rule("plain")).toContain("animation: none;");
  });

  it("all leave upwards", () => {
    expect(flat).toContain(
      "@keyframes slide-out { 40% { opacity: 1; } to { opacity: var(--slide-fade); transform: translateY(calc(var(--slide-y) * -1)); } }",
    );
    for (const kind of ["fade", "left", "right", "up", "grow", "plain"])
      expect(rule(kind)).not.toContain("--slide-y");
  });

  it("hold still with reduced motion, and show what was waiting", () => {
    expect(reduced).toMatch(
      /\.ln-uncover > \*, \[data-slide\], \[data-leave\] \[data-slide\] \{ animation: none; \}/,
    );
    expect(reduced).toContain('[data-slide][data-seen="wait"] { opacity: 1; }');
  });

  it("put the footer in its place when someone tabs into it", () => {
    expect(flat).toContain(".ln-uncover:has(:focus-visible) > * { animation: none; }");
  });

  it("print what was waiting", () => {
    expect(flat).toContain('@media print { [data-slide][data-seen="wait"] { opacity: 1; } }');
  });
});
