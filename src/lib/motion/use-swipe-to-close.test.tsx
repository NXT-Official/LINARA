// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { BottomSheet } from "@/components/shared/bottom-sheet";

import { closeDistance, shouldClose } from "./use-swipe-to-close";

// jsdom has no PointerEvent: a MouseEvent with the pointer fields is enough here.
beforeAll(() => {
  if (typeof window.PointerEvent === "undefined") {
    class FakePointerEvent extends MouseEvent {
      pointerId: number;
      pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
        this.pointerType = init.pointerType ?? "mouse";
      }
    }
    window.PointerEvent = FakePointerEvent as unknown as typeof PointerEvent;
  }
});

let reduce = false;
beforeEach(() => {
  reduce = false;
  // Phone width (not desktop), reduced motion as the test says.
  window.matchMedia = ((q: string) => ({
    matches: q.includes("reduce") ? reduce : false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Sheet({
  onClosed,
  onOpenChange,
}: {
  onClosed: () => void;
  onOpenChange?: (o: boolean) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <BottomSheet
      open={open}
      onOpenChange={(o) => {
        onOpenChange?.(o);
        setOpen(o);
      }}
      title="Account"
      onClosed={onClosed}
    >
      <p>Body text</p>
      <input aria-label="Name" />
    </BottomSheet>
  );
}

function panel() {
  return screen.getByRole("dialog");
}

/** A finger: down on `target`, moves through `ys` (one ms per `step`), then up. */
function drag(target: Element, ys: number[], step = 16, end: "up" | "none" = "up") {
  let t = 1000;
  const at = (type: string, y: number, on: EventTarget) => {
    const e = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: 100,
      clientY: y,
      pointerId: 7,
      pointerType: "touch",
      button: 0,
    });
    Object.defineProperty(e, "timeStamp", { value: t });
    on.dispatchEvent(e);
  };
  at("pointerdown", ys[0], target);
  for (const y of ys.slice(1)) {
    t += step;
    at("pointermove", y, window);
  }
  if (end === "up") {
    t += step;
    at("pointerup", ys[ys.length - 1], window);
  }
}

const zone = () => panel().querySelector("[data-sheet-drag-zone]") as Element;

describe("swipe to close (phone bottom sheet)", () => {
  it("a long drag past the threshold closes once, and onClosed fires once", async () => {
    const onClosed = vi.fn();
    const onOpenChange = vi.fn();
    render(<Sheet onClosed={onClosed} onOpenChange={onOpenChange} />);
    // Slow (no flick), but 200px down: past the distance.
    drag(zone(), [100, 110, 150, 200, 250, 300], 120);
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    // Nothing more happens afterwards.
    await new Promise((r) => setTimeout(r, 20));
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("follows the finger 1:1 while dragging", () => {
    render(<Sheet onClosed={() => {}} />);
    drag(zone(), [100, 110, 142], 16, "none");
    expect(panel().style.getPropertyValue("--sheet-drag")).toBe("42px");
    expect(panel().hasAttribute("data-dragging")).toBe(true);
  });

  it("a short, slow drag springs back and does not close", () => {
    const onOpenChange = vi.fn();
    render(<Sheet onClosed={() => {}} onOpenChange={onOpenChange} />);
    drag(zone(), [100, 108, 116, 124, 130], 150);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(panel().style.getPropertyValue("--sheet-drag")).toBe("");
    expect(panel().hasAttribute("data-dragging")).toBe(false);
  });

  it("a fast flick closes even when short", () => {
    const onOpenChange = vi.fn();
    render(<Sheet onClosed={() => {}} onOpenChange={onOpenChange} />);
    // 50px in 30ms: about 1.7 px/ms.
    drag(zone(), [100, 110, 130, 150], 10);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("a drag that starts in the body while it is scrolled does not move the sheet", () => {
    const onOpenChange = vi.fn();
    render(<Sheet onClosed={() => {}} onOpenChange={onOpenChange} />);
    Object.defineProperty(panel(), "scrollTop", { value: 80, configurable: true });
    drag(screen.getByText("Body text"), [100, 160, 260, 360], 16);
    expect(panel().style.getPropertyValue("--sheet-drag")).toBe("");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("from the body at the top of its scroll it does drag; never from a field", () => {
    const onOpenChange = vi.fn();
    render(<Sheet onClosed={() => {}} onOpenChange={onOpenChange} />);
    drag(screen.getByLabelText("Name"), [100, 200, 300, 400], 16);
    expect(onOpenChange).not.toHaveBeenCalled();
    drag(screen.getByText("Body text"), [100, 200, 300, 400], 16);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("an upward or sideways move is left to scrolling", () => {
    const onOpenChange = vi.fn();
    render(<Sheet onClosed={() => {}} onOpenChange={onOpenChange} />);
    drag(zone(), [300, 280, 200, 100], 16);
    expect(panel().style.getPropertyValue("--sheet-drag")).toBe("");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("is off under reduced motion (the backdrop and Escape still close it)", () => {
    reduce = true;
    const onOpenChange = vi.fn();
    render(<Sheet onClosed={() => {}} onOpenChange={onOpenChange} />);
    drag(zone(), [100, 200, 300, 400], 16);
    expect(panel().style.getPropertyValue("--sheet-drag")).toBe("");
    expect(onOpenChange).not.toHaveBeenCalled();
    fireEvent.keyDown(panel(), { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("ignores a mouse", () => {
    const onOpenChange = vi.fn();
    render(<Sheet onClosed={() => {}} onOpenChange={onOpenChange} />);
    fireEvent.pointerDown(zone(), {
      clientX: 100,
      clientY: 100,
      pointerId: 1,
      pointerType: "mouse",
      button: 0,
    });
    window.dispatchEvent(
      new PointerEvent("pointermove", {
        clientX: 100,
        clientY: 400,
        pointerId: 1,
        pointerType: "mouse",
      }),
    );
    expect(panel().style.getPropertyValue("--sheet-drag")).toBe("");
  });

  it("unmounting mid-drag removes every window listener it added", () => {
    const added: string[] = [];
    const removed: string[] = [];
    const add = window.addEventListener.bind(window);
    const rem = window.removeEventListener.bind(window);
    vi.spyOn(window, "addEventListener").mockImplementation((type, l, o) => {
      if (String(type).startsWith("pointer")) added.push(String(type));
      return add(type, l, o);
    });
    vi.spyOn(window, "removeEventListener").mockImplementation((type, l, o) => {
      if (String(type).startsWith("pointer")) removed.push(String(type));
      return rem(type, l, o);
    });
    const { unmount } = render(<Sheet onClosed={() => {}} />);
    drag(zone(), [100, 130, 160], 16, "none");
    expect(added.sort()).toEqual(["pointercancel", "pointermove", "pointerup"]);
    unmount();
    expect(removed.sort()).toEqual(["pointercancel", "pointermove", "pointerup"]);
    // A stray move after unmount touches nothing and throws nothing.
    expect(() =>
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: 100,
          clientY: 500,
          pointerId: 7,
          pointerType: "touch",
        }),
      ),
    ).not.toThrow();
  });
});

describe("close decision", () => {
  it("closes past 30% of the sheet (at most 140px) or on a flick", () => {
    expect(closeDistance(300)).toBe(90);
    expect(closeDistance(1000)).toBe(140);
    expect(shouldClose(89, 0.1, 300)).toBe(false);
    expect(shouldClose(90, 0.1, 300)).toBe(true);
    expect(shouldClose(20, 0.8, 300)).toBe(true);
    expect(shouldClose(8, 2, 300)).toBe(false);
  });
});
