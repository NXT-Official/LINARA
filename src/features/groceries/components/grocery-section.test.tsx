// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GroceryContext } from "../grocery-context";
import type { GroceryContextValue } from "../grocery.types";
import type { GroceryView } from "../grocery.utils";

vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));
// The lists' own content isn't what's tested here.
vi.mock("./needed-list", () => ({ NeededList: () => <div>Needed list</div> }));
vi.mock("./runs-list", () => ({ RunsList: () => <div>Runs list</div> }));
vi.mock("./repeats-list", () => ({ RepeatsList: () => <div>Repeats list</div> }));
vi.mock("./history-view", () => ({
  HistoryView: ({ onBack }: { onBack: () => void }) => (
    <button type="button" onClick={onBack}>
      Back from history
    </button>
  ),
}));
vi.mock("./month-budget", () => ({
  MonthBudget: ({ onHistory }: { onHistory: () => void }) => (
    <button type="button" onClick={onHistory}>
      Month budget
    </button>
  ),
}));
vi.mock("./run-modal", () => ({ RunModal: () => null }));

import { GrocerySection } from "./grocery-section";

afterEach(cleanup);

function show(over: Partial<GroceryContextValue> = {}, view: GroceryView = "needed") {
  const onViewChange = vi.fn();
  const ctx = {
    runsAvailable: true,
    needed: [],
    toBuyCount: 0,
    runs: [],
    templates: [],
    spent: 0,
    budget: 0,
    ...over,
  } as unknown as GroceryContextValue;
  render(
    <GroceryContext.Provider value={ctx}>
      <GrocerySection view={view} onViewChange={onViewChange} />
    </GroceryContext.Provider>,
  );
  return { onViewChange };
}

const busy = { needed: [{ id: "g1" }], toBuyCount: 3 } as unknown as Partial<GroceryContextValue>;

describe("the grocery list in a new household", () => {
  it("is one line and one action, not empty pills, a budget and a form", () => {
    show();
    expect(screen.getByText(/What runs low in the pantry lands here/)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Grocery list sections" })).toBeNull();
    expect(screen.queryByText("Month budget")).toBeNull();
    expect(screen.queryByText("Needed list")).toBeNull();
  });

  it("Add an item opens the list to add by hand", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Add an item" }));
    expect(screen.getByRole("group", { name: "Grocery list sections" })).toBeTruthy();
    expect(screen.getByText("Needed list")).toBeTruthy();
  });
});

describe("once there's anything", () => {
  it.each([
    ["something to buy", { needed: [{ id: "g1" }], toBuyCount: 1 }],
    ["a run", { runs: [{ id: "r1", status: "open" }] }],
    ["a weekly repeat", { templates: [{ id: "t1" }] }],
    ["money spent this month", { spent: 50_000 }],
  ] as const)("with %s, the full list shows", (_, over) => {
    show(over as unknown as Partial<GroceryContextValue>);
    expect(screen.getByRole("group", { name: "Grocery list sections" })).toBeTruthy();
    expect(screen.getByText("Month budget")).toBeTruthy();
  });

  it("the pills are Needed with its count, Market runs and Repeating items", () => {
    show(busy);
    const needed = screen.getByRole("button", { name: /^Needed/ });
    expect(needed.getAttribute("aria-pressed")).toBe("true");
    expect(needed.textContent).toContain("3");
    expect(screen.getByRole("button", { name: "Market runs" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(screen.getByRole("button", { name: "Repeating items" })).toBeTruthy();
    expect(screen.getByText("Needed list")).toBeTruthy();
  });

  it.each([
    ["runs", "Market runs", "Runs list"],
    ["repeats", "Repeating items", "Repeats list"],
  ] as const)("the %s view shows its list, and its pill is the pressed one", (view, pill, list) => {
    show(busy, view);
    expect(screen.getByText(list)).toBeTruthy();
    expect(screen.queryByText("Needed list")).toBeNull();
    expect(screen.getByRole("button", { name: pill }).getAttribute("aria-pressed")).toBe("true");
  });

  it("choosing a pill asks the page to change the view, once", () => {
    const { onViewChange } = show(busy);
    fireEvent.click(screen.getByRole("button", { name: "Market runs" }));
    expect(onViewChange).toHaveBeenCalledTimes(1);
    expect(onViewChange).toHaveBeenCalledWith("runs");
  });

  it("History opens from the spend card, with no pills; its back button returns to Needed", () => {
    const { onViewChange } = show(busy);
    fireEvent.click(screen.getByRole("button", { name: "Month budget" }));
    expect(onViewChange).toHaveBeenCalledWith("history");
    cleanup();
    const second = show(busy, "history");
    expect(screen.queryByRole("group", { name: "Grocery list sections" })).toBeNull();
    expect(screen.queryByText("Month budget")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back from history" }));
    expect(second.onViewChange).toHaveBeenCalledWith("needed");
  });
});

describe("before the runs tables exist", () => {
  it("is the single list with no pills and no history", () => {
    show({ ...busy, runsAvailable: false });
    expect(screen.getByText("Needed list")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Grocery list sections" })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Petty cash budget" })).toBeTruthy();
  });
});
