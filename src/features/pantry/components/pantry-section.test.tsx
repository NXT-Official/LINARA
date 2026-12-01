// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PantryStore } from "../hooks/use-pantry";
import type { PantryItem } from "../pantry.types";
import { PantrySection } from "./pantry-section";

afterEach(cleanup);

const item = (over: Partial<PantryItem>): PantryItem => ({
  id: Math.random().toString(36),
  name: "Rice",
  qty: 5,
  unit: "kg",
  par: 2,
  category: "Rice & grains",
  ...over,
});

function show(items: PantryItem[]) {
  const add = vi.fn();
  const store = {
    items,
    adjust: vi.fn(),
    setQty: vi.fn(),
    add,
    edit: vi.fn(),
    remove: vi.fn(),
  } as unknown as PantryStore;
  render(<PantrySection pantry={store} />);
  return { add };
}

describe("PantrySection", () => {
  it("empty: says so and offers exactly one add field and one add button", () => {
    show([]);
    expect(screen.getByText("Nothing in the pantry yet.")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add item" })).toHaveLength(1);
    const field = screen.getByLabelText("Add item") as HTMLInputElement;
    expect(field.placeholder).toBe("Add an item…");
    expect(screen.queryByText("All stocked")).toBeNull();
  });

  it("has a titled card with a ? and no h1 of its own", () => {
    show([item({})]);
    expect(screen.getByRole("heading", { name: "Pantry" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "About Pantry" })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("counts what is running low as one chip, and says All stocked otherwise", () => {
    show([item({ qty: 0 }), item({ name: "Oil", qty: 1, par: 3 }), item({ name: "Salt" })]);
    expect(screen.getByText(/2 running low/)).toBeTruthy();
    cleanup();
    show([item({}), item({ name: "Salt" })]);
    expect(screen.getByText("All stocked")).toBeTruthy();
  });

  it("lists the low item before the stocked one on its shelf", () => {
    show([item({ name: "Salt" }), item({ name: "Oil", qty: 0 })]);
    const names = screen.getAllByRole("button", { name: /^Edit (Salt|Oil)$/ });
    expect(names.map((n) => n.getAttribute("aria-label"))).toEqual(["Edit Oil", "Edit Salt"]);
  });

  it("add with a typed name opens the form with that name", () => {
    show([item({})]);
    fireEvent.change(screen.getByLabelText("Add item"), { target: { value: "Detergent" } });
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    const dialog = within(screen.getByRole("dialog"));
    expect((dialog.getByLabelText("Name") as HTMLInputElement).value).toBe("Detergent");
  });

  it("an empty field still opens a blank form", () => {
    show([]);
    fireEvent.submit(screen.getByLabelText("Add item").closest("form")!);
    const dialog = within(screen.getByRole("dialog"));
    expect((dialog.getByLabelText("Name") as HTMLInputElement).value).toBe("");
  });

  it("saving the form adds once, trimmed, and clears the field", () => {
    const { add } = show([]);
    fireEvent.change(screen.getByLabelText("Add item"), { target: { value: "  Soap  " } });
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add" }));
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0]![0]).toMatchObject({ name: "Soap" });
    expect((screen.getByLabelText("Add item") as HTMLInputElement).value).toBe("");
  });

  it("the form refuses a blank name and says why", () => {
    const { add } = show([]);
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add" }));
    expect(add).not.toHaveBeenCalled();
    expect(screen.getByText("Give it a name.")).toBeTruthy();
  });

  it("many items with CJK and very long names still render every row", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      item({ id: `i${i}`, name: i % 2 ? `米 ${i}` : `Item ${"x".repeat(80)} ${i}` }),
    );
    show(many);
    expect(screen.getAllByRole("button", { name: /^Edit (?!how much)/ })).toHaveLength(30);
  });
});
