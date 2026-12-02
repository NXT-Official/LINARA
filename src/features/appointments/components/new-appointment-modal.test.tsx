// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NewAppointmentModal } from "./new-appointment-modal";

afterEach(cleanup);

describe("NewAppointmentModal with nobody active", () => {
  it("offers Unassigned for a prep task and hands it over with an empty assignee", () => {
    const onAdd = vi.fn();
    render(
      <NewAppointmentModal
        activeHelpers={[]}
        onClose={vi.fn()}
        onAdd={onAdd}
        defaultDate="2026-12-05"
      />,
    );
    const select = screen.getByRole("combobox", { name: "Assign to" }) as HTMLSelectElement;
    expect(select.selectedOptions[0].textContent).toBe("Unassigned (decide later)");
    fireEvent.change(screen.getByPlaceholderText(/sir/i), { target: { value: "Flight" } });
    fireEvent.change(screen.getByPlaceholderText(/prep task title/i), {
      target: { value: "Pack bags" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save appointment" }));
    expect(onAdd).toHaveBeenCalledTimes(1);
    // "" is turned into null for the server in prepsToRpc (appointment.actions.test.ts).
    expect(onAdd.mock.calls[0][1][0]).toMatchObject({ title: "Pack bags", helperId: "" });
  });
});

describe("NewAppointmentModal is a real form", () => {
  it("Enter in the title saves once, even on a repeated Enter, and the save button submits", () => {
    let release: () => void = () => {};
    const onAdd = vi.fn(() => new Promise<void>((r) => (release = r)));
    render(
      <NewAppointmentModal
        activeHelpers={[]}
        onClose={vi.fn()}
        onAdd={onAdd}
        defaultDate="2026-12-05"
      />,
    );
    const title = screen.getByPlaceholderText(/sir/i);
    fireEvent.change(title, { target: { value: "Flight" } });
    const form = title.closest("form")!;
    expect(form).not.toBeNull();
    expect(
      (screen.getByRole("button", { name: "Save appointment" }) as HTMLButtonElement).type,
    ).toBe("submit");
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(onAdd).toHaveBeenCalledTimes(1);
    release();
  });

  it("Enter with no title saves nothing, and Add prep does not submit the form", () => {
    const onAdd = vi.fn();
    render(
      <NewAppointmentModal
        activeHelpers={[]}
        onClose={vi.fn()}
        onAdd={onAdd}
        defaultDate="2026-12-05"
      />,
    );
    const form = screen.getByPlaceholderText(/sir/i).closest("form")!;
    fireEvent.submit(form);
    fireEvent.click(screen.getByRole("button", { name: /Add prep/ }));
    expect(onAdd).not.toHaveBeenCalled();
  });
});
