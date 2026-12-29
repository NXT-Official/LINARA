// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";
import { UNKNOWN_HELPER } from "@/features/people/people.utils";
import type { HelperSchedule } from "@/features/shifts/shift.types";
import { mockMatchMedia } from "@/test/match-media";
import { setHouseholdTimeZone } from "@/lib/time";

import type { Task } from "../task.types";
import { TaskPlanner } from "./task-planner";

// Hours and shifts are hidden (lib/shift-section.ts). ON here keeps their rules
// tested for the day they come back; shift-section.test.tsx covers OFF.
vi.mock("@/lib/shift-section", () => ({ SHIFT_SECTION_ENABLED: true }));

// The planner reads through usePlan here; the real server functions never load.
vi.mock("../task.actions", () => ({ listTicketsBetweenFn: vi.fn(), searchTicketsFn: vi.fn() }));

// Rest days show only while HR does (lib/hr-section.ts). ON here keeps that
// behaviour tested for the day it comes back; the "HR hidden" tests turn it off.
const hr = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/hr-section", async (original) => ({
  ...(await original<typeof import("@/lib/hr-section")>()),
  get HR_SECTION_ENABLED() {
    return hr.on;
  },
}));
afterEach(() => {
  hr.on = true;
});

const rosa: Helper = { ...UNKNOWN_HELPER, id: "h1", name: "Rosa Dela Cruz", short: "Rosa" };
const lita: Helper = { ...UNKNOWN_HELPER, id: "h2", name: "Lita Santos", short: "Lita" };
// Rosa rests on Sundays (0), 8 AM to 5 PM.
const schedule: HelperSchedule = { shiftStart: "08:00", shiftEnd: "17:00", weeklyRestDay: 0 };

const task = (over: Partial<Task>): Task => ({
  id: "t",
  title: "Task",
  time: "8:00 AM",
  helperId: "h1",
  station: "House",
  status: "todo",
  ...over,
});

// Thursday Oct 1 2026, 9 AM in Manila.
const NOW = Date.parse("2026-10-01T01:00:00Z");
const laundry = task({
  id: "laundry",
  title: "Hang the laundry",
  scheduledStart: "2026-10-01T00:00:00.000Z",
});
const windows = task({
  id: "windows",
  title: "Wash the windows",
  status: "done",
  time: "10:00 AM",
  scheduledStart: "2026-09-29T02:00:00.000Z",
});

const dt = () => ({ setData: () => {}, effectAllowed: "", dropEffect: "" });

function renderPlanner(over: Partial<Parameters<typeof TaskPlanner>[0]> = {}) {
  const onMove = vi.fn(async () => true);
  const onAddOn = vi.fn();
  const moveLocally = vi.fn();
  render(
    <TaskPlanner
      token="token"
      nowTs={NOW}
      boardTasks={[]}
      helpers={[rosa]}
      activeHelpers={[rosa]}
      appointments={[{ id: "a1", title: "Dentist", date: "2026-10-02", time: "3:00 PM" }]}
      scheduleFor={() => schedule}
      onAddOn={onAddOn}
      onOpenTask={() => {}}
      onMove={onMove}
      usePlan={() => ({ tasks: [laundry, windows], moveLocally, reload: () => {} })}
      {...over}
    />,
  );
  return { onMove, onAddOn, moveLocally };
}

const day = (name: RegExp) => screen.getByRole("region", { name });
const hiddenClass = /(^|\s)hidden(\s|$)/;
const openFilters = () => fireEvent.click(screen.getByRole("button", { name: /^Filter/ }));
const closeFilters = () => fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);

beforeEach(() => {
  setHouseholdTimeZone("Asia/Manila");
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  setHouseholdTimeZone(null);
});

