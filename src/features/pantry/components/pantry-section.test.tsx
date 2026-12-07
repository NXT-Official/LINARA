// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PantryStore } from "../hooks/use-pantry";
import type { PantryItem } from "../pantry.types";
import { mockMatchMedia } from "@/test/match-media";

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

function show(items: PantryItem[], onViewGrocery?: () => void) {
  const fns = {
    adjust: vi.fn(),
    setQty: vi.fn(),
    add: vi.fn(),
    edit: vi.fn(),
    remove: vi.fn(),
  };
  const store = { items, ...fns } as unknown as PantryStore;
  render(<PantrySection pantry={store} onViewGrocery={onViewGrocery} />);
  return fns;
}

describe("PantrySection empty (hm-25)", () => {
  it("says so with an accent word, one add button, and no search or strip", () => {
    show([]);
    expect(screen.getByRole("heading", { name: "Nothing in the pantry yet" })).toBeTruthy();
    expect(screen.getByText(/Add the must-have items you always want/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Add item" })).toHaveLength(1);
    expect(screen.queryByLabelText("Search pantry")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("Add item opens a blank form, saving adds once, trimmed", () => {
    const f = show([]);
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    const dialog = within(screen.getByRole("dialog"));
    expect((dialog.getByLabelText("Name") as HTMLInputElement).value).toBe("");
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "  Soap  " } });
    fireEvent.click(dialog.getByRole("button", { name: "Add" }));
    expect(f.add).toHaveBeenCalledTimes(1);
    expect(f.add.mock.calls[0]![0]).toMatchObject({ name: "Soap" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the form refuses a blank name and says why", () => {
    const f = show([]);
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add" }));
    expect(f.add).not.toHaveBeenCalled();
    expect(screen.getByText("Give it a name.")).toBeTruthy();
  });
});

describe("PantrySection with items (hm-42)", () => {
  it("shows the low strip with the count, and View goes to the grocery list", () => {
    const view = vi.fn();
    show([item({ qty: 0 }), item({ name: "Oil", qty: 1, par: 3 }), item({ name: "Salt" })], view);
    const strip = screen.getByRole("status");
    expect(strip.textContent).toContain("2 running low");
    expect(strip.textContent).toContain("grocery list");
    fireEvent.click(within(strip).getByRole("button", { name: "View" }));
    expect(view).toHaveBeenCalledTimes(1);
  });

  it("has no strip when everything is stocked", () => {
    show([item({}), item({ name: "Salt" })]);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("groups by category with an item count, lows first", () => {
    show([
      item({ name: "Salt" }),
      item({ name: "Oil", qty: 0 }),
      item({ name: "Eggs", category: "Fresh" }),
    ]);
    const rice = screen.getByRole("region", { name: "Rice & grains" });
    expect(within(rice).getByText("2 items")).toBeTruthy();
    const names = within(rice)
      .getAllByRole("button", { name: /^Edit (Salt|Oil)$/ })
      .map((n) => n.getAttribute("aria-label"));
    expect(names).toEqual(["Edit Oil", "Edit Salt"]);
    expect(within(screen.getByRole("region", { name: "Fresh" })).getByText("1 item")).toBeTruthy();
  });

  it("search narrows the rows, and says so when nothing matches", () => {
    show([item({ name: "Salt" }), item({ name: "Oil" })]);
    fireEvent.change(screen.getByLabelText("Search pantry"), { target: { value: "sa" } });
    expect(screen.getByRole("button", { name: "Edit Salt" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit Oil" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Search pantry"), { target: { value: "zzz" } });
    expect(screen.getByText("Nothing matches.")).toBeTruthy();
  });

  it("the filter button narrows to what is running low", () => {
    show([item({ name: "Salt" }), item({ name: "Oil", qty: 0 })]);
    fireEvent.click(screen.getByRole("button", { name: "Filter the pantry" }));
    fireEvent.click(screen.getByRole("button", { name: "Running low" }));
    expect(screen.getByRole("button", { name: "Edit Oil" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit Salt" })).toBeNull();
  });

  it("the floating Add item opens the add form", () => {
    show([item({})]);
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    expect(within(screen.getByRole("dialog")).getByLabelText("Name")).toBeTruthy();
  });

  it("tapping a row opens the editor; saving edits without touching the count", () => {
    const f = show([item({ id: "r1", name: "Rice", qty: 5 })]);
    fireEvent.click(screen.getByRole("button", { name: "Edit Rice" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Jasmine rice" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(f.edit).toHaveBeenCalledWith("r1", expect.objectContaining({ name: "Jasmine rice" }));
    expect(f.setQty).not.toHaveBeenCalled();
  });

  it("removing happens inside the editor, and takes a second tap", () => {
    const f = show([item({ id: "r1", name: "Rice" })]);
    expect(screen.queryByRole("button", { name: "Remove Rice" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Edit Rice" }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Remove Rice" }));
    expect(f.remove).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Keep" }));
    expect(f.remove).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole("button", { name: "Remove Rice" }));
    fireEvent.click(dialog.getByRole("button", { name: "Remove" }));
    expect(f.remove).toHaveBeenCalledTimes(1);
    expect(f.remove).toHaveBeenCalledWith("r1");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("many items with CJK and very long names still render every row", () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      item({ id: `i${i}`, name: i % 2 ? `米 ${i}` : `Item ${"x".repeat(80)} ${i}` }),
    );
    show(many);
    expect(screen.getAllByRole("button", { name: /^Edit (?!how much)/ })).toHaveLength(30);
  });
});

describe("PantrySection desktop toolbar and cards", () => {
  const original = window.matchMedia;
  afterEach(() => {
    window.matchMedia = original;
  });

  it("search, filter and every shelf are in one flow, search first, shelves in a grid not a narrow column", () => {
    show([
      item({ id: "a", name: "Rice", category: "Rice & grains" }),
      item({ id: "b", name: "Soap", category: "Cleaning" }),
    ]);
    const search = screen.getByLabelText("Search pantry");
    const filter = screen.getByRole("button", { name: "Filter the pantry" });
    const shelves = screen.getAllByRole("region");
    expect(shelves.length).toBeGreaterThan(1);
    const grid = shelves[0]!.parentElement!;
    expect(grid.className).toContain("lg:grid-cols-2");
    expect(grid.className).toContain("xl:grid-cols-3");
    expect(document.querySelector("[class*='lg:max-w-[44rem]']")).toBeNull();
    for (const shelf of shelves) {
      expect(shelf.parentElement).toBe(grid);
      // Search comes before the list in DOM order, which is the keyboard order.
      expect(search.compareDocumentPosition(shelf) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // The filter button follows the search box in the same row.
    expect(search.parentElement!.parentElement).toBe(filter.parentElement);
  });

  it("on desktop the low strip follows search and filter in the keyboard order, and View still works once", () => {
    mockMatchMedia(true);
    const onView = vi.fn();
    show([item({ id: "a", name: "Soap", qty: 0, par: 2, category: "Cleaning" })], onView);
    const search = screen.getByLabelText("Search pantry");
    const filter = screen.getByRole("button", { name: "Filter the pantry" });
    const views = screen.getAllByRole("button", { name: "View" });
    expect(views).toHaveLength(1);
    expect(
      filter.compareDocumentPosition(views[0]!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      search.compareDocumentPosition(views[0]!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(views[0]!);
    expect(onView).toHaveBeenCalledTimes(1);
  });

  it("on the phone the low strip stays above search", () => {
    mockMatchMedia(false);
    show([item({ id: "a", name: "Soap", qty: 0, par: 2, category: "Cleaning" })], vi.fn());
    const search = screen.getByLabelText("Search pantry");
    const view = screen.getByRole("button", { name: "View" });
    expect(view.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("cards of uneven length keep every row reachable, each in its own card", () => {
    mockMatchMedia(true);
    show([
      ...Array.from({ length: 7 }, (_, i) => item({ id: `r${i}`, name: `Rice ${i}` })),
      item({ id: "s", name: "Soap", category: "Cleaning" }),
    ]);
    const shelves = screen.getAllByRole("region");
    expect(shelves).toHaveLength(2);
    expect(
      within(shelves[0]!).getAllByRole("button", { name: /^Edit Rice/ }).length,
    ).toBeGreaterThan(0);
    expect(within(shelves[1]!).getByRole("button", { name: "Edit Soap" })).toBeTruthy();
  });

  it("Add item renders once on desktop, in the page's own slot when it has one", () => {
    mockMatchMedia(true);
    show([item({ id: "a" })]);
    expect(screen.getAllByRole("button", { name: "Add item" })).toHaveLength(1);
  });

  it("the empty pantry card is not pinned to a narrow column", () => {
    show([]);
    const card = screen.getByRole("heading", { name: "Nothing in the pantry yet" }).parentElement!;
    expect(card.parentElement!.className).not.toContain("max-w");
  });
});
