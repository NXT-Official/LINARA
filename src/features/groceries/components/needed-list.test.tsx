// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppStoreContext } from "@/features/dashboard/app-store-context";
import { mockMatchMedia } from "@/test/match-media";

import { GroceryContext } from "../grocery-context";
import type { GroceryContextValue, GroceryItem } from "../grocery.types";
import { NeededList } from "./needed-list";

afterEach(cleanup);

type Stores = {
  userId?: string | null;
  admins?: { id: string; name: string }[];
  staff?: { user_id?: string | null; name: string }[];
};

function show(
  onPlanRun?: () => void,
  toBuyCount = 1,
  needed: GroceryItem[] = [],
  stores: Stores = {},
) {
  const addManual = vi.fn();
  const ctx = {
    runsAvailable: true,
    needed,
    toBuyCount,
    addManual,
  } as unknown as GroceryContextValue;
  render(
    <AppStoreContext.Provider
      value={
        {
          pantry: { items: [] },
          session: { userId: stores.userId ?? null, admins: stores.admins ?? [] },
          staffProfiles: stores.staff ?? [],
        } as never
      }
    >
      <GroceryContext.Provider value={ctx}>
        <NeededList onPlanRun={onPlanRun} />
      </GroceryContext.Provider>
    </AppStoreContext.Provider>,
  );
  return { addManual };
}

const name = () => screen.getByRole("textbox", { name: "Add item" });
const unit = () => screen.getByRole("combobox", { name: "Unit" });

