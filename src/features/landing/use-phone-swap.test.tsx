// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { usePhoneSwap } from "./use-phone-swap";

type Doc = { startViewTransition?: unknown };

function Demo() {
  const { shown, show, slot, phone } = usePhoneSwap<"a" | "b">("a");
  return (
    <>
      <button onClick={() => show("a")}>{"to a"}</button>
      <button onClick={() => show("b")}>{"to b"}</button>
      <div {...slot} data-testid="slot">
        <div key={shown} {...phone} data-testid="phone">
          {shown}
        </div>
      </div>
    </>
  );
}

const phone = () => screen.getByTestId("phone");
const press = (name: string) => fireEvent.click(screen.getByText(name));

afterEach(() => {
  cleanup();
  delete (document as unknown as Doc).startViewTransition;
});

describe("switching the phone", () => {
  it("the first phone comes with the page; each one after it slides down by itself", () => {
    render(<Demo />);
    expect(phone().hasAttribute("data-slide")).toBe(false);
    press("to b");
    expect(phone().textContent).toBe("b");
    expect(phone().hasAttribute("data-slide")).toBe(true);
    expect(phone().style.getPropertyValue("--slide-y")).not.toBe("");
    // Also back on the first one, and as a new element, so the motion plays again.
    const b = phone();
    press("to a");
    expect(phone()).not.toBe(b);
    expect(phone().hasAttribute("data-slide")).toBe(true);
  });

  it("sends the old one away where the browser can, moving only the phone", () => {
    const kinds: (string | undefined)[] = [];
    const start = vi.fn((update: () => unknown) => {
      kinds.push(document.documentElement.dataset.vt);
      expect(screen.getByTestId("slot").hasAttribute("data-vt-swap")).toBe(true);
      const done = Promise.resolve(update());
      return { updateCallbackDone: done, ready: done, finished: done };
    });
    (document as unknown as Doc).startViewTransition = start;
    render(<Demo />);
    press("to a");
    expect(start).not.toHaveBeenCalled();
    press("to b");
    expect(kinds).toEqual(["slide"]);
    expect(phone().textContent).toBe("b");
  });

  it("ends on the last one pressed", () => {
    render(<Demo />);
    for (const name of ["to b", "to a", "to b", "to b", "to a"]) press(name);
    expect(phone().textContent).toBe("a");
  });
});
