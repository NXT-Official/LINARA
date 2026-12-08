// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LandingPage } from "./components/landing-page";

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<object>()),
  Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const startViewTransition = vi.fn((update: () => unknown) => {
  const done = Promise.resolve(update());
  return { updateCallbackDone: done, ready: done, finished: done };
});
let calm = false;

beforeEach(() => {
  calm = false;
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("no-preference") ? !calm : query.includes("reduce") && calm,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  (document as unknown as { startViewTransition: unknown }).startViewTransition =
    startViewTransition;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  startViewTransition.mockClear();
  delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
});

const hero = () => document.getElementById("top")!;
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const toMember = () => press("For your members");
const toManager = () => press("For you, the manager");
const phone = () => within(hero()).getByRole("img", { name: /Today screen in Linara/ });
const has = (text: string) => within(phone()).queryAllByText(text).length;
/** What only the manager's screen, and only the member's, says. */
const MANAGER = "Plan ahead";
const MEMBER = "Mark as done";
/** jsdom has no AnimationEvent, so there React listens for the prefixed name only. */
const animationEnds = (el: Element) =>
  act(() => {
    el.dispatchEvent(new Event("webkitAnimationEnd", { bubbles: true }));
  });
const endFade = () => {
  const coming = hero().querySelector("[data-swap='in']");
  if (!coming) throw new Error("nothing is fading in");
  animationEnds(coming);
};

describe("switching the phone between the manager and the members", () => {
  it("never uses the page-wide transition, which redraws everything below", () => {
    render(<LandingPage />);
    toMember();
    toManager();
    const list = screen.getByRole("group", { name: "Linara features" });
    for (const tab of within(list).getAllByRole("button")) fireEvent.click(tab);
    expect(startViewTransition).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.vt).toBeUndefined();
  });

  it("keeps the same phone and cards in place: only what is on them changes", () => {
    render(<LandingPage />);
    const body = phone();
    const places = [...hero().querySelectorAll("[data-slide]")];
    toMember();
    expect(phone()).toBe(body);
    expect([...hero().querySelectorAll("[data-slide]")]).toEqual(places);
    expect(has(MEMBER)).toBe(1);
  });

  it("the new screen fades in over the old one, which then goes", () => {
    render(<LandingPage />);
    expect(hero().querySelector("[data-swap]")).toBeNull();
    toMember();
    expect([has(MANAGER), has(MEMBER)]).toEqual([1, 1]);
    const coming = phone().querySelector("[data-swap='in']")!;
    const going = phone().querySelector("[data-swap='out']")!;
    expect(coming.textContent).toContain(MEMBER);
    expect(going.textContent).toContain(MANAGER);
    // On top, so the phone is never empty in between.
    expect(going.compareDocumentPosition(coming)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    endFade();
    expect([has(MANAGER), has(MEMBER)]).toEqual([0, 1]);
    expect(hero().querySelector("[data-swap]")).toBeNull();
  });

  it("a fade ending inside the screen does not cut this one short", () => {
    render(<LandingPage />);
    toMember();
    animationEnds(phone().querySelector("[data-swap='in']")!.firstElementChild!);
    expect(has(MANAGER)).toBe(1);
    endFade();
    expect(has(MANAGER)).toBe(0);
  });

  it("ends on the last one pressed, with one screen left, however fast", () => {
    render(<LandingPage />);
    for (const go of [toMember, toManager, toMember, toMember, toManager]) go();
    endFade();
    expect([has(MANAGER), has(MEMBER)]).toEqual([1, 0]);
  });

  it("reduced motion: changes at once", () => {
    calm = true;
    render(<LandingPage />);
    toMember();
    expect([has(MANAGER), has(MEMBER)]).toEqual([0, 1]);
    expect(hero().querySelector("[data-swap]")).toBeNull();
  });
});
