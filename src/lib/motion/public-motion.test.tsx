// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";

import { cleanup, render } from "@testing-library/react";
import { StrictMode } from "react";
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

/** The green, between the home page's disc and the sign-in panel. */
describe("the green carries over", () => {
  const DISC = { left: 700, top: -200, width: 800, height: 800 };
  const PANEL = { left: 0, top: 0, width: 640, height: 900 };
  type Call = {
    el: HTMLElement;
    frames: Keyframe[];
    end: () => void;
    cancel: () => void;
    paused: boolean;
  };
  let calls: Call[] = [];
  let rects: Record<string, typeof DISC>;

  function Green({ page }: { page: PublicPage }) {
    return (
      <div {...usePublicMotion(page)}>
        <header data-green="" data-testid={page} {...slide(0, undefined, "panel")}>
          <p {...slide(1)} />
        </header>
      </div>
    );
  }
  const layer = () => document.querySelector<HTMLElement>("[data-carry-layer]");
  const glide = () => calls.find((c) => String(c.frames[0].transform).includes("translate("));

  beforeEach(() => {
    calls = [];
    rects = { landing: DISC, auth: PANEL };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const r = rects[(this as HTMLElement).dataset.testid ?? ""] ?? {
        left: 0,
        top: 0,
        width: 0,
        height: 0,
      };
      return { ...r, right: r.left + r.width, bottom: r.top + r.height } as DOMRect;
    });
    Element.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
      let end = () => {};
      let fail = () => {};
      const finished = new Promise<void>((resolve, reject) => {
        end = resolve;
        fail = () => reject(new DOMException("cancelled", "AbortError"));
      });
      const cancel = vi.fn(() => fail());
      const call: Call = { el: this, frames, end, cancel, paused: false };
      calls.push(call);
      const pause = () => (call.paused = true);
      const play = () => (call.paused = false);
      return { finished, cancel, pause, play } as unknown as Animation;
    } as unknown as Element["animate"];
  });
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).animate;
  });

  const go = async (from: PublicPage, a: string, b: string, to: PublicPage) => {
    const old = render(<Green page={from} />);
    let held: boolean | undefined;
    await leavePublicPage(a, b, async () => {
      held = root().hasAttribute("data-hold");
      old.unmount();
      render(<Green page={to} />);
    });
    return held;
  };

  it.each([
    ["landing", "/", "/login", "auth", "translate(700px, -200px) scale(1.25, 0.8888888888888888)"],
    ["auth", "/signup", "/", "landing", "translate(-700px, 200px) scale(0.8, 1.125)"],
  ] as const)(
    "%s: stays while the rest leaves, then glides from where it was",
    async (from, a, b, to, start) => {
      expect(await go(from, a, b, to)).toBe(true);
      expect(root().hasAttribute("data-carry")).toBe(true);
      expect(glide()!.frames.map((f) => f.transform)).toEqual([start, "none"]);
      // The disc fills its box on the sign-in side, and only there.
      const disc = calls.find((c) => c.el.parentElement === glide()!.el)!;
      const shapes = ["scale(1)", "scale(1.42)"];
      expect(disc.frames.map((f) => f.transform)).toEqual(
        to === "auth" ? shapes : shapes.reverse(),
      );
      for (const c of calls) c.end();
      await flush();
      expect(layer()).toBeNull();
      expect(root().hasAttribute("data-carry")).toBe(false);
    },
  );

  it("scrolled past it: a green disc rises while the page leaves, and carries on from there", async () => {
    rects.landing = { ...DISC, top: -3000 };
    render(<Green page="landing" />);
    const { end } = exitAnimation();
    const left = leavePublicPage("/", "/login", async () => {})!;
    await flush();
    const rise = root().querySelector("[data-rise-layer]");
    expect(rise).not.toBeNull();
    expect(calls[0].el).toBe(rise);
    end();
    await left;
  });

  it("still glides when React mounts the page twice (StrictMode), with one copy", async () => {
    const old = render(<Green page="landing" />);
    await leavePublicPage("/", "/login", async () => {
      old.unmount();
      render(
        <StrictMode>
          <Green page="auth" />
        </StrictMode>,
      );
    });
    await flush();
    expect(document.querySelectorAll("[data-carry-layer]")).toHaveLength(1);
    expect(root().hasAttribute("data-carry")).toBe(true);
  });

  describe("a browser that stops drawing as the page opens", () => {
    let tick: (at: number) => void;
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      let next: FrameRequestCallback | null = null;
      vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
        next = cb;
        return 1;
      });
      vi.stubGlobal("cancelAnimationFrame", () => (next = null));
      tick = (at) => {
        const cb = next;
        next = null;
        cb?.(at);
      };
    });

    it("the green waits it out with the rest of the page, then goes", async () => {
      await go("landing", "/", "/login", "auth");
      for (const at of [0, 17, 300, 317]) tick(at);
      expect(glide()!.paused).toBe(true);
      expect(root().dataset.carry).toBe("wait");
      for (const at of [334, 351, 368]) tick(at);
      expect(calls.every((c) => !c.paused)).toBe(true);
      expect(root().dataset.carry).toBe("");
    });

    it("waits as long on a fast screen, where three frames are over in 17ms", async () => {
      await go("landing", "/", "/login", "auth");
      for (const at of [0, 5.5, 11, 16.5, 22, 306]) tick(at);
      expect(glide()!.paused).toBe(true);
      for (let at = 311.5; at < 380; at += 5.5) tick(at);
      expect(glide()!.paused).toBe(false);
    });

    it("never draws steadily: it goes all the same", async () => {
      await go("landing", "/", "/login", "auth");
      expect(glide()!.paused).toBe(true);
      vi.advanceTimersByTime(600);
      expect(glide()!.paused).toBe(false);
      expect(root().dataset.carry).toBe("");
    });

    it("the page goes while waiting: no timer is left", async () => {
      await go("landing", "/", "/login", "auth");
      cleanup();
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it("the page goes mid-glide: the animation is cancelled, nothing is left behind", async () => {
    await go("landing", "/", "/login", "auth");
    const g = glide()!;
    cleanup();
    expect(g.cancel).toHaveBeenCalled();
    await flush();
    expect(layer()).toBeNull();
  });

  it("the change fails: the green is let go, and does not glide later", async () => {
    rects.landing = { ...DISC, top: -3000 };
    render(<Green page="landing" />);
    await expect(
      leavePublicPage("/", "/login", async () => {
        throw new Error("no chunk");
      }),
    ).rejects.toThrow("no chunk");
    expect(root().hasAttribute("data-hold")).toBe(false);
    expect(document.querySelector("[data-rise-layer]")).toBeNull();
    cleanup();
    render(<Green page="auth" />);
    expect(glide()).toBeUndefined();
  });

  it("Back before the new page drew: no glide", async () => {
    render(<Green page="landing" />);
    await leavePublicPage("/", "/login", async () => {});
    cleanup();
    arriveStill();
    render(<Green page="auth" />);
    expect(glide()).toBeUndefined();
  });

  it.each([
    ["sign-in to sign-up", "auth", "/login", "/signup", "auth"],
    ["the terms", "landing", "/", "/terms", "reading"],
    ["into the app", "auth", "/login", "/manager/pass", "reading"],
  ] as const)("not for %s", async (_, from, a, b, to) => {
    expect(await go(from, a, b, to)).toBe(false);
    expect(calls).toEqual([]);
  });

  it("not with reduced motion, nor in a browser that can't", async () => {
    window.matchMedia = (() => ({ matches: true })) as unknown as typeof window.matchMedia;
    expect(await go("landing", "/", "/login", "auth")).toBe(false);
    expect(calls).toEqual([]);
    cleanup();
    delete (window as Partial<Window>).matchMedia;
    delete (Element.prototype as Partial<Element>).animate;
    expect(await go("landing", "/", "/login", "auth")).toBe(false);
    expect(layer()).toBeNull();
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
