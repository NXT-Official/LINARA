// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";
import { UNKNOWN_HELPER } from "@/features/people/people.utils";

import type { Routine } from "../task.types";
import { RoutineRow } from "./routine-row";
import { RoutinesView } from "./routines-view";

// The server functions talk to Supabase; not what is tested here.
vi.mock("../task.actions", () => ({ generateSopFn: vi.fn(), insertHouseSopFn: vi.fn() }));

afterEach(cleanup);

const rosa: Helper = { ...UNKNOWN_HELPER, id: "h1", name: "Rosa Reyes", short: "Rosa" };

const routine = (over: Partial<Routine> = {}): Routine => ({
  id: "r1",
  title: "Water the plants",
  helperId: "h1",
  station: "House",
  time: "11:00 AM",
  recurrence: "daily",
  ...over,
});

const view = (
  routines: Routine[],
  props: Partial<React.ComponentProps<typeof RoutinesView>> = {},
) =>
  render(
    <RoutinesView
      routines={routines}
      token="tok"
      activeHelpers={[rosa]}
      onAdd={vi.fn()}
      onRemove={vi.fn()}
      {...props}
    />,
  );

describe("RoutineRow", () => {
  it("shows the pattern and time, the title and the member, without a check or chip, when it has no status", () => {
    render(
      <RoutineRow
        routine={routine()}
        onRemove={vi.fn()}
        member={{ id: "h1", initials: "R", name: "Rosa" }}
      />,
    );
    expect(screen.getByText("Water the plants")).toBeTruthy();
    expect(screen.getByText("Every day - 11:00 AM")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Rosa" })).toBeTruthy();
    expect(screen.queryByText("To do")).toBeNull();
  });

  it("names the weekdays of a weekly routine and shows Unassigned without a member", () => {
    render(
      <RoutineRow
        routine={routine({ recurrence: ["Fri"], time: "9:00 AM" })}
        onRemove={vi.fn()}
        member={null}
      />,
    );
    expect(screen.getByText("Fridays - 9:00 AM")).toBeTruthy();
    expect(screen.getByText("Unassigned")).toBeTruthy();
  });

  it.each([
    [["Fri", "Mon", "Wed"], "Mon, Wed, Fri - 9:00 AM"],
    [["Sun"], "Sundays - 9:00 AM"],
    [["Mon", "Tue", "Wed", "Thu", "Fri"], "Weekdays - 9:00 AM"],
    [["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], "Every day - 9:00 AM"],
  ] as const)("reads %j as %s, in week order", (recurrence, text) => {
    render(
      <RoutineRow
        routine={routine({ recurrence: [...recurrence], time: "9:00 AM" })}
        onRemove={vi.fn()}
        member={null}
      />,
    );
    expect(screen.getByText(text)).toBeTruthy();
  });

  it.each([
    ["todo", "To do", "todo"],
    ["in_progress", "In progress", "onit"],
    ["done", "Done", "done"],
    ["blocked", "On hold", "onhold"],
    ["cancelled", "Cancelled", "todo"],
  ] as const)("maps %s to the %s chip", (status, label, chip) => {
    render(<RoutineRow routine={routine()} onRemove={vi.fn()} status={status} />);
    expect(screen.getByText(label).getAttribute("data-status")).toBe(chip);
  });

  it("has a tappable check only when the caller allows it, and ignores a double tap safely", () => {
    const onToggle = vi.fn();
    render(<RoutineRow routine={routine()} onRemove={vi.fn()} status="todo" onToggle={onToggle} />);
    const check = screen.getByRole("button", { name: "Water the plants" });
    expect(check.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(check);
    fireEvent.click(check);
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it("exposes a done routine as pressed and not tappable when no handler is given", () => {
    const { rerender } = render(
      <RoutineRow routine={routine()} onRemove={vi.fn()} status="done" onToggle={vi.fn()} />,
    );
    expect(
      screen.getByRole("button", { name: "Water the plants" }).getAttribute("aria-pressed"),
    ).toBe("true");
    rerender(<RoutineRow routine={routine()} onRemove={vi.fn()} status="done" />);
    expect(screen.queryByRole("button", { name: "Water the plants" })).toBeNull();
  });

  it("only stops repeating after the confirm, and Keep backs out", () => {
    const onRemove = vi.fn();
    render(<RoutineRow routine={routine()} onRemove={onRemove} />);
    const row = () => screen.getByRole("button", { name: "Stop repeating Water the plants" });
    fireEvent.click(row());
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(row());
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("keeps a very long CJK title and a house note readable", () => {
    const title = "给阳台上所有的植物浇水，然后擦干净窗台".repeat(8);
    render(
      <RoutineRow routine={routine({ title, note: "ゆっくり、根元に" })} onRemove={vi.fn()} />,
    );
    expect(screen.getByText(title)).toBeTruthy();
    expect(screen.getByText(/ゆっくり、根元に/)).toBeTruthy();
  });
});

describe("RoutinesView", () => {
  it("draws its title with the help bubble, the groups and the floating Add new", () => {
    view([routine()]);
    expect(screen.getByRole("heading", { name: "Routines" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "About Routines" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add new" })).toBeTruthy();
  });

  it("groups by how it repeats: Daily first, then Weekly, none when empty", () => {
    view([
      routine({ id: "w", title: "Change bedsheets", recurrence: ["Fri"] }),
      routine({ id: "d", title: "Sweep" }),
    ]);
    const daily = screen.getByRole("region", { name: "Daily" });
    const weekly = screen.getByRole("region", { name: "Weekly" });
    expect(within(daily).getByText("Sweep")).toBeTruthy();
    expect(within(weekly).getByText("Change bedsheets")).toBeTruthy();
    expect(within(daily).queryByText("Change bedsheets")).toBeNull();
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual([
      "Daily",
      "Weekly",
    ]);
  });

  it("renders only the rows and an add button with bare, no heading or floating button", () => {
    view([routine()], { bare: true });
    expect(screen.queryByRole("heading", { name: "Routines" })).toBeNull();
    expect(screen.getByText("Water the plants")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add new" })).toBeNull();
    expect(screen.getByRole("button", { name: "New routine" })).toBeTruthy();
  });

  it("shows the empty state with the accent heading and opens the new routine form", () => {
    view([]);
    expect(screen.getByRole("heading", { name: "No routine tasks yet" })).toBeTruthy();
    expect(screen.getByText("routine tasks").className).toContain("text-accent-word");
    expect(screen.getByText(/Add repeating tasks like changing the bedsheets/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add new" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New routine" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("opens the new routine form from the floating button", () => {
    view([routine()]);
    fireEvent.click(screen.getByRole("button", { name: "Add new" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("shows a routine whose helper has left, or nobody's, as Unassigned", () => {
    view([routine({ helperId: "gone" }), routine({ id: "r2", helperId: null, title: "Sweep" })]);
    expect(screen.getAllByText("Unassigned")).toHaveLength(2);
    expect(screen.queryByRole("img", { name: "Rosa" })).toBeNull();
  });

  it("shows the member's avatar for an active helper", () => {
    view([routine()]);
    expect(screen.getByRole("img", { name: "Rosa" })).toBeTruthy();
  });

  it("passes today's status and the toggle through to the rows", () => {
    const onToggle = vi.fn();
    view([routine()], { statusFor: () => "done", onToggle });
    fireEvent.click(screen.getByRole("button", { name: "Water the plants" }));
    expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ id: "r1" }));
    expect(screen.getByText("Done")).toBeTruthy();
  });

  it("removes a routine only through the confirm, once, even on a double tap of Stop", () => {
    const onRemove = vi.fn();
    view([routine()], { onRemove });
    fireEvent.click(screen.getByRole("button", { name: "Stop repeating Water the plants" }));
    expect(onRemove).not.toHaveBeenCalled();
    const stop = screen.getByRole("button", { name: "Stop" });
    fireEvent.click(stop);
    fireEvent.click(stop);
    expect(onRemove).toHaveBeenCalledWith("r1");
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});

describe("New routine dialog with nobody to assign", () => {
  it("says why Save is disabled when there are no active members", () => {
    view([], { activeHelpers: [] });
    fireEvent.click(screen.getByRole("button", { name: "New routine" }));
    fireEvent.change(screen.getByPlaceholderText(/water the plants/i), {
      target: { value: "Mop the floors" },
    });
    const save = screen.getByRole("button", { name: "Save routine" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("note").textContent).toMatch(/needs an active member/);
    expect(screen.getByRole("note").textContent).toMatch(/People/);
  });

  it("shows no such line, and Save works, once a member is active", () => {
    const onAdd = vi.fn();
    view([], { onAdd });
    fireEvent.click(screen.getByRole("button", { name: "New routine" }));
    fireEvent.change(screen.getByPlaceholderText(/water the plants/i), {
      target: { value: "Mop the floors" },
    });
    expect(screen.queryByRole("note")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save routine" }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });
});

describe("RoutinesView groups", () => {
  it("lists Monday to Friday under Daily and a single weekday under Weekly", () => {
    view([
      routine({ id: "a", title: "School run", recurrence: ["Mon", "Tue", "Wed", "Thu", "Fri"] }),
      routine({ id: "b", title: "Wash the car", recurrence: ["Sat"] }),
    ]);
    const daily = screen.getByRole("region", { name: "Daily" });
    const weekly = screen.getByRole("region", { name: "Weekly" });
    expect(within(daily).getByText("School run")).toBeTruthy();
    expect(within(daily).queryByText("Wash the car")).toBeNull();
    expect(within(weekly).getByText("Wash the car")).toBeTruthy();
  });
});
