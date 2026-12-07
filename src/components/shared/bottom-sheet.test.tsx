// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockMatchMedia } from "@/test/match-media";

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

describe("BottomSheet frame behaviour", () => {
  it("starts focus on the sheet itself, not on its first control", async () => {
    render(
      <BottomSheet open onOpenChange={() => {}} title="Account">
        <button type="button">First</button>
        <button type="button">Second</button>
      </BottomSheet>,
    );
    const dialog = screen.getByRole("dialog", { name: "Account" });
    await waitFor(() => expect(document.activeElement).toBe(dialog));
    expect(document.activeElement).not.toBe(screen.getByRole("button", { name: "First" }));
  });

  it("keeps the grab handle by default and drops it with handle={false}", () => {
    const { rerender } = render(
      <BottomSheet open onOpenChange={() => {}} title="Households">
        <p>x</p>
      </BottomSheet>,
    );
    const handles = () => screen.getByRole("dialog").querySelectorAll(":scope > [aria-hidden]");
    expect(handles().length).toBe(1);
    rerender(
      <BottomSheet open onOpenChange={() => {}} title="Households" handle={false}>
        <p>x</p>
      </BottomSheet>,
    );
    expect(handles().length).toBe(0);
  });

  it("makes the app header inert while open and live again once closed", () => {
    render(<header data-app-header>pill</header>);
    const header = document.querySelector("header[data-app-header]")!;
    const { rerender } = render(
      <BottomSheet open onOpenChange={() => {}} title="Sheet">
        <p>x</p>
      </BottomSheet>,
    );
    expect(header.hasAttribute("inert")).toBe(true);
    rerender(
      <BottomSheet open={false} onOpenChange={() => {}} title="Sheet">
        <p>x</p>
      </BottomSheet>,
    );
    expect(header.hasAttribute("inert")).toBe(false);
  });

  it("keeps the header inert until the last of two stacked overlays closes", () => {
    render(<header data-app-header>pill</header>);
    const header = document.querySelector("header[data-app-header]")!;
    const sheet = (open: boolean, title: string) => (
      <BottomSheet open={open} onOpenChange={() => {}} title={title}>
        <p>x</p>
      </BottomSheet>
    );
    const a = render(sheet(true, "A"));
    const b = render(sheet(true, "B"));
    b.rerender(sheet(false, "B"));
    expect(header.hasAttribute("inert")).toBe(true);
    a.rerender(sheet(false, "A"));
    expect(header.hasAttribute("inert")).toBe(false);
  });
});

describe("BottomSheet swallows taps after it closes", () => {
  it("leaves a shield over the page when it closes, and not while it is open", async () => {
    document.querySelectorAll("[data-pointer-shield]").forEach((el) => el.remove());
    const { rerender } = render(<BottomSheet open onOpenChange={() => {}} title="T" />);
    expect(document.querySelector("[data-pointer-shield]")).toBeNull();
    rerender(<BottomSheet open={false} onOpenChange={() => {}} title="T" />);
    expect(document.querySelector("[data-pointer-shield]")).not.toBeNull();
    fireEvent.animationEnd(document.querySelector("[data-pointer-shield]")!);
    expect(document.querySelector("[data-pointer-shield]")).toBeNull();
  });
});

