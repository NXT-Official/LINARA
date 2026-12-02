// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FAB_CLEARANCE, Fab, FabSpacer } from "./fab";

afterEach(cleanup);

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
