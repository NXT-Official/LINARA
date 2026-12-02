// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";
import { UNKNOWN_HELPER } from "@/features/people/people.utils";

import { NewTaskModal } from "./new-task-modal";

afterEach(cleanup);

const marito: Helper = { ...UNKNOWN_HELPER, id: "h1", name: "Marito Cruz", short: "Marito" };

function open() {
  const onAdd = vi.fn();
  const onClose = vi.fn();
  render(
    <NewTaskModal
      activeHelpers={[marito]}
      isRemote={false}
      defaultDate="2099-01-05"
      scheduleFor={() => undefined}
      timeOff={[]}
      onClose={onClose}
      onAdd={onAdd}
    />,
  );
  return { onAdd, onClose };
}
const title = () => screen.getByPlaceholderText(/fold laundry/i) as HTMLInputElement;

describe("New task is a real form", () => {
  it("Enter in the title adds the task (a submit), and the add button is the submit button", () => {
    const { onAdd } = open();
    fireEvent.change(title(), { target: { value: "Mop the hall" } });
    const form = title().closest("form")!;
    expect(form).not.toBeNull();
    expect((screen.getByRole("button", { name: "Add to Today" }) as HTMLButtonElement).type).toBe(
      "submit",
    );
    fireEvent.submit(form);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd.mock.calls[0]![0]).toMatchObject({ title: "Mop the hall" });
  });

  it("Enter with no title shows the message and adds nothing", () => {
    const { onAdd } = open();
    fireEvent.submit(title().closest("form")!);
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
  });

  it("no other button in the form submits it (Cancel, repeat options)", () => {
    const { onAdd, onClose } = open();
    fireEvent.change(title(), { target: { value: "Mop the hall" } });
    const form = title().closest("form")!;
    const loose = Array.from(form.querySelectorAll("button")).filter(
      (b) => b.type === "submit" && b.textContent !== "Add to Today",
    );
    expect(loose).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onAdd).not.toHaveBeenCalled();
  });
});
