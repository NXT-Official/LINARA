// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({ teams: { available: false, teams: [] } }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

import { GroceryContext } from "../grocery-context";
import type { GroceryContextValue } from "../grocery.types";
import { MonthBudget } from "./month-budget";

afterEach(cleanup);

function show(total: number, house: number | null, onHistory = vi.fn()) {
  const ctx = {
    budgets: { house, byTeam: {} },
    month: { total, byTeam: {}, noTeam: 0 },
    setBudget: vi.fn(),
  } as unknown as GroceryContextValue;
  render(
    <GroceryContext.Provider value={ctx}>
      <MonthBudget onHistory={onHistory} />
    </GroceryContext.Provider>,
  );
  return onHistory;
}

describe("MonthBudget (hm-26)", () => {
  it("shows spend, the budget beside it, a bar, Edit budget and History", () => {
    const history = show(3890, 8000);
    expect(screen.getByText("₱3,890")).toBeTruthy();
    expect(screen.getByText("₱8,000")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("3890");
    expect(screen.getByRole("button", { name: "Edit budget" })).toBeTruthy();
    expect(screen.queryByText(/over by/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /History/ }));
    expect(history).toHaveBeenCalledTimes(1);
  });

  it("over budget goes rose with an over-by line and a full bar", () => {
    show(9000, 8000);
    expect(screen.getByText("₱9,000").className).toContain("text-status-late-ink");
    expect(screen.getByText("over by ₱1,000").className).toContain("text-status-late-ink");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("8000");
  });

  it("with no budget: spend only, no bar, and the link says Set a budget", () => {
    show(120, null);
    expect(screen.getByText("₱120")).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("button", { name: "Set a budget" })).toBeTruthy();
  });

  it("zero spend and a zero budget do not crash", () => {
    show(0, 0);
    expect(screen.getAllByText("₱0").length).toBeGreaterThan(0);
  });

  it("Edit budget opens the budgets form", () => {
    show(0, 5000);
    fireEvent.click(screen.getByRole("button", { name: "Edit budget" }));
    expect(screen.getByText("Monthly budgets")).toBeTruthy();
  });
});

describe("budget dialog is a real form", () => {
  function open(setBudget: ReturnType<typeof vi.fn>) {
    const ctx = {
      budgets: { house: 8000, byTeam: {} },
      month: { total: 0, byTeam: {}, noTeam: 0 },
      setBudget,
    } as unknown as GroceryContextValue;
    render(
      <GroceryContext.Provider value={ctx}>
        <MonthBudget onHistory={() => {}} />
      </GroceryContext.Provider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit budget" }));
    return screen.getByDisplayValue("8000") as HTMLInputElement;
  }

  it("Enter in the amount saves it once; the save button is the submit button", async () => {
    const setBudget = vi.fn().mockResolvedValue(undefined);
    const amount = open(setBudget);
    fireEvent.change(amount, { target: { value: "9500" } });
    const form = amount.closest("form")!;
    expect(form).not.toBeNull();
    expect(form.querySelector("button[type=submit]")).not.toBeNull();
    fireEvent.submit(form);
    fireEvent.submit(form);
    await Promise.resolve();
    expect(setBudget).toHaveBeenCalledTimes(1);
    expect(setBudget).toHaveBeenCalledWith(null, 9500);
  });

  it("Enter with a bad amount shows the message and saves nothing", () => {
    const setBudget = vi.fn();
    const amount = open(setBudget);
    fireEvent.change(amount, { target: { value: "abc" } });
    fireEvent.submit(amount.closest("form")!);
    expect(setBudget).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});
