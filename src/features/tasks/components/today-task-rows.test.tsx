// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";
import { UNKNOWN_HELPER } from "@/features/people/people.utils";

import type { Task } from "../task.types";
import { LaneTaskRow, TaskMark, TodayTaskRows } from "./today-task-rows";

afterEach(cleanup);

const NOW = Date.parse("2026-12-01T01:00:00Z");
const rosa: Helper = {
  ...UNKNOWN_HELPER,
  id: "h1",
  name: "Rosa Reyes",
  short: "Rosa",
  initials: "RR",
};
const lita: Helper = {
  ...UNKNOWN_HELPER,
  id: "h2",
  name: "Lita Cruz",
  short: "Lita",
  initials: "LC",
};

const task = (over: Partial<Task>): Task => ({
  id: "t",
  title: "Task",
  time: "9:00 AM",
  helperId: "h1",
  station: "House",
  status: "todo",
  ...over,
});

const rows = (tasks: Task[], props: Partial<React.ComponentProps<typeof TodayTaskRows>> = {}) =>
  render(<TodayTaskRows tasks={tasks} helpers={[rosa, lita]} nowTs={NOW} {...props} />);

describe("TodayTaskRows", () => {
  it("lists tasks in time order, with time, title and the four chips", () => {
    rows([
      task({ id: "d", title: "Fetch Ana", time: "4:00 PM", status: "todo" }),
      task({ id: "a", title: "Breakfast", time: "7:00 AM", status: "done" }),
      task({ id: "c", title: "Water the plants", time: "11:00 AM", status: "in_progress" }),
      task({ id: "b", title: "Laundry", time: "9:00 AM", status: "blocked" }),
    ]);
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual([
      "7:00 AMBreakfastDone",
      "9:00 AMLaundryOn hold",
      "11:00 AMWater the plantsIn progress",
      "4:00 PMFetch AnaTo do",
    ]);
  });

  it("an empty day says so and draws no rows", () => {
    rows([]);
    expect(screen.getByText("No tasks today.")).toBeTruthy();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });

  it("one task, with no member avatar when the household is one member", () => {
    rows([task({ title: "Laundry" })]);
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText("Rosa")).toBeNull();
  });

  it("with several members, names whose task it is, and keeps an unassigned task aligned", () => {
    rows(
      [
        task({ id: "a", title: "Laundry", helperId: "h1", time: "9:00 AM" }),
        task({ id: "b", title: "Mop", helperId: "h2", time: "10:00 AM" }),
        task({ id: "c", title: "Windows", helperId: null, time: "11:00 AM" }),
      ],
      { showMembers: true },
    );
    const [a, b, c] = screen.getAllByRole("listitem");
    expect(within(a).getByText("Rosa")).toBeTruthy();
    expect(within(a).getByText("RR")).toBeTruthy();
    expect(within(b).getByText("Lita")).toBeTruthy();
    expect(within(c).getByText("Unassigned")).toBeTruthy();
  });

  it("a task with no time keeps its title and chip", () => {
    rows([task({ title: "Sweep", time: "" })]);
    const li = screen.getByRole("listitem");
    expect(li.textContent).toBe("SweepTo do");
  });

  it("long and CJK titles stay whole", () => {
    const long = "Wash and fold every towel in the house ".repeat(12).trim();
    const cjk = "洗衣服和打扫厨房".repeat(30);
    rows([task({ id: "a", title: long }), task({ id: "b", title: cjk, time: "10:00 AM" })]);
    expect(screen.getByText(long)).toBeTruthy();
    expect(screen.getByText(cjk)).toBeTruthy();
  });

  it("tapping a row opens that task; a double tap opens it twice and never another", () => {
    const onOpenTask = vi.fn();
    const mop = task({ id: "b", title: "Mop", time: "10:00 AM" });
    rows([task({ id: "a", title: "Laundry" }), mop], { onOpenTask });
    const row = screen.getByRole("button", { name: /Mop/ });
    fireEvent.click(row);
    fireEvent.click(row);
    expect(onOpenTask).toHaveBeenCalledTimes(2);
    expect(onOpenTask).toHaveBeenNthCalledWith(1, mop);
    expect(onOpenTask).toHaveBeenNthCalledWith(2, mop);
  });

  it("the check is a status mark, not a button: one button per row, none without a handler", () => {
    const { unmount } = rows([task({ id: "a" }), task({ id: "b", time: "10:00 AM" })], {
      onOpenTask: vi.fn(),
    });
    expect(screen.getAllByRole("button")).toHaveLength(2);
    unmount();
    rows([task({ id: "a" })]);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("a done task is struck through; the others are not", () => {
    rows([
      task({ id: "a", title: "Breakfast", status: "done", time: "7:00 AM" }),
      task({ id: "b", title: "Laundry" }),
    ]);
    expect(screen.getByText("Breakfast").className).toContain("line-through");
    expect(screen.getByText("Laundry").className).not.toContain("line-through");
  });

  it("does not reorder or mutate the list it is given", () => {
    const input = [task({ id: "b", time: "4:00 PM" }), task({ id: "a", time: "7:00 AM" })];
    rows(input);
    expect(input.map((t) => t.id)).toEqual(["b", "a"]);
  });
});

describe("LaneTaskRow (a row inside a member's card)", () => {
  const row = (t: Task, extra: Partial<React.ComponentProps<typeof LaneTaskRow>> = {}) =>
    render(<LaneTaskRow task={t} when={t.time} {...extra} />);

  it("says In progress only for a task in progress; to do and done carry no chip", () => {
    const a = row(task({ status: "in_progress" }));
    expect(screen.getByText("In progress", { selector: "span[data-status]" })).toBeTruthy();
    a.unmount();
    const b = row(task({ status: "todo" }));
    expect(b.container.querySelector("[data-status]")).toBeNull();
    b.unmount();
    const c = row(task({ status: "done" }));
    expect(c.container.querySelector("[data-status]")).toBeNull();
  });

  it("a done title is struck through and the mark says Done to a screen reader", () => {
    row(task({ title: "Breakfast", status: "done" }));
    expect(screen.getByText("Breakfast").className).toContain("line-through");
    expect(screen.getByText("Done")).toBeTruthy();
  });

  it("a blocked task says On hold; a late one says Late; a late blocked one says only On hold", () => {
    const a = row(task({ status: "blocked" }), { late: true });
    expect(a.container.querySelectorAll("[data-status]")).toHaveLength(1);
    expect(a.container.querySelector("[data-status]")?.textContent).toBe("On hold");
    expect(screen.queryByText("Late")).toBeNull();
    a.unmount();
    row(task({ status: "todo" }), { late: true });
    expect(screen.getByText("Late")).toBeTruthy();
  });

  it("opens on tap, once per tap, and is plain without a handler", () => {
    const onOpen = vi.fn();
    const a = row(task({ title: "Mop" }), { onOpen });
    fireEvent.click(screen.getByRole("button", { name: /Mop/ }));
    fireEvent.click(screen.getByRole("button", { name: /Mop/ }));
    expect(onOpen).toHaveBeenCalledTimes(2);
    a.unmount();
    row(task({ title: "Mop" }));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("puts a carried-over day over the time and keeps a CJK title whole", () => {
    const cjk = "洗衣服和打扫厨房".repeat(20);
    row(task({ title: cjk, time: "7:30 PM" }), { when: "Thu 7:30 PM" });
    expect(screen.getByText("Thu")).toBeTruthy();
    expect(screen.getByText("7:30 PM")).toBeTruthy();
    expect(screen.getByText(cjk)).toBeTruthy();
  });
});

describe("TaskMark", () => {
  it.each([
    ["todo", "To do"],
    ["in_progress", "In progress"],
    ["done", "Done"],
    ["blocked", "On hold"],
  ] as const)("%s is written out for screen readers", (status, word) => {
    render(<TaskMark status={status} />);
    expect(screen.getByText(word)).toBeTruthy();
  });
});