describe("BottomSheet as a dialog or popover on desktop", () => {
  const original = window.matchMedia;
  afterEach(() => {
    window.matchMedia = original;
  });

  it("keeps the focus rules: starts on the dialog, traps Tab, Escape closes once, opener gets focus back", async () => {
    mockMatchMedia(true);
    const onOpenChange = vi.fn();
    const onClosed = vi.fn();
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const sheet = (open: boolean) => (
      <BottomSheet
        open={open}
        onOpenChange={onOpenChange}
        onClosed={onClosed}
        title="Edit"
        closeLabel="Close"
      >
        <button>one</button>
      </BottomSheet>
    );
    const { rerender } = render(sheet(true));
    const dialog = screen.getByRole("dialog", { name: "Edit" });
    await waitFor(() => expect(document.activeElement).toBe(dialog));
    const one = screen.getByRole("button", { name: "one" });
    one.focus();
    fireEvent.keyDown(one, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    rerender(sheet(false));
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("closes on a backdrop tap, once, and keeps the header inert while open", async () => {
    mockMatchMedia(true);
    render(<header data-app-header>pill</header>);
    const header = document.querySelector("header[data-app-header]")!;
    const onOpenChange = vi.fn();
    render(<BottomSheet open onOpenChange={onOpenChange} title="T" />);
    expect(header.hasAttribute("inert")).toBe(true);
    const overlay = document.querySelector("[data-state='open'].fixed.inset-0") as HTMLElement;
    await new Promise((r) => setTimeout(r, 10));
    fireEvent.pointerDown(overlay);
    fireEvent.click(overlay);
    expect(onOpenChange).toHaveBeenCalledTimes(1);
  });

  it("with an anchor it is positioned under it, aligned to the chosen edge; without one it is not", async () => {
    mockMatchMedia(true);
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    anchor.getBoundingClientRect = () =>
      ({ top: 10, bottom: 50, left: 120, right: 160, width: 40, height: 40 }) as DOMRect;
    const ref = { current: anchor };
    const { rerender } = render(
      <BottomSheet open onOpenChange={() => {}} title="T" anchorRef={ref} anchorAlign="start" />,
    );
    const dialog = screen.getByRole("dialog");
    await waitFor(() => expect(dialog.style.top).toBe("58px"));
    expect(dialog.style.left).toBe("120px");
    rerender(
      <BottomSheet open onOpenChange={() => {}} title="T" anchorRef={ref} anchorAlign="end" />,
    );
    await waitFor(() => expect(screen.getByRole("dialog").style.right).not.toBe(""));
    expect(screen.getByRole("dialog").style.left).toBe("");
    rerender(<BottomSheet open onOpenChange={() => {}} title="T" />);
    expect(screen.getByRole("dialog").style.top).toBe("");
    anchor.remove();
  });

  it("is not positioned by the anchor on the phone", () => {
    mockMatchMedia(false);
    const anchor = document.createElement("button");
    document.body.appendChild(anchor);
    render(<BottomSheet open onOpenChange={() => {}} title="T" anchorRef={{ current: anchor }} />);
    expect(screen.getByRole("dialog").style.top).toBe("");
    anchor.remove();
  });
});

describe("BottomSheet as a side panel on desktop", () => {
  const original = window.matchMedia;
  afterEach(() => {
    window.matchMedia = original;
  });

  /** Desktop or phone, with reduced motion on or off: the one query the sheet asks each. */
  const media = (desktop: boolean, reduce = false) => {
    window.matchMedia = ((q: string) =>
      ({
        matches: q.includes("prefers-reduced-motion") ? reduce : desktop,
        media: q,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList) as typeof window.matchMedia;
  };

  it("sits on the right edge, full height, 440px, and slides (not scales) in", () => {
    media(true);
    render(<BottomSheet open onOpenChange={() => {}} title="Shift" sidePanel />);
    const dialog = screen.getByRole("dialog", { name: "Shift" });
    expect(dialog.className).toContain("inset-y-0");
    expect(dialog.className).toContain("right-0");
    expect(dialog.className).toContain("w-[27.5rem]");
    expect(dialog.className).not.toContain("left-1/2");
    expect(dialog.style.transform).toBe("translateX(0)");
    expect(dialog.style.opacity).toBe("1");
  });

  it("leaves every other sheet alone: no sidePanel means the centred dialog", () => {
    media(true);
    render(<BottomSheet open onOpenChange={() => {}} title="Shift" />);
    const dialog = screen.getByRole("dialog", { name: "Shift" });
    expect(dialog.className).toContain("lg:left-1/2");
    expect(dialog.className).not.toContain("inset-y-0");
    expect(dialog.className).not.toContain("w-[27.5rem]");
    expect(dialog.style.transform).toBe("");
  });

  it("is the ordinary bottom sheet on a phone, even with sidePanel", () => {
    media(false);
    render(<BottomSheet open onOpenChange={() => {}} title="Shift" sidePanel />);
    const dialog = screen.getByRole("dialog", { name: "Shift" });
    expect(dialog.className).toContain("bottom-0");
    expect(dialog.className).not.toContain("inset-y-0");
    expect(dialog.className).not.toContain("w-[27.5rem]");
    expect(dialog.style.transform).toBe("");
  });

  it("with reduced motion sets no slide at all, so the stylesheet's fade is in charge", () => {
    media(true, true);
    render(<BottomSheet open onOpenChange={() => {}} title="Shift" sidePanel />);
    const dialog = screen.getByRole("dialog", { name: "Shift" });
    expect(dialog.className).toContain("w-[27.5rem]");
    expect(dialog.style.transform).toBe("");
    expect(dialog.style.opacity).toBe("");
  });

  it("keeps the focus rules: starts on the panel, traps Tab, Escape closes once, opener gets focus back", async () => {
    media(true);
    const onOpenChange = vi.fn();
    const onClosed = vi.fn();
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const sheet = (open: boolean) => (
      <BottomSheet
        open={open}
        onOpenChange={onOpenChange}
        onClosed={onClosed}
        title="Edit"
        sidePanel
      >
        <button>one</button>
      </BottomSheet>
    );
    const { rerender } = render(sheet(true));
    const dialog = screen.getByRole("dialog", { name: "Edit" });
    await waitFor(() => expect(document.activeElement).toBe(dialog));
    const one = screen.getByRole("button", { name: "one" });
    one.focus();
    fireEvent.keyDown(one, { key: "Tab" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    rerender(sheet(false));
    await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("closes on a backdrop tap, once, and keeps the header inert while open", async () => {
    media(true);
    render(<header data-app-header>pill</header>);
    const header = document.querySelector("header[data-app-header]")!;
    const onOpenChange = vi.fn();
    render(<BottomSheet open onOpenChange={onOpenChange} title="T" sidePanel />);
    expect(header.hasAttribute("inert")).toBe(true);
    const overlay = document.querySelector("[data-state='open'].fixed.inset-0") as HTMLElement;
    await new Promise((r) => setTimeout(r, 10));
    fireEvent.pointerDown(overlay);
    fireEvent.click(overlay);
    expect(onOpenChange).toHaveBeenCalledTimes(1);
  });
});
