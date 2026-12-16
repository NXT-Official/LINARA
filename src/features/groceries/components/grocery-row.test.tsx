// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { GroceryItem } from "../grocery.types";
import { GroceryRow } from "./grocery-row";
import { RunStatusPill } from "./run-status-pill";

afterEach(cleanup);

const line = (over: Partial<GroceryItem> = {}): GroceryItem =>
  ({
    id: "g1",
    name: "Bangus",
    qty: 2,
    unit: "kg",
    bought: false,
    ...over,
  }) as GroceryItem;

const status = (text: string) =>
  screen.getByText(text).closest("[data-status]")?.getAttribute("data-status");

describe("GroceryRow states", () => {
  it("a line to buy is a to do chip with its quantity under the name", () => {
    render(<GroceryRow item={line()} />);
    expect(status("To buy")).toBe("todo");
    expect(screen.getByText("2 kg")).toBeTruthy();
  });

  it("a bought line is a done chip with its cost, and no remove button", () => {
    render(
      <GroceryRow
        item={line({ bought: true, costPHP: 180 })}
        onRemove={() => {}}
        onToggleBought={() => {}}
      />,
    );
    expect(status("Bought")).toBe("done");
    expect(screen.getByText(/₱180/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Remove/ })).toBeNull();
  });

  it("a suggestion has no state chip, says so, and offers Add to list", () => {
    const add = vi.fn();
    render(<GroceryRow item={line({ id: "sug-1" })} onAddSuggestion={add} />);
    expect(screen.queryByText("To buy")).toBeNull();
    expect(screen.getByText(/Suggested, not on the list yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add to list" }));
    expect(add).toHaveBeenCalledTimes(1);
  });
});

describe("GroceryRow actions", () => {
  it("the check circle is a checkbox that reports its state and toggles once per tap", () => {
    const toggle = vi.fn();
    render(<GroceryRow item={line()} onToggleBought={toggle} />);
    const box = screen.getByRole("checkbox", { name: /Bangus/ });
    expect(box.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(box);
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("a suggestion cannot be ticked bought", () => {
    render(<GroceryRow item={line({ id: "sug-2" })} onToggleBought={() => {}} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("editing refuses an empty name and a negative quantity", () => {
    const edit = vi.fn();
    render(<GroceryRow item={line()} onEdit={edit} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit Bangus" }));
    fireEvent.change(screen.getByLabelText("Item"), { target: { value: "   " } });
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Item"), { target: { value: "Tilapia" } });
    fireEvent.change(screen.getByLabelText("Qty"), { target: { value: "-1" } });
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Qty"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(edit).toHaveBeenCalledWith({ name: "Tilapia", qty: 3, unit: "kg" });
  });

  it("a bought line on a run takes a cost, rejects garbage, and ignores a repeat", () => {
    const cost = vi.fn();
    render(
      <GroceryRow
        item={line({ bought: true, costPHP: 100 })}
        onCost={cost}
        onToggleBought={() => {}}
      />,
    );
    const box = screen.getByLabelText("What Bangus cost") as HTMLInputElement;
    fireEvent.change(box, { target: { value: "oops" } });
    fireEvent.blur(box);
    expect(cost).not.toHaveBeenCalled();
    expect(box.value).toBe("100");
    fireEvent.change(box, { target: { value: "100" } });
    fireEvent.blur(box);
    expect(cost).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "₱1,250" } });
    fireEvent.blur(box);
    expect(cost).toHaveBeenCalledWith(1250);
  });

  it("on a run, the X puts the line back in Needed", () => {
    const remove = vi.fn();
    render(<GroceryRow item={line()} onRemove={remove} unlist />);
    fireEvent.click(screen.getByRole("button", { name: "Move Bangus back to Needed" }));
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it("copes with very long and CJK names", () => {
    const long = "Pinakamahabang pangalan ".repeat(20).trim();
    render(<GroceryRow item={line({ name: long })} onEdit={() => {}} />);
    expect(screen.getByRole("button", { name: `Edit ${long}` })).toBeTruthy();
    cleanup();
    render(<GroceryRow item={line({ name: "新鮮な魚" })} />);
    expect(screen.getByText("新鮮な魚")).toBeTruthy();
  });
});

describe("RunStatusPill", () => {
  it.each([
    ["draft", "Draft", "todo"],
    ["pending", "Waiting for approval", "onhold"],
    ["ready", "Ready to shop", "onit"],
    ["done", "Done", "done"],
    ["cancelled", "Cancelled", "todo"],
  ] as const)("%s reads %s as a %s chip", (s, label, chip) => {
    render(<RunStatusPill status={s} />);
    expect(status(label)).toBe(chip);
  });

  // QA 2026-12-14 (E2): the list said "In progress" while the run said "Ready to shop".
  it("a ready run reads In progress once something is bought; a finished one still reads Done", () => {
    render(<RunStatusPill status="ready" started />);
    expect(status("In progress")).toBe("onit");
    cleanup();
    render(<RunStatusPill status="done" started />);
    expect(status("Done")).toBe("done");
  });
});