describe("TaskPlanner, week", () => {
  it("lays each task on its own day", () => {
    renderPlanner();
    expect(screen.getByText("Sep 28 – Oct 4")).toBeTruthy();
    expect(within(day(/^Thu 1, today$/)).getByText("Hang the laundry")).toBeTruthy();
    expect(within(day(/^Tue 29$/)).getByText("Wash the windows")).toBeTruthy();
    expect(within(day(/^Fri 2$/)).getByText("Dentist")).toBeTruthy();
    expect(within(day(/^Sun 4$/)).getByText("Rosa off")).toBeTruthy();
  });

  it("moves a dragged task to the day it's dropped on, keeping its time", async () => {
    const { onMove, moveLocally } = renderPlanner();
    const row = within(day(/^Thu 1/))
      .getByText("Hang the laundry")
      .closest("li")!;
    fireEvent.dragStart(row, { dataTransfer: dt() });
    fireEvent.dragOver(day(/^Sat 3$/), { dataTransfer: dt() });
    await act(async () => {
      fireEvent.drop(day(/^Sat 3$/), { dataTransfer: dt() });
    });
    // 8:00 AM Saturday in Manila.
    expect(moveLocally).toHaveBeenCalledWith("laundry", "2026-10-03T00:00:00.000Z", undefined);
    expect(onMove).toHaveBeenCalledWith(laundry, "2026-10-03T00:00:00.000Z", "h1");
  });

  it("won't take a task into a day that has passed", async () => {
    const { onMove } = renderPlanner();
    const row = within(day(/^Thu 1/))
      .getByText("Hang the laundry")
      .closest("li")!;
    fireEvent.dragStart(row, { dataTransfer: dt() });
    await act(async () => {
      fireEvent.drop(day(/^Wed 30$/), { dataTransfer: dt() });
    });
    expect(onMove).not.toHaveBeenCalled();
  });

  it("doesn't let finished work be dragged", () => {
    renderPlanner();
    const done = within(day(/^Tue 29$/))
      .getByText("Wash the windows")
      .closest("li")!;
    expect(done.getAttribute("draggable")).toBe("false");
  });

  it("keeps a cancelled task on its day, struck through, saying who, and not draggable", () => {
    const curtains = task({
      id: "curtains",
      title: "Iron the curtains",
      status: "cancelled",
      cancelledBy: "Ben",
      scheduledStart: "2026-10-02T00:00:00.000Z",
    });
    renderPlanner({
      usePlan: () => ({ tasks: [laundry, curtains], moveLocally: vi.fn(), reload: () => {} }),
    });
    const fri = within(day(/^Fri 2$/));
    const title = fri.getByText("Iron the curtains");
    expect(title.className).toContain("line-through");
    expect(fri.getByText("Cancelled")).toBeTruthy();
    expect(fri.getByText("By Ben")).toBeTruthy();
    expect(title.closest("li")!.getAttribute("draggable")).toBe("false");
  });

  it("adds on today and later days only", () => {
    const { onAddOn } = renderPlanner();
    expect(within(day(/^Wed 30$/)).queryByRole("button", { name: /add a task/i })).toBeNull();
    fireEvent.click(within(day(/^Fri 2$/)).getByRole("button", { name: "Add a task on Fri 2" }));
    expect(onAddOn).toHaveBeenCalledWith("2026-10-02");
  });

  it("is look-only without onMove and onOpenTask (remote view)", () => {
    renderPlanner({ onMove: undefined, onOpenTask: undefined });
    const row = within(day(/^Thu 1/))
      .getByText("Hang the laundry")
      .closest("li")!;
    expect(row.getAttribute("draggable")).toBe("false");
    expect(within(row).queryByRole("button")).toBeNull();
  });

  it("filters to one person", () => {
    renderPlanner({
      usePlan: () => ({
        tasks: [
          laundry,
          task({
            id: "u",
            title: "Fix the gate",
            helperId: null,
            scheduledStart: laundry.scheduledStart,
          }),
        ],
        moveLocally: () => {},
        reload: () => {},
      }),
    });
    openFilters();
    fireEvent.change(screen.getByLabelText("Whose tasks"), { target: { value: "unassigned" } });
    closeFilters();
    expect(screen.queryByText("Hang the laundry")).toBeNull();
    expect(screen.getByText("Fix the gate")).toBeTruthy();
  });
});

describe("TaskPlanner, top rows", () => {
  it("shows the range, arrows and an accent Today button, and steps a week at a time", () => {
    renderPlanner();
    expect(screen.getByText("Sep 28 – Oct 4")).toBeTruthy();
    expect(
      within(screen.getByRole("button", { name: "Today" })).getByText("Today").className,
    ).toContain("text-accent-word");
    expect(screen.getByRole("button", { name: "Today" }).hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(screen.getByText("Oct 5 – 11")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Today" }).hasAttribute("disabled")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByText("Sep 28 – Oct 4")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous week" }));
    expect(screen.getByText("Sep 14 – 20")).toBeTruthy();
  });

  it("follows a day from the link across a month and year boundary", () => {
    renderPlanner({ initialDay: "2027-01-01" });
    expect(screen.getByText("Dec 28 – Jan 3")).toBeTruthy();
  });

  it("offers Week, Members, List and Month, Week first and chosen", () => {
    renderPlanner();
    const group = screen.getByRole("radiogroup", { name: "Plan view" });
    expect(
      within(group)
        .getAllByRole("radio")
        .map((b) => b.textContent),
    ).toEqual(["Week", "Members", "List", "Month"]);
    expect(within(group).getByRole("radio", { name: "Week" }).getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("draws no week strip", () => {
    renderPlanner();
    expect(screen.queryByRole("button", { name: /^Mon28$/ })).toBeNull();
  });

  it("keeps search and status behind the filter button, and flags one that applies", () => {
    renderPlanner();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Filter · on" })).toBeNull();
    openFilters();
    expect(screen.getByRole("dialog", { name: "Filter" })).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "Search tasks on every date" })).toBeTruthy();
    expect(screen.getByLabelText("Whose tasks")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    closeFilters();
    expect(screen.getByRole("button", { name: "Filter · on" })).toBeTruthy();
  });

  it("leaves the picker out when nobody can be picked", () => {
    renderPlanner({ helpers: [], activeHelpers: [] });
    openFilters();
    expect(screen.queryByLabelText("Whose tasks")).toBeNull();
  });
});

