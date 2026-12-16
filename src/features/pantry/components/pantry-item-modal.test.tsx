// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PantryItemModal } from "./pantry-item-modal";

afterEach(cleanup);

const name = () => screen.getByPlaceholderText(/toilet paper/i) as HTMLInputElement;

describe("Add a pantry item is a real form", () => {
  it("Enter in the name saves the item once; the add button is the submit button", () => {
    const onSave = vi.fn();
    render(<PantryItemModal onClose={() => {}} onSave={onSave} />);
    fireEvent.change(name(), { target: { value: "Rice" } });
    const form = name().closest("form")!;
    expect(form).not.toBeNull();
    expect((screen.getByRole("button", { name: "Add" }) as HTMLButtonElement).type).toBe("submit");
    fireEvent.submit(form);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]![0]).toMatchObject({ name: "Rice", qty: 1, par: 1 });
  });

  it("Enter with no name shows the error and saves nothing", () => {
    const onSave = vi.fn();
    render(<PantryItemModal onClose={() => {}} onSave={onSave} />);
    fireEvent.submit(name().closest("form")!);
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
  });

  it("Remove and Cancel never submit the form", () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(
      <PantryItemModal
        initial={{ id: "p1", name: "Rice", qty: 2, unit: "kg", par: 1, category: "Pantry" }}
        onClose={onClose}
        onSave={onSave}
        onRemove={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: /Remove Rice/ }));
    expect(onSave).not.toHaveBeenCalled();
  });
});
