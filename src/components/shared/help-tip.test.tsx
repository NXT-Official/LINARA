// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { HelpTip, LearnMore } from "./help-tip";

beforeAll(() => {
  // Radix popper needs ResizeObserver, which jsdom lacks.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

afterEach(cleanup);

/** A real tap: pointer down/up then click, as a browser sends it. */
const tap = (el: HTMLElement) => {
  fireEvent.pointerDown(el);
  fireEvent.pointerUp(el);
  fireEvent.click(el);
};
const escape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
const gone = (text: string) => waitFor(() => expect(screen.queryByText(text)).toBeNull());
const settle = () => new Promise((r) => setTimeout(r, 10)); // Radix arms outside-press on the next tick
const BODY = "Tasks that repeat on set days.";

const tip = (over: Partial<React.ComponentProps<typeof HelpTip>> = {}) => (
  <HelpTip title="Routines" body={BODY} label="About Routines" {...over} />
);
const trigger = (name = "About Routines") => screen.getByRole("button", { name });

describe("HelpTip", () => {
  it("is closed by default and exposes aria-expanded=false", () => {
    render(tip());
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(BODY)).toBeNull();
  });

  it("opens on tap and shows title and body in a dialog for screen readers", () => {
    render(tip());
    tap(trigger());
    expect(trigger().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Routines")).toBeTruthy();
    expect(screen.getByText(BODY)).toBeTruthy();
  });

  it("is a focusable native button, so Enter and Space activate it", () => {
    render(tip());
    const t = trigger();
    expect(t.tagName).toBe("BUTTON");
    expect(t.getAttribute("type")).toBe("button");
    expect(t.hasAttribute("disabled")).toBe(false);
    t.focus();
    expect(document.activeElement).toBe(t);
    // jsdom does not turn Enter/Space into a click; browsers do for buttons.
    fireEvent.click(t);
    expect(screen.getByText(BODY)).toBeTruthy();
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    render(tip());
    const t = trigger();
    t.focus();
    tap(t);
    expect(screen.getByText(BODY)).toBeTruthy();
    escape();
    await gone(BODY);
    expect(document.activeElement).toBe(t);
    expect(t.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes on an outside tap", async () => {
    render(
      <div>
        <button>elsewhere</button>
        {tip()}
      </div>,
    );
    tap(trigger());
    expect(screen.getByText(BODY)).toBeTruthy();
    await settle();
    tap(screen.getByRole("button", { name: "elsewhere" }));
    await gone(BODY);
  });

  it("closes when the trigger is tapped again, and stays closed", async () => {
    render(tip());
    tap(trigger());
    expect(screen.getByText(BODY)).toBeTruthy();
    tap(trigger());
    await gone(BODY);
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });

  it("renders very long and CJK text without dropping it", () => {
    const long = "x".repeat(600);
    const cjk = "每週重複的任務，讓成員清楚知道該做什麼。";
    render(tip({ title: "例行事項", body: long + cjk }));
    tap(trigger());
    expect(screen.getByText("例行事項")).toBeTruthy();
    expect(screen.getByText(long + cjk)).toBeTruthy();
  });

  it("opening one tip does not open its sibling", () => {
    render(
      <div>
        {tip({ label: "About A", body: "body A" })}
        {tip({ label: "About B", body: "body B" })}
      </div>,
    );
    tap(trigger("About A"));
    expect(screen.getByText("body A")).toBeTruthy();
    expect(screen.queryByText("body B")).toBeNull();
    expect(trigger("About B").getAttribute("aria-expanded")).toBe("false");
  });

  it("opening a second tip closes the first, never two bubbles at once", async () => {
    render(
      <div>
        {tip({ label: "About A", body: "body A" })}
        {tip({ label: "About B", body: "body B" })}
      </div>,
    );
    tap(trigger("About A"));
    tap(trigger("About B"));
    expect(screen.getByText("body B")).toBeTruthy();
    await gone("body A");
    expect(trigger("About A").getAttribute("aria-expanded")).toBe("false");
    expect(trigger("About B").getAttribute("aria-expanded")).toBe("true");
  });
});

describe("LearnMore", () => {
  it("renders the link label and opens the bubble", () => {
    render(<LearnMore linkLabel="Learn more" body="Receipts are saved with each grocery item." />);
    const t = trigger("Learn more");
    expect(t.getAttribute("aria-expanded")).toBe("false");
    tap(t);
    expect(t.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Receipts are saved with each grocery item.")).toBeTruthy();
  });

  it("closes on Escape and keeps focus on the button, with a CJK label", async () => {
    render(<LearnMore linkLabel="詳細資訊" body="內容" />);
    const t = trigger("詳細資訊");
    t.focus();
    tap(t);
    expect(screen.getByText("內容")).toBeTruthy();
    escape();
    await gone("內容");
    expect(document.activeElement).toBe(t);
  });

  it("shows an optional title above the body", () => {
    render(<LearnMore linkLabel="Learn more" title="Receipts" body="Saved per item." />);
    tap(trigger("Learn more"));
    expect(screen.getByText("Receipts")).toBeTruthy();
    expect(screen.getByText("Saved per item.")).toBeTruthy();
  });
});

describe("Pass 2 bubbles", () => {
  const bubble = () => screen.getByRole("dialog");

  it("HelpTip opens a white bubble with a SemiBold ink title and a muted body", () => {
    render(tip());
    tap(trigger());
    expect(bubble().className).toContain("bg-white");
    expect(bubble().className).not.toContain("bg-foreground");
    expect(screen.getByText("Routines").className).toContain("text-foreground");
    expect(screen.getByText("Routines").className).toContain("font-semibold");
  });

  it("HelpTip on light is a green filled circle, on green a translucent white one", () => {
    const { rerender } = render(tip());
    expect(trigger().firstElementChild!.className).toContain("bg-header-green");
    rerender(tip({ tone: "onGreen" }));
    expect(trigger().firstElementChild!.className).toContain("bg-white/25");
  });

  it("HelpTip accepts a node body with bold phrases", () => {
    render(
      tip({
        body: (
          <>
            Tap the <strong>People icon</strong> to invite.
          </>
        ),
      }),
    );
    tap(trigger());
    expect(screen.getByText("People icon").tagName).toBe("STRONG");
  });

  it("LearnMore opens a dark green bubble with white words; link underlined, green i", () => {
    render(
      <LearnMore
        linkLabel="Learn More"
        body={
          <>
            Runs are <strong>trips</strong>.
          </>
        }
      />,
    );
    const t = trigger("Learn More");
    expect(screen.getByText("Learn More").className).toContain("underline");
    expect(t.firstElementChild!.className).toContain("bg-header-green");
    tap(t);
    expect(bubble().className).toContain("bg-header-green");
    expect(bubble().className).toContain("text-white");
    expect(screen.getByText("trips").tagName).toBe("STRONG");
  });

  it("unmounting while a bubble is open removes it and does not throw", () => {
    const { unmount } = render(tip());
    tap(trigger());
    expect(screen.getByText(BODY)).toBeTruthy();
    expect(() => unmount()).not.toThrow();
    expect(screen.queryByText(BODY)).toBeNull();
  });

  it("an empty body and a missing title still open without crashing", () => {
    render(<LearnMore linkLabel="Learn More" body="" />);
    tap(trigger("Learn More"));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("an outside tap on an open bubble only dismisses it", () => {
  const withRow = (onRow: () => void, over: Partial<React.ComponentProps<typeof HelpTip>> = {}) =>
    render(
      <div>
        {tip(over)}
        <button type="button" aria-haspopup="dialog" onClick={onRow}>
          Task row
        </button>
        <p>plain text</p>
      </div>,
    );

  it.each(["mouse", "touch"])(
    "closes the bubble and does not activate the button under a %s tap",
    async (pointerType) => {
      const onRow = vi.fn();
      withRow(onRow);
      fireEvent.click(trigger());
      await screen.findByText(BODY);
      await settle();
      const row = screen.getByRole("button", { name: "Task row" });
      fireEvent.pointerDown(row, { pointerType });
      fireEvent.pointerUp(row, { pointerType });
      fireEvent.click(row);
      await gone(BODY);
      expect(onRow).not.toHaveBeenCalled();
      // The guard was spent on that one click: the next tap works normally.
      fireEvent.click(row);
      expect(onRow).toHaveBeenCalledTimes(1);
    },
  );

  it("does the same for a LearnMore bubble", async () => {
    const onRow = vi.fn();
    render(
      <div>
        <LearnMore linkLabel="Learn more" body={BODY} />
        <button type="button" aria-haspopup="dialog" onClick={onRow}>
          Task row
        </button>
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Learn more" }));
    await screen.findByText(BODY);
    await settle();
    tap(screen.getByRole("button", { name: "Task row" }));
    await gone(BODY);
    expect(onRow).not.toHaveBeenCalled();
  });

  it("a tap on non-interactive text just closes it, and a tap inside the bubble keeps it open", async () => {
    withRow(vi.fn());
    fireEvent.click(trigger());
    const body = await screen.findByText(BODY);
    await settle();
    tap(body);
    expect(screen.getByText(BODY)).toBeTruthy();
    tap(screen.getByText("plain text"));
    await gone(BODY);
  });

  it("taps do nothing special while no bubble is open", () => {
    const onRow = vi.fn();
    withRow(onRow);
    tap(screen.getByRole("button", { name: "Task row" }));
    expect(onRow).toHaveBeenCalledTimes(1);
  });

  it("tapping the trigger again closes the bubble once and the click is not swallowed", async () => {
    withRow(vi.fn());
    fireEvent.click(trigger());
    await screen.findByText(BODY);
    await settle();
    tap(trigger());
    await gone(BODY);
    expect(trigger().getAttribute("aria-expanded")).toBe("false");
  });
});
