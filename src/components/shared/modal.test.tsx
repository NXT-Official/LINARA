// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Modal } from "./modal";

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

describe("Modal", () => {
  it("is a named dialog, with focus moved into it", () => {
    render(
      <Modal onClose={() => {}}>
        <h2>Edit the team</h2>
      </Modal>,
    );
    const dialog = screen.getByRole("dialog", { name: "Edit the team" });
    expect(document.activeElement).toBe(dialog);
  });

  it("closes on Escape, once per press", () => {
    const onClose = vi.fn();
    render(
      <Modal onClose={onClose}>
        <h2>Title</h2>
      </Modal>,
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: "Enter" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ignores a backdrop tap unless asked, and never closes from a tap inside", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Modal onClose={onClose}>
        <h2>Title</h2>
      </Modal>,
    );
    const dialog = screen.getByRole("dialog");
    const backdrop = dialog.parentElement as HTMLElement;
    fireEvent.mouseDown(backdrop);
    expect(onClose).not.toHaveBeenCalled();

    rerender(
      <Modal onClose={onClose} closeOnBackdrop>
        <h2>Title</h2>
      </Modal>,
    );
    fireEvent.mouseDown(screen.getByRole("dialog"));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("locks page scroll while open and restores it, and focus, on close", () => {
    function Host() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          {open && (
            <Modal onClose={() => setOpen(false)}>
              <h2>Title</h2>
            </Modal>
          )}
        </>
      );
    }
    render(<Host />);
    const opener = screen.getByRole("button", { name: "Open" });
    opener.focus();
    fireEvent.click(opener);
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.body.style.overflow).toBe("");
    expect(document.activeElement).toBe(opener);
  });

  it("draws the Presko Haven sheet: bottom-anchored on a phone, centred from sm, 30rem wide", () => {
    render(
      <Modal onClose={() => {}}>
        <h2>Title</h2>
      </Modal>,
    );
    const dialog = screen.getByRole("dialog");
    const cls = dialog.className;
    expect(cls).toContain("bg-card");
    expect(cls).toContain("shadow-lift");
    expect(cls).toContain("rounded-t-[20px]");
    expect(cls).toContain("env(safe-area-inset-bottom)");
    expect(cls).toContain("sm:max-w-[30rem]");
    expect(cls).toContain("motion-reduce:animate-none");
    expect((dialog.parentElement as HTMLElement).className).toContain("items-end");
    expect((dialog.parentElement as HTMLElement).className).toContain("bg-foreground/45");
    expect((dialog.parentElement as HTMLElement).className).not.toContain("backdrop-blur");
  });

  it("keeps very long and CJK content inside the panel", () => {
    render(
      <Modal onClose={() => {}}>
        <h2>{"チーム".repeat(200)}</h2>
        <p>{"x".repeat(5000)}</p>
      </Modal>,
    );
    expect(screen.getByRole("dialog").className).toContain("overflow-y-auto");
  });
});

describe("Modal and the app header", () => {
  it("makes the header inert while open and releases it on unmount", () => {
    render(<header data-app-header>pill</header>);
    const header = document.querySelector("header[data-app-header]")!;
    const { unmount } = render(
      <Modal onClose={() => {}}>
        <h2>Title</h2>
        <button type="button">First</button>
      </Modal>,
    );
    expect(header.hasAttribute("inert")).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("dialog"));
    unmount();
    expect(header.hasAttribute("inert")).toBe(false);
  });
});

describe("Modal swallows taps while it closes", () => {
  it("leaves a transparent shield over the page after it unmounts, which then goes away", async () => {
    document.querySelectorAll("[data-pointer-shield]").forEach((el) => el.remove());
    const onUnder = vi.fn();
    const { unmount } = render(
      <div>
        <button onClick={onUnder}>Money tab</button>
        <Modal onClose={() => {}}>
          <h2>Title</h2>
        </Modal>
      </div>,
    );
    expect(document.querySelector("[data-pointer-shield]")).toBeNull();
    unmount();
    const shield = document.querySelector<HTMLElement>("[data-pointer-shield]");
    expect(shield).not.toBeNull();
    // Full screen, above the page (bottom bar z-40) and below a new dialog (z-50).
    expect(shield!.style.position).toBe("fixed");
    expect(shield!.style.zIndex).toBe("49");
    // It lets go when its animation ends.
    expect(shield!.style.animation).toContain("pointer-shield");
    fireEvent.animationEnd(shield!);
    expect(document.querySelector("[data-pointer-shield]")).toBeNull();
  });
});