describe("TaskPlanner, previous days", () => {
  it("hides the days before today behind a bold link, and shows them on a tap", () => {
    renderPlanner();
    const link = screen.getByRole("button", { name: "Show previous days" });
    expect(link.querySelector("strong")?.textContent).toBe("previous days");
    expect(day(/^Tue 29$/).className).toMatch(hiddenClass);
    expect(day(/^Thu 1/).className).not.toMatch(hiddenClass);
    fireEvent.click(link);
    expect(day(/^Tue 29$/).className).not.toMatch(hiddenClass);
    expect(screen.queryByRole("button", { name: /Show previous/ })).toBeNull();
  });

  it("leaves the link out on a week without today, and says previous day for one hidden day", () => {
    renderPlanner({ initialDay: "2026-09-21" });
    expect(screen.queryByRole("button", { name: /Show previous/ })).toBeNull();
    cleanup();
    // Tuesday 29: only Monday is earlier.
    renderPlanner({ nowTs: Date.parse("2026-09-29T01:00:00Z") });
    expect(screen.getByRole("button", { name: "Show previous day" })).toBeTruthy();
  });
});

describe("TaskPlanner, week cards", () => {
  it("marks today with a Today pill and a green border, others without", () => {
    renderPlanner();
    expect(within(day(/^Thu 1, today$/)).getByText("Today")).toBeTruthy();
    expect(day(/^Thu 1, today$/).className).toContain("border-header-green");
    expect(within(day(/^Fri 2$/)).queryByText("Today")).toBeNull();
    expect(day(/^Fri 2$/).className).not.toContain("border-header-green");
  });

  it("says Nothing planned on an empty day and keeps its add button", () => {
    renderPlanner();
    const sat = within(day(/^Sat 3$/));
    expect(sat.getByText("Nothing planned")).toBeTruthy();
    expect(sat.getByRole("button", { name: "Add a task on Sat 3" })).toBeTruthy();
  });

  it("draws an event with its prep line and an Event chip, and a repeat mark on a routine task", () => {
    renderPlanner({
      usePlan: () => ({
        tasks: [
          task({
            id: "prep",
            title: "Pack the bag",
            appointmentId: "a1",
            appointmentTitle: "Dentist",
            scheduledStart: "2026-10-01T00:00:00.000Z",
          }),
          task({
            id: "r",
            title: "Sweep",
            routineId: "r1",
            scheduledStart: "2026-10-03T00:00:00.000Z",
          }),
        ],
        moveLocally: () => {},
        reload: () => {},
      }),
    });
    const fri = within(day(/^Fri 2$/));
    expect(fri.getByText("Dentist")).toBeTruthy();
    expect(fri.getByText("Prep: Pack the bag")).toBeTruthy();
    expect(fri.getByText("Event")).toBeTruthy();
    expect(within(day(/^Sat 3$/)).getByRole("img", { name: "Repeats" })).toBeTruthy();
    expect(within(day(/^Fri 2$/)).queryByRole("img", { name: "Repeats" })).toBeNull();
  });

  it("shows a dashed Unassigned pill for a task nobody has, and an avatar otherwise", () => {
    renderPlanner({
      usePlan: () => ({
        tasks: [
          laundry,
          task({
            id: "u",
            title: "Fix the gate",
            helperId: null,
            scheduledStart: laundry.scheduledStart,
          }),
        ],
        moveLocally: () => {},
        reload: () => {},
      }),
    });
    const thu = within(day(/^Thu 1/));
    expect(thu.getByText("Unassigned")).toBeTruthy();
    expect(thu.getByRole("img", { name: "Rosa" })).toBeTruthy();
  });

  it("keeps a very long and a CJK title on the card", () => {
    const title = "给阳台上所有的植物浇水，然后擦干净窗台".repeat(10);
    renderPlanner({
      usePlan: () => ({
        tasks: [{ ...laundry, title }],
        moveLocally: () => {},
        reload: () => {},
      }),
    });
    expect(within(day(/^Thu 1/)).getByText(title)).toBeTruthy();
  });
});

