// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PantryItem } from "../pantry.types";
import { PantryRow } from "./pantry-row";

afterEach(cleanup);

const item = (over: Partial<PantryItem> = {}): PantryItem => ({
  id: "p1",
  name: "Rice",
  qty: 5,
  unit: "kg",
  par: 2,
  category: "Rice & grains",
  ...over,
});

function show(it: PantryItem) {
  const fns = {
    onAdjust: vi.fn(),
    onSetQty: vi.fn(),
    onEdit: vi.fn(),
    onRemove: vi.fn(),
  };
  render(<PantryRow item={it} {...fns} />);
  return fns;
}

const chipStatus = (text: string) =>
  screen.getByText(text).closest("[data-status]")?.getAttribute("data-status");

describe("PantryRow status chip", () => {
  it("has no chip when stocked", () => {
    show(item({ qty: 5, par: 2 }));
    expect(screen.queryByText("Running low")).toBeNull();
    expect(screen.queryByText("Out")).toBeNull();
  });

  it("says Running low under the keep-at-least amount, and Out at zero, both on hold", () => {
    show(item({ qty: 1, par: 2 }));
    expect(chipStatus("Running low")).toBe("onhold");
    cleanup();
    show(item({ qty: 0, par: 2 }));
    expect(chipStatus("Out")).toBe("onhold");
  });
});

describe("PantryRow controls", () => {
  it("cannot go below zero from the minus button", () => {
    const f = show(item({ qty: 0 }));
    const minus = screen.getByRole("button", { name: "One less Rice" }) as HTMLButtonElement;
    expect(minus.disabled).toBe(true);
    fireEvent.click(minus);
    expect(f.onAdjust).not.toHaveBeenCalled();
  });

  it("sends one step per tap, up and down", () => {
    const f = show(item());
    fireEvent.click(screen.getByRole("button", { name: "One more Rice" }));
    fireEvent.click(screen.getByRole("button", { name: "One less Rice" }));
    expect(f.onAdjust.mock.calls).toEqual([
      ["p1", 1],
      ["p1", -1],
    ]);
  });

  it("removing needs a second tap, and Keep backs out without removing", () => {
    const f = show(item());
    fireEvent.click(screen.getByRole("button", { name: "Remove Rice" }));
    expect(f.onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(f.onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove Rice" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(f.onRemove).toHaveBeenCalledWith("p1");
  });

  it("a typed count saves on Enter; garbage is ignored", () => {
    const f = show(item());
    fireEvent.click(screen.getByRole("button", { name: "Edit how much Rice is on hand" }));
    const box = screen.getByLabelText("Rice on hand") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "abc" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(f.onSetQty).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Edit how much Rice is on hand" }));
    const box2 = screen.getByLabelText("Rice on hand") as HTMLInputElement;
    fireEvent.change(box2, { target: { value: "7.5" } });
    fireEvent.keyDown(box2, { key: "Enter" });
    expect(f.onSetQty).toHaveBeenCalledWith("p1", 7.5);
  });

  it("Escape in the count field restores it and saves nothing", () => {
    const f = show(item());
    fireEvent.click(screen.getByRole("button", { name: "Edit how much Rice is on hand" }));
    const box = screen.getByLabelText("Rice on hand") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "99" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(f.onSetQty).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Edit how much Rice is on hand" })).toBeTruthy();
  });

  it("opens the edit form from the name", () => {
    const f = show(item());
    fireEvent.click(screen.getByRole("button", { name: "Edit Rice" }));
    expect(f.onEdit).toHaveBeenCalledTimes(1);
  });
});

describe("PantryRow content", () => {
  it("keeps the controls for a very long and a CJK name", () => {
    const long = "Sangkap ".repeat(40).trim();
    show(item({ name: long }));
    expect(screen.getByRole("button", { name: `Edit ${long}` })).toBeTruthy();
    expect(screen.getByRole("button", { name: `One more ${long}` })).toBeTruthy();
    cleanup();
    show(item({ name: "お米とお醤油の大きな袋" }));
    expect(screen.getByText("お米とお醤油の大きな袋")).toBeTruthy();
  });

  it("reads 1 pcs as 1 pc", () => {
    show(item({ qty: 1, unit: "pcs", par: 1 }));
    const btn = screen.getByRole("button", { name: "Edit how much Rice is on hand" });
    expect(btn.textContent).toMatch(/1\s+pc$/);
  });
});
