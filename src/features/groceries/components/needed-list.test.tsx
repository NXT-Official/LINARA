// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppStoreContext } from "@/features/dashboard/app-store-context";

import { GroceryContext } from "../grocery-context";
import type { GroceryContextValue } from "../grocery.types";
import { NeededList } from "./needed-list";

afterEach(cleanup);

function show(onPlanRun?: () => void, toBuyCount = 1) {
  const addManual = vi.fn();
  const ctx = {
    runsAvailable: true,
    needed: [],
    toBuyCount,
    addManual,
  } as unknown as GroceryContextValue;
  render(
    <AppStoreContext.Provider value={{ pantry: { items: [] } } as never}>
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

describe("the two bottom buttons", () => {
  it("show both full labels when there is something to buy", () => {
    show(() => {});
    expect(screen.getByRole("button", { name: "Start shopping" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add new" })).toBeTruthy();
  });
  it("hide Start shopping when nothing is to buy", () => {
    show(() => {}, 0);
    expect(screen.queryByRole("button", { name: "Start shopping" })).toBeNull();
  });
});
