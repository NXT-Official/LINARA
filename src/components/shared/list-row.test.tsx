// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ListRow, ListRows } from "./list-row";

afterEach(cleanup);

describe("ListRow", () => {
  it("is a static row (no button) without onClick", () => {
    render(
      <ListRow title="Water the plants" meta="Lorna · 11:00 AM" trailing={<span>Done</span>} />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Water the plants")).toBeTruthy();
    expect(screen.getByText("Lorna · 11:00 AM")).toBeTruthy();
    expect(screen.getByText("Done")).toBeTruthy();
  });

  it("is a real, focusable button with onClick (native keyboard activation)", () => {
    const onClick = vi.fn();
    render(<ListRow title="Laundry" onClick={onClick} />);
    const b = screen.getByRole("button", { name: /Laundry/ });
    expect(b.tagName).toBe("BUTTON");
    expect(b.getAttribute("type")).toBe("button");
    expect(b.tabIndex).toBeGreaterThanOrEqual(0);
    b.focus();
    expect(document.activeElement).toBe(b);
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("truncates a very long title on one line and keeps the full text", () => {
    const long = "Wash and fold every single towel ".repeat(30);
    render(<ListRow title={long} trailing={<span>On hold</span>} />);
    const t = screen.getByText(/^Wash and fold/);
    expect(t.className).toContain("truncate");
    expect(t.textContent).toBe(long);
    expect(screen.getByText("On hold")).toBeTruthy();
  });

  it("lets meta wrap to at most two lines", () => {
    render(<ListRow title="x" meta={"meta ".repeat(100)} />);
    expect(screen.getByText(/^meta/).className).toContain("line-clamp-2");
  });

  it("strikes through a done title", () => {
    render(<ListRow title="Breakfast" done />);
    expect(screen.getByText("Breakfast").className).toContain("line-through");
  });

  it("does not strike through an open title", () => {
    render(<ListRow title="Breakfast" />);
    expect(screen.getByText("Breakfast").className).not.toContain("line-through");
  });

  it("renders CJK and emoji titles", () => {
    render(<ListRow title="洗濯 🧺" meta="ロルナ" leading={<b>L</b>} />);
    expect(screen.getByText("洗濯 🧺")).toBeTruthy();
  });
});

describe("ListRows", () => {
  it("wraps rows in a divider container and renders an empty list", () => {
    const { container } = render(<ListRows>{null}</ListRows>);
    expect(container.firstElementChild?.className).toContain("divide-y");
    expect(container.firstElementChild?.children).toHaveLength(0);
  });

  it("renders every row", () => {
    render(
      <ListRows>
        <ListRow title="a" />
        <ListRow title="b" />
        <ListRow title="c" />
      </ListRows>,
    );
    expect(screen.getAllByText(/^[abc]$/)).toHaveLength(3);
  });
});
