// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Segmented } from "@/components/shared/segmented";

/**
 * jsdom has no layout: every element reports the rect we give it here (by
 * its text), so the indicator's maths is checked against known boxes.
 */
const rects = new Map<string, { left: number; top: number; width: number; height: number }>();
function rectFor(el: Element) {
  if (el.getAttribute("role") === "radiogroup")
    return { left: 10, top: 100, width: 300, height: 40 };
  const key = el.textContent ?? "";
  return rects.get(key) ?? { left: 0, top: 0, width: 0, height: 0 };
}

let roCallbacks: Array<() => void> = [];
class FakeResizeObserver {
  cb: () => void;
  constructor(cb: () => void) {
    this.cb = cb;
    roCallbacks.push(cb);
  }
  observe() {}
  disconnect() {
    roCallbacks = roCallbacks.filter((c) => c !== this.cb);
  }
}

beforeEach(() => {
  rects.clear();
  rects.set("Week", { left: 14, top: 104, width: 70, height: 32 });
  rects.set("Members", { left: 88, top: 104, width: 90, height: 32 });
  rects.set("Month", { left: 182, top: 104, width: 120, height: 32 });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const r = rectFor(this);
    return {
      ...r,
      x: r.left,
      y: r.top,
      right: r.left + r.width,
      bottom: r.top + r.height,
      toJSON() {},
    } as DOMRect;
  });
  roCallbacks = [];
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  // The resize path waits a frame; run it at once.
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    cb(0);
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const OPTIONS = [
  { key: "week", label: "Week" },
  { key: "members", label: "Members" },
  { key: "month", label: "Month" },
] as const;

function thumb() {
  const el = screen.getByRole("radiogroup").querySelector<HTMLElement>(".slide-indicator");
  if (!el) throw new Error("no indicator");
  return el;
}

function Harness({
  value,
  options = OPTIONS,
}: {
  value: string;
  options?: typeof OPTIONS | readonly { key: string; label: string }[];
}) {
  return <Segmented label="Plan view" options={options} value={value} onChange={() => {}} />;
}

describe("sliding indicator (Segmented thumb)", () => {
  it("sits on the chosen option on first paint, without animating", () => {
    render(<Harness value="members" />);
    const el = thumb();
    // 88 - 10 = 78 from the group's left edge, 104 - 100 = 4 from its top.
    expect(el.style.transform).toBe("translate(78px, 4px)");
    expect(el.style.width).toBe("90px");
    expect(el.style.height).toBe("32px");
    expect(el.style.transition).toBe("none");
    expect(screen.getByRole("radiogroup").hasAttribute("data-indicator-ready")).toBe(true);
  });

  it("glides to a new choice: new width at once, the move as a transform transition", () => {
    const { rerender } = render(<Harness value="week" />);
    rerender(<Harness value="month" />);
    const el = thumb();
    expect(el.style.transform).toBe("translate(172px, 4px)");
    expect(el.style.width).toBe("120px");
    // The transition is back on (the class carries it) and will-change only while moving.
    expect(el.style.transition).toBe("");
    expect(el.style.willChange).toBe("transform");
    fireEvent.transitionEnd(el);
    expect(el.style.willChange).toBe("");
  });

  it("re-measures on resize without animating", () => {
    render(<Harness value="members" />);
    rects.set("Members", { left: 60, top: 104, width: 150, height: 32 });
    act(() => roCallbacks.forEach((cb) => cb()));
    const el = thumb();
    expect(el.style.transform).toBe("translate(50px, 4px)");
    expect(el.style.width).toBe("150px");
    expect(el.style.transition).toBe("none");
  });

  it("follows when the items change (a new label), without animating", () => {
    const { rerender } = render(<Harness value="members" />);
    rects.set("Team", { left: 30, top: 104, width: 44, height: 32 });
    rerender(
      <Harness
        value="members"
        options={[
          { key: "members", label: "Team" },
          { key: "week", label: "Week" },
        ]}
      />,
    );
    const el = thumb();
    expect(el.style.transform).toBe("translate(20px, 4px)");
    expect(el.style.width).toBe("44px");
    expect(el.style.transition).toBe("none");
  });

  it("keeps roles, checked state and keyboard choice unchanged", () => {
    const onChange = vi.fn();
    render(<Segmented label="Plan view" options={OPTIONS} value="week" onChange={onChange} />);
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    fireEvent.keyDown(radios[0], { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("members");
    // The indicator is decorative.
    expect(thumb().getAttribute("aria-hidden")).toBe("true");
  });
});
