// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { GroceryItem } from "../grocery.types";
import { NeededRow } from "./needed-row";

afterEach(cleanup);

const line = (over: Partial<GroceryItem> = {}): GroceryItem => ({
  id: "g1",
  name: "Pechay",
  qty: 2,
  unit: "bundles",
  bought: false,
  ...over,
});

describe("NeededRow (hm-26)", () => {
  it("shows the name, the quantity, and a checkbox that checks off once per tap", () => {
    const toggle = vi.fn();
    render(<NeededRow item={line()} onToggleBought={toggle} />);
    expect(screen.getByText("2 bundles")).toBeTruthy();
    const box = screen.getByRole("checkbox", { name: "Bought Pechay" });
    expect(box.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(box);
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("says Running low under a line that restocks a pantry item, nothing otherwise", () => {
    render(<NeededRow item={line({ pantryItemId: "p1" })} onToggleBought={() => {}} />);
    expect(screen.getByText("Running low")).toBeTruthy();
    cleanup();
    render(<NeededRow item={line()} onToggleBought={() => {}} />);
    expect(screen.queryByText("Running low")).toBeNull();
  });

  it("a suggestion has no working checkbox, offers Add to list and dismiss", () => {
    const add = vi.fn();
    const remove = vi.fn();
    render(
      <NeededRow
        item={line({ id: "sug-1", pantryItemId: "p1" })}
        onAddSuggestion={add}
        onRemove={remove}
        onToggleBought={() => {}}
      />,
    );
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add to list" }));
    fireEvent.click(screen.getByRole("button", { name: "Dismiss Pechay" }));
    expect(add).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("the name opens the editor, which saves a change and deletes", () => {
    const edit = vi.fn();
    const remove = vi.fn();
    render(<NeededRow item={line()} onEdit={edit} onRemove={remove} onToggleBought={() => {}} />);
    expect(screen.queryByRole("button", { name: "Remove Pechay" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit Pechay" }));
    fireEvent.change(screen.getByLabelText("Item"), { target: { value: "Bok choy" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(edit).toHaveBeenCalledWith({ name: "Bok choy", qty: 2, unit: "bundles" });
    fireEvent.click(screen.getByRole("button", { name: "Edit Pechay" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Pechay" }));
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("a bought line is checked, has no edit button, and takes a cost", () => {
    const cost = vi.fn();
    render(
      <NeededRow
        item={line({ bought: true, costPHP: 40 })}
        onToggleBought={() => {}}
        onEdit={() => {}}
        onCost={cost}
      />,
    );
    expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("button", { name: "Edit Pechay" })).toBeNull();
    const field = screen.getByLabelText("What Pechay cost");
    fireEvent.change(field, { target: { value: "55" } });
    fireEvent.blur(field);
    expect(cost).toHaveBeenCalledWith(55);
  });

  it("keeps a very long and a CJK name readable", () => {
    const long = "Sangkap ".repeat(40).trim();
    render(<NeededRow item={line({ name: long })} onToggleBought={() => {}} />);
    expect(screen.getByRole("checkbox", { name: `Bought ${long}` })).toBeTruthy();
    cleanup();
    render(<NeededRow item={line({ name: "白菜と青菜" })} onToggleBought={() => {}} />);
    expect(screen.getByText("白菜と青菜")).toBeTruthy();
  });
});