describe("the quick-add row", () => {
  it("accepts a typed custom unit and sends it as typed", () => {
    const { addManual } = show();
    fireEvent.change(name(), { target: { value: "Bangus" } });
    fireEvent.change(unit(), { target: { value: "strings" } });
    fireEvent.submit(name().closest("form")!);
    expect(addManual).toHaveBeenCalledWith("Bangus", 1, "strings");
  });

  it("offers the common units as suggestions", () => {
    show();
    const list = document.getElementById(unit().getAttribute("list")!)!;
    const values = Array.from(list.querySelectorAll("option")).map((o) => o.value);
    expect(values).toEqual(expect.arrayContaining(["pcs", "kg", "tray"]));
  });

  it("an emptied unit falls back to pcs, never an empty unit", () => {
    const { addManual } = show();
    fireEvent.change(name(), { target: { value: "Egg" } });
    fireEvent.change(unit(), { target: { value: "   " } });
    fireEvent.submit(name().closest("form")!);
    expect(addManual).toHaveBeenCalledWith("Egg", 1, "pcs");
  });

  it("the visible add control submits, and an empty name does not", () => {
    const { addManual } = show();
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(addManual).not.toHaveBeenCalled();
    fireEvent.change(name(), { target: { value: "Pechay" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(addManual).toHaveBeenCalledTimes(1);
  });
});

describe("quick-add quantity checks", () => {
  const qty = () => screen.getByRole("textbox", { name: "Qty" });
  function tryQty(value: string) {
    const { addManual } = show();
    fireEvent.change(name(), { target: { value: "Rice" } });
    fireEvent.change(qty(), { target: { value } });
    fireEvent.submit(name().closest("form")!);
    return addManual;
  }

  it.each([
    ["0", "Qty: a number above 0."],
    ["-2", "Qty: a number above 0."],
    ["0.001", "Qty: a number above 0."],
    ["", "Qty: type a number, for example 2."],
    ["   ", "Qty: type a number, for example 2."],
    ["abc", "Qty: type a number, for example 2."],
    ["1e999", "Qty: 9,999 at most."],
    ["10000", "Qty: 9,999 at most."],
    ["99999999999", "Qty: 9,999 at most."],
  ])("refuses %j with a message under the row and adds nothing", (value, message) => {
    const addManual = tryQty(value);
    expect(addManual).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe(message);
  });

  it.each([
    ["9999", 9999],
    ["0.01", 0.01],
    ["2.5", 2.5],
    [" 3 ", 3],
  ])("accepts %j", (value, expected) => {
    const addManual = tryQty(value);
    expect(addManual).toHaveBeenCalledWith("Rice", expected, "pcs");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("clears the message when the quantity is edited", () => {
    tryQty("0");
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.change(qty(), { target: { value: "2" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("the two bottom buttons", () => {
  it("show both full labels when there is something to buy", () => {
    show(() => {});
    expect(screen.getByRole("button", { name: "Start shopping" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add an item" })).toBeTruthy();
  });
  it("hide Start shopping when nothing is to buy", () => {
    show(() => {}, 0);
    expect(screen.queryByRole("button", { name: "Start shopping" })).toBeNull();
  });
});

describe("who added each line (hm-26)", () => {
  const item = (id: string, name: string, over: Partial<GroceryItem> = {}): GroceryItem => ({
    id,
    name,
    qty: 1,
    unit: "pcs",
    bought: false,
    ...over,
  });
  const stores: Stores = {
    userId: "me",
    admins: [
      { id: "me", name: "Aira Santos" },
      { id: "u-co", name: "Marco Reyes" },
    ],
    staff: [{ user_id: "u-lourdes", name: "Lourdes Dela Cruz" }, { name: "Shared Staff" }],
  };

  it("says 'Added by you', 'Added by <first name>' for a member and for another manager", () => {
    show(
      undefined,
      1,
      [
        item("1", "Rice", { addedBy: "me" }),
        item("2", "Eggs", { addedBy: "u-lourdes" }),
        item("3", "Milk", { addedBy: "u-co" }),
      ],
      stores,
    );
    expect(screen.getByText("Added by you")).toBeTruthy();
    expect(screen.getByText("Added by Lourdes")).toBeTruthy();
    expect(screen.getByText("Added by Marco")).toBeTruthy();
  });

  it("says nothing for an old line, a deleted user, or an id nobody loaded can name", () => {
    show(
      undefined,
      1,
      [
        item("1", "Rice"),
        item("2", "Eggs", { addedBy: "u-deleted" }),
        item("3", "Milk", { addedBy: "undefined" }),
      ],
      stores,
    );
    expect(screen.queryByText(/Added by/)).toBeNull();
  });

  it("Running low wins over the author on the same row", () => {
    show(undefined, 1, [item("1", "Rice", { addedBy: "me", pantryItemId: "p1" })], stores);
    expect(screen.getByText("Running low")).toBeTruthy();
    expect(screen.queryByText("Added by you")).toBeNull();
  });
});

describe("desktop (hm-26)", () => {
  const original = window.matchMedia;
  afterEach(() => {
    window.matchMedia = original;
  });

  function showDesktop(onPlanRun: () => void, toBuyCount: number) {
    mockMatchMedia(true);
    const addManual = vi.fn();
    const slot = document.createElement("div");
    document.body.appendChild(slot);
    const ctx = {
      runsAvailable: true,
      needed: [],
      toBuyCount,
      addManual,
    } as unknown as GroceryContextValue;
    render(
      <AppStoreContext.Provider
        value={
          {
            pantry: { items: [] },
            session: { userId: null, admins: [] },
            staffProfiles: [],
          } as never
        }
      >
        <GroceryContext.Provider value={ctx}>
          <NeededList onPlanRun={onPlanRun} actionsSlot={slot} />
        </GroceryContext.Provider>
      </AppStoreContext.Provider>,
    );
    return { addManual, slot };
  }

  it("has one Add button (a labelled submit), not the in-field plus as well, and it submits", () => {
    const { addManual } = showDesktop(vi.fn(), 2);
    const adds = screen.getAllByRole("button", { name: "Add" });
    expect(adds).toHaveLength(1);
    expect(adds[0]!.getAttribute("type")).toBe("submit");
    fireEvent.change(name(), { target: { value: "Bangus" } });
    fireEvent.click(adds[0]!);
    expect(addManual).toHaveBeenCalledWith("Bangus", 1, "pcs");
  });

  it("puts the palengke card with Start shopping in the right column slot, once, with the count", () => {
    const onPlanRun = vi.fn();
    const { slot } = showDesktop(onPlanRun, 5);
    expect(screen.getAllByRole("button", { name: "Start shopping" })).toHaveLength(1);
    const start = screen.getByRole("button", { name: "Start shopping" });
    expect(slot.contains(start)).toBe(true);
    expect(screen.getByText("Ready for the palengke?")).toBeTruthy();
    expect(screen.getByText("5 items on the list")).toBeTruthy();
    fireEvent.click(start);
    expect(onPlanRun).toHaveBeenCalledTimes(1);
  });

  it("says 1 item in the singular and hides the card with nothing to buy, keeping Add an item", () => {
    const { slot } = showDesktop(vi.fn(), 1);
    expect(screen.getByText("1 item on the list")).toBeTruthy();
    cleanup();
    const zero = showDesktop(vi.fn(), 0);
    expect(screen.queryByRole("button", { name: "Start shopping" })).toBeNull();
    expect(screen.queryByText("Ready for the palengke?")).toBeNull();
    expect(zero.slot.contains(screen.getByRole("button", { name: "Add an item" }))).toBe(true);
    expect(slot).toBeTruthy();
  });

  it("Add an item focuses the name field", () => {
    showDesktop(vi.fn(), 0);
    fireEvent.click(screen.getByRole("button", { name: "Add an item" }));
    expect(document.activeElement).toBe(name());
  });
});
