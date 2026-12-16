// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockMatchMedia } from "@/test/match-media";

import { FAB_CLEARANCE, Fab, FabSpacer } from "./fab";
import { ScreenHeaderProvider, useScreenHeaderState } from "./screen-header";

const originalMatchMedia = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
});

describe("Fab", () => {
  it("is a named button that reports each tap, including a double tap", () => {
    const onClick = vi.fn();
    render(<Fab onClick={onClick}>Add task</Fab>);
    const b = screen.getByRole("button", { name: "Add task" });
    fireEvent.click(b);
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("does nothing when disabled", () => {
    const onClick = vi.fn();
    render(
      <Fab onClick={onClick} disabled>
        Add new
      </Fab>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add new" }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("sits in the phone-width column, not at the viewport edge, fixed above the bar", () => {
    render(<Fab onClick={() => {}}>Add</Fab>);
    const b = screen.getByRole("button");
    const column = b.parentElement!;
    expect(column.className).toContain("max-w-[30rem]");
    expect(column.className).toContain("justify-end");
    const fixed = column.parentElement!;
    expect(fixed.className).toContain("fixed");
    expect(fixed.className).toContain("safe-area-inset-bottom");
    // The wrapper must not swallow taps meant for the page behind it.
    expect(fixed.className).toContain("pointer-events-none");
    expect(b.className).toContain("pointer-events-auto");
  });

  it("truncates a very long label and keeps the 44px height", () => {
    render(<Fab onClick={() => {}}>{"とても長いラベル".repeat(40)}</Fab>);
    const b = screen.getByRole("button");
    expect(b.className).toContain("h-11");
    expect(b.className).toContain("max-w-full");
    expect(b.querySelector(".truncate")).not.toBeNull();
  });

  it("exports a clearance class and a spacer for the content well", () => {
    expect(FAB_CLEARANCE).toContain("safe-area-inset-bottom");
    const { container } = render(<FabSpacer />);
    expect(container.firstElementChild!.getAttribute("aria-hidden")).toBe("true");
  });
});

/** Stands in for the top bar: provides the page-actions slot. */
function ActionsSlot() {
  const { setActionsSlot } = useScreenHeaderState();
  return <div ref={setActionsSlot} data-testid="actions-slot" />;
}

const inSlot = () => screen.getByTestId("actions-slot");

describe("Fab on desktop", () => {
  const page = (props: { onClick?: () => void; disabled?: boolean } = {}) => (
    <ScreenHeaderProvider>
      <ActionsSlot />
      <main data-testid="page">
        <Fab onClick={props.onClick ?? (() => {})} disabled={props.disabled}>
          Add task
        </Fab>
      </main>
    </ScreenHeaderProvider>
  );

  it("renders as a normal button in the page-actions slot, and the handler fires once per click", () => {
    mockMatchMedia(true);
    const onClick = vi.fn();
    render(page({ onClick }));
    const b = screen.getByRole("button", { name: "Add task" });
    expect(inSlot().contains(b)).toBe(true);
    expect(screen.getByTestId("page").contains(b)).toBe(false);
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
    // Only one such button exists: no floating twin.
    expect(screen.getAllByRole("button", { name: "Add task" })).toHaveLength(1);
  });

  it("keeps its disabled state in the slot", () => {
    mockMatchMedia(true);
    const onClick = vi.fn();
    render(page({ onClick, disabled: true }));
    const b = screen.getByRole("button", { name: "Add task" }) as HTMLButtonElement;
    expect(inSlot().contains(b)).toBe(true);
    expect(b.disabled).toBe(true);
    fireEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("floats on the phone even when the slot exists", () => {
    mockMatchMedia(false);
    const onClick = vi.fn();
    render(page({ onClick }));
    const b = screen.getByRole("button", { name: "Add task" });
    expect(inSlot().contains(b)).toBe(false);
    expect(screen.getByTestId("page").contains(b)).toBe(true);
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("floats where the page has no slot, at any width", () => {
    mockMatchMedia(true);
    const onClick = vi.fn();
    render(
      <ScreenHeaderProvider>
        <main data-testid="page">
          <Fab onClick={onClick}>Add task</Fab>
        </main>
      </ScreenHeaderProvider>,
    );
    const b = screen.getByRole("button", { name: "Add task" });
    expect(screen.getByTestId("page").contains(b)).toBe(true);
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("floats with no provider at all, and without matchMedia", () => {
    // @ts-expect-error simulating a server-like environment
    window.matchMedia = undefined;
    render(<Fab onClick={() => {}}>Add task</Fab>);
    expect(screen.getByRole("button", { name: "Add task" })).toBeTruthy();
  });

  it("moves into the slot when the window grows to desktop width, and back when it shrinks", () => {
    const mm = mockMatchMedia(false);
    render(page());
    expect(inSlot().contains(screen.getByRole("button", { name: "Add task" }))).toBe(false);
    mm.set(true);
    expect(inSlot().contains(screen.getByRole("button", { name: "Add task" }))).toBe(true);
    mm.set(false);
    expect(inSlot().contains(screen.getByRole("button", { name: "Add task" }))).toBe(false);
  });

  it("leaves the slot empty when the page unmounts", () => {
    mockMatchMedia(true);
    const { rerender } = render(page());
    expect(inSlot().querySelector("button")).not.toBeNull();
    rerender(
      <ScreenHeaderProvider>
        <ActionsSlot />
      </ScreenHeaderProvider>,
    );
    expect(inSlot().querySelector("button")).toBeNull();
  });

  it("adds no bottom clearance spacer content for the screen reader at any width", () => {
    const { container } = render(<FabSpacer />);
    expect(container.firstElementChild!.getAttribute("aria-hidden")).toBe("true");
  });
});
