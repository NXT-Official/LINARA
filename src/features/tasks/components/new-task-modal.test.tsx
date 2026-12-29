// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";
import { UNKNOWN_HELPER } from "@/features/people/people.utils";
import { LIMITS } from "@/lib/input-rules";
import { householdNow, toISODate } from "@/lib/time";

import { NewTaskModal } from "./new-task-modal";

afterEach(cleanup);

const marito: Helper = { ...UNKNOWN_HELPER, id: "h1", name: "Marito Cruz", short: "Marito" };

function open(onAdd = vi.fn()) {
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
    expect(
      (screen.getByRole("button", { name: "Add to Schedule" }) as HTMLButtonElement).type,
    ).toBe("submit");
    fireEvent.submit(form);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd.mock.calls[0]![0]).toMatchObject({ title: "Mop the hall" });
  });

  it("the add button names the day's place: Today for today, Schedule once the date moves", () => {
    const todayIso = toISODate(householdNow());
    render(
      <NewTaskModal
        activeHelpers={[]}
        defaultDate={todayIso}
        onClose={vi.fn()}
        onAdd={vi.fn(async () => true)}
      />,
    );
    expect(screen.getByRole("button", { name: "Add to Today" })).toBeTruthy();
    fireEvent.change(document.querySelector('input[type="date"]')!, {
      target: { value: "2099-01-05" },
    });
    expect(screen.queryByRole("button", { name: "Add to Today" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add to Schedule" })).toBeTruthy();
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
      (b) => b.type === "submit" && b.textContent !== "Add to Schedule",
    );
    expect(loose).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onAdd).not.toHaveBeenCalled();
  });
});

// QA 2026-12-14 (E3): 2099-01-05 is a Monday. Repeating Tue and Thu from it
// made a real task on the Monday too, a day nobody picked.
describe("New task repeating on chosen days", () => {
  const repeatOn = (...days: string[]) => {
    fireEvent.change(title(), { target: { value: "Change the sheets" } });
    fireEvent.click(screen.getByRole("button", { name: "Specific days" }));
    for (const d of days) fireEvent.click(screen.getByRole("button", { name: d }));
  };
  const submit = () => fireEvent.submit(title().closest("form")!);

  it("starts on the first chosen day when the date isn't one of them, and says so", () => {
    const { onAdd } = open();
    repeatOn("Tue", "Thu");
    expect(screen.getByText(/The first one will be on Tue, Jan 6/)).toBeTruthy();
    submit();
    expect(onAdd.mock.calls[0]![0]).toMatchObject({
      recurrence: ["Tue", "Thu"],
      scheduledDate: "2099-01-06",
    });
  });

  it("wraps into the next week", () => {
    const { onAdd } = open();
    repeatOn("Sun");
    submit();
    expect(onAdd.mock.calls[0]![0]).toMatchObject({ scheduledDate: "2099-01-11" });
  });

  it("keeps the date, and says nothing, when it is a chosen day", () => {
    const { onAdd } = open();
    repeatOn("Mon", "Thu");
    expect(screen.queryByText(/The first one will be on/)).toBeNull();
    submit();
    expect(onAdd.mock.calls[0]![0]).toMatchObject({ scheduledDate: "2099-01-05" });
  });

  it("asks for a day instead of quietly saving a task that never repeats", () => {
    const { onAdd } = open();
    repeatOn();
    submit();
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByText("Pick a day.")).toBeTruthy();
  });
});

// QA 2026-12-14 (A6): a long title said only "wasn't saved", closed the form
// and lost everything typed.
describe("New task that can't be saved", () => {
  const submit = () => fireEvent.submit(title().closest("form")!);

  it("names the limit for a title that is too long, and sends nothing", () => {
    const { onAdd } = open();
    fireEvent.change(title(), { target: { value: "x".repeat(LIMITS.title + 1) } });
    submit();
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByText(/The title is too long \(120 characters at most\)/)).toBeTruthy();
  });

  it("takes a title at the limit, counted as the server counts (emoji are one, spaces trimmed)", () => {
    const { onAdd } = open();
    fireEvent.change(title(), { target: { value: "  " + "🧺".repeat(LIMITS.title) + "  " } });
    submit();
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("names the limit for a note that is too long", () => {
    const { onAdd } = open();
    fireEvent.change(title(), { target: { value: "Mop" } });
    fireEvent.change(screen.getByPlaceholderText(/warm water/i), {
      target: { value: "n".repeat(LIMITS.note + 1) },
    });
    submit();
    expect(onAdd).not.toHaveBeenCalled();
    expect(screen.getByText(/The note is too long \(500 characters at most\)/)).toBeTruthy();
  });

  it("keeps what was typed and says why when the save fails, then saves on a second try", async () => {
    const { onAdd } = open(vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true));
    fireEvent.change(title(), { target: { value: "Mop the hall" } });
    await act(async () => submit());
    expect(title().value).toBe("Mop the hall");
    expect(screen.getByText("The new task wasn't saved.")).toBeTruthy();
    await act(async () => submit());
    expect(onAdd).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("The new task wasn't saved.")).toBeNull();
  });

  it("a double tap sends one task", async () => {
    let done: (ok: boolean) => void = () => {};
    const { onAdd } = open(vi.fn(() => new Promise<boolean>((r) => (done = r))));
    fireEvent.change(title(), { target: { value: "Mop the hall" } });
    submit();
    submit();
    expect(onAdd).toHaveBeenCalledTimes(1);
    await act(async () => done(true));
  });
});