describe("TaskPlanner, month", () => {
  it("shows the month, the legend, and the chosen day's rows under the grid", () => {
    renderPlanner();
    fireEvent.click(screen.getByRole("radio", { name: "Month" }));
    expect(screen.getByText("October 2026")).toBeTruthy();
    expect(screen.getByText("Tasks")).toBeTruthy();
    expect(screen.getByText("Events")).toBeTruthy();
    // Today (Thu, Oct 1) is chosen: its heading, Today pill and task show below the grid.
    const chosen = screen.getByRole("region", { name: "Thu, Oct 1" });
    expect(within(chosen).getByText("Today")).toBeTruthy();
    expect(within(chosen).getByText("Hang the laundry")).toBeTruthy();
  });

  it("steps months, chooses a day by tap, and the week view then opens on it", () => {
    renderPlanner();
    fireEvent.click(screen.getByRole("radio", { name: "Month" }));
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByText("November 2026")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Thursday, November 12/ }));
    expect(
      screen.getByRole("button", { name: /^Thursday, November 12/ }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByRole("region", { name: "Thu, Nov 12" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Week" }));
    expect(screen.getByText("Nov 9 – 15")).toBeTruthy();
  });

  it("adds a task on the chosen day, and not on a past one", () => {
    const { onAddOn } = renderPlanner();
    fireEvent.click(screen.getByRole("radio", { name: "Month" }));
    fireEvent.click(screen.getByRole("button", { name: /^Saturday, October 3,/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add a task on Sat, Oct 3" }));
    expect(onAddOn).toHaveBeenCalledWith("2026-10-03");
    fireEvent.click(screen.getByRole("button", { name: /^Tuesday, September 29/ }));
    expect(screen.queryByRole("button", { name: /Add a task on Tue, Sep 29/ })).toBeNull();
  });
});

describe("TaskPlanner, list", () => {
  const list = (over: Partial<Parameters<typeof TaskPlanner>[0]> = {}) => {
    const out = renderPlanner(over);
    fireEvent.click(screen.getByRole("radio", { name: "List" }));
    return out;
  };
  const expand = (label: string) =>
    fireEvent.click(screen.getByRole("button", { name: `Show tasks on ${label}` }));

  it("lists the same week a day at a time, in time order, appointments included", () => {
    const sweep = task({
      id: "sweep",
      title: "Sweep the porch",
      time: "4:00 PM",
      scheduledStart: "2026-10-02T08:00:00.000Z",
    });
    const mop = task({
      id: "mop",
      title: "Mop the kitchen",
      time: "9:00 AM",
      scheduledStart: "2026-10-02T01:00:00.000Z",
    });
    list({
      usePlan: () => ({
        tasks: [laundry, windows, sweep, mop],
        moveLocally: vi.fn(),
        reload: () => {},
      }),
    });
    expect(screen.getByText("Sep 28 – Oct 4")).toBeTruthy();
    // Today starts open; the other days open on a tap.
    expect(within(day(/^Thu, Oct 1, today$/)).getByText("Hang the laundry")).toBeTruthy();
    expect(within(day(/^Tue, Sep 29$/)).queryByText("Wash the windows")).toBeNull();
    expand("Tue 29");
    expand("Fri 2");
    expect(within(day(/^Tue, Sep 29$/)).getByText("Wash the windows")).toBeTruthy();
    const friday = within(day(/^Fri, Oct 2$/))
      .getAllByRole("listitem")
      .map((li) => li.textContent ?? "");
    expect(friday.map((t) => t.match(/Mop the kitchen|Dentist|Sweep the porch/)?.[0])).toEqual([
      "Mop the kitchen",
      "Dentist",
      "Sweep the porch",
    ]);
    expect(within(day(/^Sun, Oct 4$/)).getByText("Rosa off")).toBeTruthy();
    expect(within(day(/^Tue, Sep 29$/)).getByText("1 Complete")).toBeTruthy();
    expect(within(day(/^Thu, Oct 1, today$/)).getByText("1 Planned")).toBeTruthy();
  });

  it("collapses an open day again, and a double tap ends where it started", () => {
    list();
    const hide = screen.getByRole("button", { name: "Hide tasks on Thu 1" });
    fireEvent.click(hide);
    expect(within(day(/^Thu, Oct 1/)).queryByText("Hang the laundry")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show tasks on Thu 1" }));
    expect(within(day(/^Thu, Oct 1/)).getByText("Hang the laundry")).toBeTruthy();
  });

  it("says when a day is empty and adds on today and later only", () => {
    const { onAddOn } = list();
    expect(within(day(/^Mon, Sep 28$/)).getByText("Nothing was planned")).toBeTruthy();
    expect(within(day(/^Mon, Sep 28$/)).queryByRole("button", { name: /Show tasks/ })).toBeNull();
    expect(within(day(/^Sat, Oct 3$/)).getByText("Nothing planned")).toBeTruthy();
    expect(within(day(/^Wed, Sep 30$/)).queryByRole("button", { name: /^Add a task/ })).toBeNull();
    fireEvent.click(
      within(day(/^Sat, Oct 3$/)).getByRole("button", { name: "Add a task on Sat 3" }),
    );
    expect(onAddOn).toHaveBeenCalledWith("2026-10-03");
  });

  it("opens a task, steps weeks, and isn't draggable", () => {
    const onOpenTask = vi.fn();
    list({ onOpenTask });
    const row = within(day(/^Thu, Oct 1/))
      .getByText("Hang the laundry")
      .closest("li")!;
    expect(row.getAttribute("draggable")).toBe("false");
    fireEvent.click(within(row).getByRole("button"));
    expect(onOpenTask).toHaveBeenCalledWith(laundry);
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(screen.getByText("Oct 5 – 11")).toBeTruthy();
  });

  it("is remembered as the chosen view", () => {
    list();
    cleanup();
    renderPlanner();
    expect(screen.getByRole("radio", { name: "List" }).getAttribute("aria-checked")).toBe("true");
  });
});

describe("TaskPlanner, on the plan", () => {
  it("shows a routine greyed on the later days it will spawn, not today or before", () => {
    renderPlanner({
      routines: [
        {
          id: "r1",
          title: "Water the plants",
          helperId: "h1",
          station: "House",
          time: "7:00 AM",
          recurrence: "daily",
        },
      ],
    });
    expect(within(day(/^Wed 30$/)).queryByText("Water the plants")).toBeNull();
    expect(within(day(/^Thu 1/)).queryByText("Water the plants")).toBeNull();
    expect(within(day(/^Fri 2$/)).getByText("Water the plants")).toBeTruthy();
  });

  it("skips a routine's copy on a day that already has its task", () => {
    renderPlanner({
      routines: [
        {
          id: "r1",
          title: "Water the plants",
          helperId: "h1",
          station: "House",
          time: "7:00 AM",
          recurrence: "daily",
        },
      ],
      usePlan: () => ({
        tasks: [
          task({
            id: "spawned",
            title: "Water the plants",
            routineId: "r1",
            time: "7:00 AM",
            scheduledStart: "2026-10-01T23:00:00.000Z", // Fri 7 AM in Manila
          }),
        ],
        moveLocally: () => {},
        reload: () => {},
      }),
    });
    expect(within(day(/^Fri 2$/)).getAllByText("Water the plants")).toHaveLength(1);
    expect(within(day(/^Sat 3$/)).getByText("Water the plants")).toBeTruthy();
  });

  it("links prep tasks to their appointment", () => {
    renderPlanner({
      usePlan: () => ({
        tasks: [
          task({
            id: "prep",
            title: "Pack the bag",
            appointmentId: "a1",
            appointmentTitle: "Dentist",
            scheduledStart: "2026-10-01T00:00:00.000Z",
          }),
        ],
        moveLocally: () => {},
        reload: () => {},
      }),
    });
    expect(within(day(/^Thu 1/)).getByText("For Dentist")).toBeTruthy();
    expect(within(day(/^Fri 2$/)).getByText("Prep: Pack the bag")).toBeTruthy();
  });

  it("marks a task planned outside her shift", () => {
    renderPlanner({
      usePlan: () => ({
        tasks: [
          task({
            id: "late",
            title: "Iron the shirts",
            time: "8:00 PM",
            scheduledStart: "2026-10-01T12:00:00.000Z",
          }),
        ],
        moveLocally: () => {},
        reload: () => {},
      }),
    });
    expect(within(day(/^Thu 1/)).getByText(/off shift/)).toBeTruthy();
  });
});

describe("TaskPlanner, time off", () => {
  const off = [
    {
      id: "o1",
      helperId: "h1",
      date: "2026-10-01",
      startMin: 420,
      endMin: 600,
      status: "approved" as const,
      kind: "rest_off" as const,
    },
    {
      id: "o2",
      helperId: "h1",
      date: "2026-10-02",
      startMin: 780,
      endMin: 1020,
      status: "pending" as const,
      kind: "rest_off" as const,
    },
  ];

  it("shows approved and asked-for time off on its day", () => {
    renderPlanner({ timeOff: off });
    expect(within(day(/^Thu 1/)).getByText("Rosa off 7:00 AM – 10:00 AM")).toBeTruthy();
    expect(within(day(/^Fri 2$/)).getByText("Rosa asked off 1:00 PM – 5:00 PM")).toBeTruthy();
  });

  it("marks a task inside approved time off", () => {
    renderPlanner({ timeOff: off });
    // Hang the laundry is 8:00 AM Thursday, inside 7 to 10.
    expect(within(day(/^Thu 1/)).getByText(/time off/)).toBeTruthy();
  });
});

describe("TaskPlanner, members", () => {
  const members = (over: Partial<Parameters<typeof TaskPlanner>[0]> = {}) => {
    const out = renderPlanner({ helpers: [rosa, lita], activeHelpers: [rosa, lita], ...over });
    fireEvent.click(screen.getByRole("radio", { name: "Members" }));
    return out;
  };

  it("draws a row per member with the shift under the name, and Unassigned first", () => {
    members();
    const grid = within(screen.getByRole("group", { name: "Tasks by member and day" }));
    expect(grid.getByText("Unassigned")).toBeTruthy();
    expect(grid.getByText("Nobody yet")).toBeTruthy();
    expect(grid.getByText("Rosa")).toBeTruthy();
    expect(grid.getAllByText("8 AM - 5 PM")).toHaveLength(2);
    expect(grid.getByText("Lita")).toBeTruthy();
  });

  it("counts a member's tasks on the day, and a faint plus where there are none", () => {
    members();
    expect(screen.getByRole("button", { name: "Rosa, Thu 1: 1 task" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Rosa, Tue 29: 1 task" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add task for Lita on Fri 2" })).toBeTruthy();
  });

  it("hatches a rest day as Off, and has no plus on a past day", () => {
    members();
    expect(screen.getByRole("img", { name: "Rosa, Sun 4, day off" }).textContent).toBe("Off");
    expect(screen.queryByRole("button", { name: "Add task for Lita on Wed 30" })).toBeNull();
  });

  it("hatches whole-day approved leave, but not a part-day one", () => {
    members({
      timeOff: [
        {
          id: "l1",
          helperId: "h2",
          date: "2026-10-02",
          startMin: 0,
          endMin: 1440,
          status: "approved",
          kind: "rest_off",
        },
        {
          id: "l2",
          helperId: "h2",
          date: "2026-10-03",
          startMin: 420,
          endMin: 600,
          status: "approved",
          kind: "rest_off",
        },
      ],
    });
    expect(screen.getByRole("img", { name: "Lita, Fri 2, day off" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add task for Lita on Sat 3" })).toBeTruthy();
  });

  it("adds on a member's day with that member picked", () => {
    const { onAddOn } = members();
    fireEvent.click(screen.getByRole("button", { name: "Add task for Lita on Fri 2" }));
    expect(onAddOn).toHaveBeenCalledWith("2026-10-02", "h2");
  });

  it("opens a count to see that day's tasks, and a task from there", () => {
    const onOpenTask = vi.fn();
    members({ onOpenTask });
    fireEvent.click(screen.getByRole("button", { name: "Rosa, Thu 1: 1 task" }));
    const sheet = screen.getByRole("dialog", { name: "Rosa, Thu 1" });
    fireEvent.click(within(sheet).getByRole("button", { name: /Hang the laundry/ }));
    // The task form opens once the sheet has closed.
    return vi.waitFor(() => expect(onOpenTask).toHaveBeenCalledWith(laundry));
  });

  it("adds from the opened day's sheet", () => {
    const { onAddOn } = members();
    fireEvent.click(screen.getByRole("button", { name: "Rosa, Thu 1: 1 task" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Rosa, Thu 1" })).getByRole("button", {
        name: "New task",
      }),
    );
    return vi.waitFor(() => expect(onAddOn).toHaveBeenCalledWith("2026-10-01", "h1"));
  });

  it("is look-only for adding without a handler path to the past: no plus on past days", () => {
    members();
    expect(screen.queryByRole("button", { name: /Add task for Rosa on Tue 29/ })).toBeNull();
  });
});

describe("TaskPlanner, search and filters", () => {
  // From March: outside any week the planner has loaded.
  const marchLaundry = task({
    id: "march",
    title: "Laundry for the fiesta",
    status: "done",
    scheduledStart: "2026-03-14T01:00:00.000Z",
  });

  it("narrows the week to done tasks, and drops appointments while filtered", () => {
    renderPlanner();
    openFilters();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    closeFilters();
    expect(screen.queryByText("Hang the laundry")).toBeNull();
    expect(within(day(/^Tue 29$/)).getByText("Wash the windows")).toBeTruthy();
    expect(screen.queryByText("Dentist")).toBeNull();
    openFilters();
    fireEvent.click(screen.getByRole("button", { name: "To do" }));
    closeFilters();
    expect(screen.getByText("Hang the laundry")).toBeTruthy();
    expect(screen.queryByText("Wash the windows")).toBeNull();
  });

  it("searches every date, in place of the calendar, with the person and status chosen", () => {
    const useSearch = vi.fn(({ query }: { query: string }) =>
      query.trim().length >= 2
        ? { active: true, tasks: [marchLaundry] }
        : { active: false, tasks: [] as Task[] },
    );
    const onOpenTask = vi.fn();
    renderPlanner({ useSearch, onOpenTask });
    openFilters();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search tasks on every date" }), {
      target: { value: "laundry" },
    });
    closeFilters();

    expect(useSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ query: "laundry", helper: "all", statuses: ["done"] }),
    );
    expect(screen.getByText(/1 task matches “laundry”, on any date/)).toBeTruthy();
    const march = screen.getByRole("region", { name: "Sat, Mar 14, 2026" });
    expect(screen.queryByText("Sep 28 – Oct 4")).toBeTruthy(); // the header still says where the calendar is
    expect(screen.queryByRole("region", { name: /^Thu 1, today$/ })).toBeNull();

    fireEvent.click(within(march).getByText("Laundry for the fiesta"));
    expect(onOpenTask).toHaveBeenCalledWith(marchLaundry);

    fireEvent.click(within(march).getByRole("button", { name: "Show in week" }));
    expect(screen.getByText("Mar 9 – 15")).toBeTruthy();
    openFilters();
    expect(
      (screen.getByRole("searchbox", { name: "Search tasks on every date" }) as HTMLInputElement)
        .value,
    ).toBe("");
  });

  it("says when nothing matches", () => {
    renderPlanner({ useSearch: () => ({ active: true, tasks: [] }) });
    openFilters();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search tasks on every date" }), {
      target: { value: "kalabasa" },
    });
    closeFilters();
    expect(screen.getByText("No task on any date matches “kalabasa”.")).toBeTruthy();
  });
});

describe("TaskPlanner on desktop", () => {
  const original = window.matchMedia;
  beforeEach(() => {
    mockMatchMedia(true);
  });
  afterEach(() => {
    window.matchMedia = original;
  });

  const plan = (tasks: Task[]) => () => ({ tasks, moveLocally: vi.fn(), reload: () => undefined });
  const DAY_NAME = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d+/;
  const dayRegions = () => screen.getAllByRole("region", { name: DAY_NAME });

  it("draws the seven days side by side, none hidden, with no previous-days link", () => {
    renderPlanner();
    const days = dayRegions();
    expect(days).toHaveLength(7);
    for (const d of days) expect(d.className).not.toMatch(hiddenClass);
    expect(new Set(days.map((d) => d.parentElement)).size).toBe(1);
    expect(days[0].parentElement!.className).toContain("lg:grid-cols-[repeat(7,minmax(0,1fr))]");
    expect(screen.queryByRole("button", { name: /Show previous/ })).toBeNull();
    // Each day once, never twice (no second, phone-sized copy).
    expect(screen.getAllByText("Hang the laundry")).toHaveLength(1);
  });

  it("waits in the shape of what is coming: seven columns for a week, one card for a month", () => {
    const loading = () => ({ tasks: null, moveLocally: vi.fn(), reload: () => undefined });
    renderPlanner({ usePlan: loading });
    const shapes = () => screen.getByRole("status").querySelectorAll(".shadow-soft");
    expect(shapes()).toHaveLength(7);
    expect(screen.queryByText("Nothing planned")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Month" }));
    expect(shapes()).toHaveLength(1);
  });

  it("has one place for the green Add task, and a Week/Members/List/Month switch at its natural width", () => {
    renderPlanner();
    expect(document.querySelectorAll("[data-page-actions]")).toHaveLength(1);
    const group = screen.getByRole("radiogroup", { name: "Plan view" });
    expect(group.className).toContain("inline-flex");
    expect(group.className).not.toContain("w-full");
    expect(within(group).getAllByRole("radio")).toHaveLength(4);
    expect(screen.getAllByRole("button", { name: "Today" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Next week" })).toHaveLength(1);
  });

  it("folds a past day's done and cancelled tasks into one 'N complete' tag that opens them again", () => {
    const cancelled = task({
      id: "c",
      title: "Iron the curtains",
      status: "cancelled",
      scheduledStart: "2026-09-29T03:00:00.000Z",
    });
    const todayDone = task({
      id: "td",
      title: "Cooked lunch",
      status: "done",
      scheduledStart: "2026-10-01T03:00:00.000Z",
    });
    const late = task({
      id: "l",
      title: "Still open",
      time: "11:00 AM",
      scheduledStart: "2026-09-29T03:00:00.000Z",
    });
    renderPlanner({ usePlan: plan([windows, cancelled, late, laundry, todayDone]) });
    const tue = within(day(/^Tue 29$/));
    const tag = tue.getByRole("button", { name: /2 complete/i });
    expect(tag.getAttribute("aria-expanded")).toBe("false");
    expect(tue.queryByText("Wash the windows")).toBeNull();
    expect(tue.queryByText("Iron the curtains")).toBeNull();
    // What is not settled stays on show.
    expect(tue.getByText("Still open")).toBeTruthy();
    // Today is not folded.
    expect(within(day(/^Thu 1/)).getByText("Cooked lunch")).toBeTruthy();
    expect(within(day(/^Thu 1/)).queryByRole("button", { name: /complete/i })).toBeNull();
    fireEvent.click(tag);
    expect(tag.getAttribute("aria-expanded")).toBe("true");
    expect(tue.getByText("Wash the windows")).toBeTruthy();
    expect(tue.getByText("Iron the curtains")).toBeTruthy();
    fireEvent.click(tag);
    expect(tue.queryByText("Wash the windows")).toBeNull();
  });

  it("a past day with only settled tasks says nothing planned nowhere, just the tag", () => {
    renderPlanner();
    const tue = within(day(/^Tue 29$/));
    expect(tue.getByRole("button", { name: /1 complete/i })).toBeTruthy();
    expect(tue.queryByText(/Nothing was planned/)).toBeNull();
  });

  it("a day with 15 tasks and a long unbroken title keeps every task inside its own column", () => {
    const longTitle = "Deepcleantheentireupstairsbathroomgroutbehindthetoilet".repeat(4);
    const many = Array.from({ length: 15 }, (_, i) =>
      task({
        id: `m${i}`,
        title: i === 0 ? longTitle : `Busy task ${i}`,
        time: "9:00 AM",
        helperId: i % 2 ? "h1" : null,
        scheduledStart: "2026-10-02T01:00:00.000Z",
      }),
    );
    renderPlanner({ usePlan: plan(many) });
    const fri = within(day(/^Fri 2$/));
    expect(fri.getAllByRole("listitem")).toHaveLength(15 + 1 /* the Dentist event */);
    const title = fri.getByText(longTitle);
    expect(title.className).toContain("[overflow-wrap:anywhere]");
    expect(day(/^Fri 2$/).className).toContain("min-w-0");
    // Neighbours are untouched.
    expect(within(day(/^Sat 3$/)).getByText("Nothing planned")).toBeTruthy();
  });

  it("puts the time and the Unassigned mark in one wrapping row, never one over the other", () => {
    renderPlanner({
      usePlan: plan([
        task({
          id: "u",
          title: "Fix the gate",
          helperId: null,
          scheduledStart: laundry.scheduledStart,
        }),
      ]),
    });
    const thu = within(day(/^Thu 1/));
    const chip = thu.getByRole("img", { name: "Unassigned" });
    const row = chip.parentElement!.parentElement!;
    expect(row.className).toContain("flex-wrap");
    expect(row.textContent).toContain("8:00 AM");
    for (const el of [chip, chip.parentElement!, row, thu.getByText("8:00 AM")]) {
      expect(el.className).not.toContain("absolute");
    }
  });

  it("still drags a task to another day across the columns, with the hint on show", async () => {
    const { onMove, moveLocally } = renderPlanner();
    expect(screen.getByText(/Drag a task to another day/)).toBeTruthy();
    const row = within(day(/^Thu 1/))
      .getByText("Hang the laundry")
      .closest("li")!;
    expect(row.getAttribute("draggable")).toBe("true");
    fireEvent.dragStart(row, { dataTransfer: dt() });
    fireEvent.dragOver(day(/^Sat 3$/), { dataTransfer: dt() });
    expect(day(/^Sat 3$/).className).toContain("ring-header-green");
    await act(async () => {
      fireEvent.drop(day(/^Sat 3$/), { dataTransfer: dt() });
    });
    expect(moveLocally).toHaveBeenCalledWith("laundry", "2026-10-03T00:00:00.000Z", undefined);
    expect(onMove).toHaveBeenCalledWith(laundry, "2026-10-03T00:00:00.000Z", "h1");
  });

  it("won't take a drop on a day that has passed", async () => {
    const { onMove } = renderPlanner();
    const row = within(day(/^Thu 1/))
      .getByText("Hang the laundry")
      .closest("li")!;
    fireEvent.dragStart(row, { dataTransfer: dt() });
    await act(async () => {
      fireEvent.drop(day(/^Wed 30$/), { dataTransfer: dt() });
    });
    expect(onMove).not.toHaveBeenCalled();
  });

  it("opens a task on tap, adds on a day's own plus, and is look-only for a remote manager", () => {
    const onOpenTask = vi.fn();
    const { onAddOn } = renderPlanner({ onOpenTask });
    fireEvent.click(within(day(/^Thu 1/)).getByRole("button", { name: /Hang the laundry/ }));
    expect(onOpenTask).toHaveBeenCalledWith(laundry);
    fireEvent.click(within(day(/^Fri 2$/)).getByRole("button", { name: "Add a task on Fri 2" }));
    expect(onAddOn).toHaveBeenCalledWith("2026-10-02");
    expect(within(day(/^Wed 30$/)).queryByRole("button", { name: /add a task/i })).toBeNull();
    cleanup();
    renderPlanner({ onMove: undefined, onOpenTask: undefined });
    const row = within(day(/^Thu 1/))
      .getByText("Hang the laundry")
      .closest("li")!;
    expect(row.getAttribute("draggable")).toBe("false");
    expect(within(row).queryByRole("button")).toBeNull();
  });

  it("shows a rest day as a hatched 'off' block, and an event on an apricot tint", () => {
    renderPlanner();
    const off = within(day(/^Sun 4$/)).getByText("Rosa off");
    expect(off.className).toContain("repeating-linear-gradient");
    const event = within(day(/^Fri 2$/)).getByText("Dentist");
    expect(event.closest("li")!.innerHTML).toContain("bg-apricot-tint");
  });

  it("List: opens a day into blocks three across, once, and Today starts open", () => {
    renderPlanner();
    fireEvent.click(screen.getByRole("radio", { name: "List" }));
    const blocks = screen.getByText("Hang the laundry").closest("ul")!;
    expect(blocks.className).toContain("grid-cols-3");
    expect(screen.getAllByText("Hang the laundry")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Show tasks on Fri 2/ }));
    expect(screen.getAllByText("Dentist")).toHaveLength(1);
  });

  it("Month: the chosen day's card beside the calendar, and the legend once", () => {
    renderPlanner();
    fireEvent.click(screen.getByRole("radio", { name: "Month" }));
    expect(screen.getByText("Hang the laundry")).toBeTruthy();
    expect(screen.getAllByText("Tasks")).toHaveLength(1);
    expect(screen.getAllByText("Events")).toHaveLength(1);
    expect(screen.getByText("1 Planned")).toBeTruthy();
  });
});

// QA 2026-12-14 (E6): "Unassigned is off then" (in Japanese, "Unassigned-san").
describe.each([
  ["phone", false],
  ["desktop", true],
])("TaskPlanner on a %s, a routine nobody has yet", (_width, desktop) => {
  const original = window.matchMedia;
  beforeEach(() => {
    mockMatchMedia(desktop);
  });
  afterEach(() => {
    window.matchMedia = original;
  });
  const routine = (helperId: string | null) => ({
    id: "r1",
    title: "Water the garden",
    helperId,
    station: "House",
    time: "9:00 AM",
    recurrence: "daily" as const,
    lastDay: "2026-10-01",
  });

  it("doesn't say Unassigned is off", () => {
    renderPlanner({ routines: [routine(null)] });
    expect(screen.getAllByText("Water the garden").length).toBeGreaterThan(0);
    expect(screen.queryByText(/is off then/)).toBeNull();
  });

  it("still says so for a member on her rest day", () => {
    renderPlanner({
      routines: [routine("h1")],
      timeOff: [],
      activeHelpers: [],
    });
    expect(screen.getAllByText("Water the garden").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/is off then/).length).toBeGreaterThan(0);
  });
});

describe("TaskPlanner while HR is hidden", () => {
  it("treats her rest day as an ordinary day", () => {
    hr.on = false;
    renderPlanner();
    expect(document.body.textContent).toContain("Dentist");
    expect(document.body.textContent).not.toMatch(/Rosa off|day off|rest day/i);
  });
});
