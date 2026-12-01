// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BottomSheet } from "./bottom-sheet";

const esc = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("BottomSheet", () => {
  it("renders nothing when closed", () => {
    render(
      <BottomSheet open={false} onOpenChange={() => {}} title="Your households">
        <p>content</p>
      </BottomSheet>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("content")).toBeNull();
  });

  it("is a modal dialog named by its title, with description and children", () => {
    render(
      <BottomSheet open onOpenChange={() => {}} title="Your households" description="Switch home">
        <p>content</p>
      </BottomSheet>,
    );
    const d = screen.getByRole("dialog", { name: "Your households" });
    expect(d.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("Switch home")).toBeTruthy();
    expect(screen.getByText("content")).toBeTruthy();
  });

  it("accepts a node title (accent word) and keeps the full accessible name", () => {
    render(
      <BottomSheet
        open
        onOpenChange={() => {}}
        title={
          <>
            Your <span className="text-accent-word">households</span>
          </>
        }
      />,
    );
    expect(screen.getByRole("dialog", { name: "Your households" })).toBeTruthy();
  });

  it("keeps the accessible name with hideTitle", () => {
    render(<BottomSheet open onOpenChange={() => {}} title="Account" hideTitle />);
    expect(screen.getByRole("dialog", { name: "Account" })).toBeTruthy();
  });

  it("calls onOpenChange(false) once on Escape, and once per Escape on a rapid double press", () => {
    const onOpenChange = vi.fn();
    const { rerender } = render(<BottomSheet open onOpenChange={onOpenChange} title="T" />);
    esc();
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    // Parent closes the sheet; a second quick Escape must not fire again.
    rerender(<BottomSheet open={false} onOpenChange={onOpenChange} title="T" />);
    esc();
    expect(onOpenChange).toHaveBeenCalledTimes(1);
  });

  it("does not double fire when two Escapes land before the parent reacts", () => {
    const onOpenChange = vi.fn();
    render(<BottomSheet open onOpenChange={onOpenChange} title="T" />);
    esc();
    esc();
    // Parent has not closed it yet (controlled), so each press is a real request,
    // but never more than one call per press.
    expect(onOpenChange.mock.calls.length).toBeLessThanOrEqual(2);
    expect(onOpenChange.mock.calls.every((c) => c[0] === false)).toBe(true);
  });

  it("calls onOpenChange(false) exactly once on a backdrop click", async () => {
    const onOpenChange = vi.fn();
    render(<BottomSheet open onOpenChange={onOpenChange} title="T" />);
    const overlay = document.querySelector("[data-state='open'].fixed.inset-0") as HTMLElement;
    expect(overlay).toBeTruthy();
    await new Promise((r) => setTimeout(r, 10));
    fireEvent.pointerDown(overlay);
    fireEvent.click(overlay);
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("does not close when clicking inside the sheet", () => {
    const onOpenChange = vi.fn();
    render(
      <BottomSheet open onOpenChange={onOpenChange} title="T">
        <button>inside</button>
      </BottomSheet>,
    );
    const b = screen.getByRole("button", { name: "inside" });
    fireEvent.pointerDown(b);
    fireEvent.click(b);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("moves focus into the sheet, traps Tab, and returns focus to the opener", async () => {
    const { rerender } = render(
      <div>
        <button>opener</button>
        <BottomSheet open={false} onOpenChange={() => {}} title="T">
          <button>one</button>
          <button>two</button>
        </BottomSheet>
      </div>,
    );
    const opener = screen.getByRole("button", { name: "opener" });
    opener.focus();
    rerender(
      <div>
        <button>opener</button>
        <BottomSheet open onOpenChange={() => {}} title="T">
          <button>one</button>
          <button>two</button>
        </BottomSheet>
      </div>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
    // Tab off the last control: the focus guard must wrap inside the sheet.
    const buttons = screen.getAllByRole("button", { name: /one|two/ });
    buttons[buttons.length - 1].focus();
    fireEvent.keyDown(buttons[buttons.length - 1], { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    rerender(
      <div>
        <button>opener</button>
        <BottomSheet open={false} onOpenChange={() => {}} title="T">
          <button>one</button>
        </BottomSheet>
      </div>,
    );
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("locks body scroll while open and releases it on close", () => {
    const { rerender } = render(<BottomSheet open onOpenChange={() => {}} title="T" />);
    expect(document.body.style.pointerEvents).toBe("none");
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(true);
    rerender(<BottomSheet open={false} onOpenChange={() => {}} title="T" />);
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(false);
  });

  it("unmounts cleanly while open with nothing logged", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { unmount } = render(
      <BottomSheet open onOpenChange={() => {}} title="T">
        <button>x</button>
      </BottomSheet>,
    );
    unmount();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.hasAttribute("data-scroll-locked")).toBe(false);
    expect(err).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("logs no accessibility warning without a description or with hideTitle", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<BottomSheet open onOpenChange={() => {}} title="Account" hideTitle />);
    fireEvent.keyDown(document, { key: "Tab" });
    expect(err).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("BottomSheet close button and onClosed", () => {
  it("has a close button with the given name that closes the sheet", () => {
    const onOpenChange = vi.fn();
    render(<BottomSheet open onOpenChange={onOpenChange} title="T" closeLabel="Close" />);
    const close = screen.getByRole("button", { name: "Close" });
    // Focusable: it is a real button, not display:none.
    close.focus();
    expect(document.activeElement).toBe(close);
    fireEvent.click(close);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("renders no close button without a label", () => {
    render(<BottomSheet open onOpenChange={() => {}} title="T" />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("calls onClosed once after the opener has its focus back, not while open", async () => {
    const seen: Array<Element | null> = [];
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const onClosed = vi.fn(() => seen.push(document.activeElement));
    const { rerender } = render(
      <BottomSheet open onOpenChange={() => {}} title="T" onClosed={onClosed}>
        <button>one</button>
      </BottomSheet>,
    );
    expect(onClosed).not.toHaveBeenCalled();
    rerender(
      <BottomSheet open={false} onOpenChange={() => {}} title="T" onClosed={onClosed}>
        <button>one</button>
      </BottomSheet>,
    );
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    expect(seen[0]).toBe(opener);
    opener.remove();
  });
});
