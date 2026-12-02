// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() },
  insert: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("../grocery.actions", () => ({
  addGroceryReceiptFn: vi.fn(),
  deleteGroceryItemFn: vi.fn(),
  insertGroceryItemFn: h.insert,
  listGroceryReceiptsFn: vi.fn(async () => []),
  setGroceryItemBoughtFn: vi.fn(),
  setGroceryItemCostFn: vi.fn(),
  updateGroceryItemFn: vi.fn(),
  updateHouseholdBudgetFn: vi.fn(),
}));
vi.mock("../grocery-runs.actions", () => ({
  deleteGroceryRunFn: vi.fn(),
  deleteGroceryTemplateFn: vi.fn(),
  listGroceryBoardFn: vi.fn(async () => ({
    available: true,
    items: [],
    runs: [],
    templates: [],
    budgets: { house: null, byTeam: {} },
    month: { total: 0, byTeam: {}, noTeam: 0 },
  })),
  moveGroceryItemsFn: vi.fn(),
  saveGroceryRunFn: vi.fn(),
  saveGroceryTemplateFn: vi.fn(),
  setGroceryBudgetFn: vi.fn(),
  setGroceryRunStatusFn: vi.fn(),
  startGroceryTemplateFn: vi.fn(),
}));

import { useGroceryList } from "./use-grocery-list";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("a failed add", () => {
  it("shows a plain sentence, never the database's own words", async () => {
    h.insert.mockRejectedValue(new Error('numeric field overflow (code 22003) "grocery_items"'));
    const { result } = renderHook(() =>
      useGroceryList({ pantry: { items: [], refresh: vi.fn() } as never, token: "t", ready: true }),
    );
    await act(async () => {});
    await act(async () => {
      result.current.addManual("Rice", 5, "kg");
    });
    expect(h.toast.error).toHaveBeenCalledTimes(1);
    const shown = h.toast.error.mock.calls[0]![0] as string;
    expect(shown).toBe("Couldn't add the item.");
    expect(shown).not.toMatch(/numeric|overflow|22003|grocery_items/i);
  });
});
