// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FilterPills, type FilterPill } from "./filter-pills";

afterEach(cleanup);

const PILLS: FilterPill[] = [
  { key: "todo", label: "To do", count: 4 },
  { key: "doing", label: "In progress", count: 1 },
  { key: "done", label: "Done", count: 0 },
];

const show = (over: Partial<React.ComponentProps<typeof FilterPills>> = {}) => {
  const onChange = vi.fn();
  render(
    <FilterPills label="Task status" pills={PILLS} value="todo" onChange={onChange} {...over} />,
  );
  return onChange;
};

const countOf = (i: number) =>
  screen.getAllByRole("button")[i].querySelector("span span:last-child")!;

describe("FilterPills", () => {
  it("exposes exactly one pressed pill and names the group", () => {
    show();
    expect(screen.getByRole("group", { name: "Task status" })).toBeTruthy();
    const pressed = screen
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-pressed") === "true");
    expect(pressed.map((b) => b.textContent)).toEqual(["To do 4"]);
  });

  it("reports the tapped key every time, even the active one and on a double tap", () => {
    const onChange = show();
    const doing = screen.getByRole("button", { name: /In progress/ });
    fireEvent.click(doing);
    fireEvent.click(doing);
    fireEvent.click(screen.getByRole("button", { name: /To do/ }));
    expect(onChange.mock.calls.map((c) => c[0])).toEqual(["doing", "doing", "todo"]);
  });

  it("shows 0, caps big counts at 99+ and drops negative or NaN counts", () => {
    show({
      pills: [
        { key: "a", label: "Zero", count: 0 },
        { key: "b", label: "Big", count: 12345 },
        { key: "c", label: "Neg", count: -1 },
        { key: "d", label: "Nan", count: Number.NaN },
        { key: "e", label: "None" },
      ],
      value: "e",
    });
    expect(screen.getByRole("button", { name: "Zero 0" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Big 99+" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Neg" }).textContent).toBe("Neg");
    expect(screen.getByRole("button", { name: "Nan" }).textContent).toBe("Nan");
  });

  it("colours the count by state: white on green when active, grey or apricot when not", () => {
    const { unmount } = render(
      <FilterPills label="x" pills={PILLS} value="todo" onChange={() => {}} />,
    );
    expect(countOf(0).className).toContain("bg-white/25");
    expect(countOf(1).className).toContain("bg-grey-chip");
    unmount();
    render(
      <FilterPills label="x" pills={PILLS} value="todo" onChange={() => {}} countTone="apricot" />,
    );
    expect(countOf(1).className).toContain("bg-apricot-tint");
  });

  it("has 44px hit areas, truncates long labels, and renders no pills for an empty list", () => {
    show({ pills: [{ key: "a", label: "とても長いラベル".repeat(30) }], value: "a" });
    const b = screen.getByRole("button");
    expect(b.className).toContain("min-h-11");
    expect(b.querySelector(".truncate")).not.toBeNull();
    cleanup();
    show({ pills: [] });
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
