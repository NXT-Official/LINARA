// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";
import { UNKNOWN_HELPER } from "@/features/people/people.utils";
import { fromHouseholdClock, isoToDisplayTime, setHouseholdTimeZone } from "@/lib/time";

import type { TicketRow } from "../task.actions";
import type { Routine } from "../task.types";
import type { TaskEdit } from "./edit-task-modal";
import { RoutineRow } from "./routine-row";
import { RoutinesView, type RoutineEditing } from "./routines-view";

const { listRepeating, toastError } = vi.hoisted(() => ({
  listRepeating: vi.fn(),
  toastError: vi.fn(),
}));
// The server functions talk to Supabase; not what is tested here.
vi.mock("../task.actions", () => ({
  generateSopFn: vi.fn(),
  insertHouseSopFn: vi.fn(),
  listRepeatingTicketsFn: listRepeating,
}));
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));
// The updates thread talks to the database too.
vi.mock("./task-updates", () => ({ TaskUpdates: () => null }));
// The photos talk to the database too; not what is tested here.
vi.mock("./task-photos", () => ({ TaskPhotos: () => null }));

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

// ---------------------------------------------------------------------------
// Editing a routine: a row opens the edit dialog on the series' newest task.
// ---------------------------------------------------------------------------

const lito: Helper = { ...UNKNOWN_HELPER, id: "h2", name: "Lito Cruz", short: "Lito" };

/** A repeating task of series r1 as the database returns it. */
const ticket = (over: Record<string, unknown> & { id: string }): TicketRow =>
  ({
    title: "Water the plants",
    notes: null,
    helper_id: "h1",
    status: "todo",
    scheduled_start: fromHouseholdClock(2026, 12, 2, 11, 0).toISOString(),
    occurrence_date: "2026-12-02",
    recurrence: ["daily"],
    routine_id: "r1",
    suggested: false,
    duration_minutes: null,
    queued: false,
    ...over,
  }) as unknown as TicketRow;

/** Day 1 (the series' id), day 2, day 3 (the newest), listed out of order, and another series. */
const SERIES = (newest: Record<string, unknown> = {}): TicketRow[] => [
  ticket({
    id: "t2",
    title: "Day two",
    occurrence_date: "2026-12-01",
    scheduled_start: fromHouseholdClock(2026, 12, 1, 11, 0).toISOString(),
  }),
  ticket({ id: "t3", title: "Newest title", occurrence_date: "2026-12-02", ...newest }),
  ticket({
    id: "r1",
    title: "First day",
    occurrence_date: "2026-11-30",
    scheduled_start: fromHouseholdClock(2026, 11, 30, 11, 0).toISOString(),
  }),
  ticket({ id: "x9", routine_id: "other", title: "Another series", occurrence_date: "2026-12-03" }),
];

const editor = (over: Partial<RoutineEditing> = {}): RoutineEditing => ({
  scheduleFor: () => undefined,
  timeOff: [],
  myUserId: "u1",
  onSave: vi.fn(async () => true),
  onStop: vi.fn(async () => true),
  ...over,
});

const edit = (e: RoutineEditing, over: Partial<React.ComponentProps<typeof RoutinesView>> = {}) =>
  view([routine({ lastDay: "2026-12-02" })], {
    editor: e,
    activeHelpers: [rosa, lito],
    ...over,
  });

const openRow = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Edit routine Water the plants" }));
  return screen.findByRole("dialog");
};

describe("RoutinesView, editing a routine", () => {
  beforeEach(() => {
    setHouseholdTimeZone("Asia/Manila");
    listRepeating.mockReset();
    toastError.mockReset();
    listRepeating.mockResolvedValue(SERIES());
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    setHouseholdTimeZone(null);
    vi.restoreAllMocks();
  });

  it("opens the newest task of the series, not the first, and not another series' task", async () => {
    const e = editor();
    edit(e);
    const dialog = await openRow();
    expect(within(dialog).getByRole("heading", { name: "Edit routine" })).toBeTruthy();
    expect((within(dialog).getByLabelText("Title") as HTMLInputElement).value).toBe("Newest title");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(e.onSave).toHaveBeenCalled());
    expect(vi.mocked(e.onSave).mock.calls[0][0].id).toBe("t3");
    expect(listRepeating).toHaveBeenCalledWith({
      data: { token: "tok", sinceIso: expect.any(String) },
    });
  });

  it("two taps on the row fetch and open once", async () => {
    edit(editor());
    const row = screen.getByRole("button", { name: "Edit routine Water the plants" });
    fireEvent.click(row);
    fireEvent.click(row);
    await screen.findByRole("dialog");
    expect(listRepeating).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  it("tapping the row no longer opens the stop question", async () => {
    edit(editor());
    await openRow();
    expect(screen.queryByRole("button", { name: "Stop" })).toBeNull();
  });

  it("saving title, time, member and pattern sends them for that task and updates the row", async () => {
    const seen: Array<[string, TaskEdit]> = [];
    function Harness() {
      const [routines, setRoutines] = useState([routine({ lastDay: "2026-12-02" })]);
      return (
        <RoutinesView
          routines={routines}
          token="tok"
          activeHelpers={[rosa, lito]}
          onAdd={vi.fn()}
          onRemove={vi.fn()}
          editor={editor({
            onSave: async (task, e) => {
              seen.push([task.id, e]);
              setRoutines((rs) =>
                rs.map((r) => ({
                  ...r,
                  title: e.title,
                  helperId: e.helperId,
                  time: isoToDisplayTime(e.scheduledStartIso),
                  recurrence: e.recurrence ?? r.recurrence,
                })),
              );
              return true;
            },
          })}
        />
      );
    }
    render(<Harness />);
    const dialog = await openRow();
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Water ferns" } });
    fireEvent.change(within(dialog).getByLabelText("Time"), { target: { value: "09:30" } });
    fireEvent.change(within(dialog).getByRole("combobox", { name: "Assigned to" }), {
      target: { value: "h2" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Specific days" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Fri" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(seen).toHaveLength(1);
    expect(seen[0][0]).toBe("t3");
    expect(seen[0][1]).toMatchObject({ title: "Water ferns", helperId: "h2", recurrence: ["Fri"] });
    expect(isoToDisplayTime(seen[0][1].scheduledStartIso)).toBe("9:30 AM");
    expect(screen.getByText("Water ferns")).toBeTruthy();
    expect(screen.getByText("Fridays - 9:30 AM")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Lito" })).toBeTruthy();
  });

  it("leaves the pattern out of the save when it was not touched", async () => {
    const e = editor();
    edit(e);
    const dialog = await openRow();
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "New name" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(e.onSave).toHaveBeenCalled());
    expect(vi.mocked(e.onSave).mock.calls[0][1]).not.toHaveProperty("recurrence");
  });

  it("does not save specific days with no day picked, and says so", async () => {
    const e = editor();
    edit(e);
    const dialog = await openRow();
    fireEvent.click(within(dialog).getByRole("button", { name: "Specific days" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(e.onSave).not.toHaveBeenCalled();
    expect(within(dialog).getByText("Pick a day.")).toBeTruthy();
  });

  it("does not offer the date: the day stays the series' own", async () => {
    edit(editor());
    const dialog = await openRow();
    expect(within(dialog).queryByLabelText("Date")).toBeNull();
  });

  it("Close changes nothing", async () => {
    const e = editor();
    edit(e);
    const dialog = await openRow();
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Changed" } });
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" })[0]);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(e.onSave).not.toHaveBeenCalled();
    expect(e.onStop).not.toHaveBeenCalled();
    expect(screen.getByText("Water the plants")).toBeTruthy();
  });

  it("a double tap on Save sends once, and the dialog closes when it worked", async () => {
    let finish: (ok: boolean) => void = () => {};
    const e = editor({ onSave: vi.fn(() => new Promise<boolean>((r) => (finish = r))) });
    edit(e);
    const dialog = await openRow();
    const save = within(dialog).getByRole("button", { name: "Save" });
    fireEvent.click(save);
    fireEvent.click(save);
    finish(true);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(e.onSave).toHaveBeenCalledTimes(1);
  });

  it("a failed save shows the error, keeps the dialog and the row, and Save works again", async () => {
    const onSave = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    edit(editor({ onSave }));
    const dialog = await openRow();
    fireEvent.change(within(dialog).getByLabelText("Title"), { target: { value: "Nope" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "The change to the task wasn't saved.",
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect((within(dialog).getByLabelText("Title") as HTMLInputElement).value).toBe("Nope");
    expect(screen.getByText("Water the plants")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
  });

  it("a save that throws is shown the same way", async () => {
    edit(editor({ onSave: vi.fn().mockRejectedValue(new Error("offline")) }));
    const dialog = await openRow();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect((await within(dialog).findByRole("alert")).textContent).toMatch(/wasn't saved/);
  });

  it("Stop repeating inside the dialog asks first, then stops once even on a double tap", async () => {
    const e = editor();
    edit(e);
    const dialog = await openRow();
    fireEvent.click(within(dialog).getByRole("button", { name: "Stop repeating" }));
    expect(e.onStop).not.toHaveBeenCalled();
    // Keep backs out of the question.
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep" }));
    expect(e.onStop).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Stop repeating" }));
    const confirm = within(dialog).getAllByRole("button", { name: "Stop repeating" })[0];
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(e.onStop).toHaveBeenCalledTimes(1);
    expect(e.onStop).toHaveBeenCalledWith("r1");
  });

  it("a stop that did not happen keeps the dialog and says it is still repeating", async () => {
    const e = editor({ onStop: vi.fn(async () => false) });
    edit(e);
    const dialog = await openRow();
    fireEvent.click(within(dialog).getByRole("button", { name: "Stop repeating" }));
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Stop repeating" })[0]);
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "It's still repeating. Try again.",
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("keeps Stop repeating reachable from the row for a keyboard user, with its confirm", () => {
    const onRemove = vi.fn();
    edit(editor(), { onRemove });
    const stop = screen.getByRole("button", { name: "Stop repeating Water the plants" });
    fireEvent.click(stop);
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onRemove).toHaveBeenCalledWith("r1");
    expect(listRepeating).not.toHaveBeenCalled();
  });

  it("without an editor (a remote manager) a row only asks to stop, and nothing is fetched", () => {
    const onRemove = vi.fn();
    view([routine()], { onRemove });
    expect(screen.queryByRole("button", { name: /Edit routine/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Stop repeating Water the plants" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(listRepeating).not.toHaveBeenCalled();
  });

  it("a newest task finished today opens as a read-only record that can still stop the routine", async () => {
    listRepeating.mockResolvedValue(SERIES({ status: "done" }));
    edit(editor());
    const dialog = await openRow();
    expect(within(dialog).getByRole("heading", { name: "Done task" })).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Save" })).toBeNull();
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Stop repeating" })).toBeTruthy();
  });

  it("a newest task cancelled today opens with Restore, and the pattern can still be edited", async () => {
    listRepeating.mockResolvedValue(SERIES({ status: "cancelled" }));
    const onRestore = vi.fn();
    edit(editor({ onRestore }));
    const dialog = await openRow();
    expect(within(dialog).getByRole("heading", { name: "Cancelled task" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Save" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: /Restore/ }));
    expect(onRestore).toHaveBeenCalledWith("t3");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a failed load says so, opens nothing, and the next tap tries again", async () => {
    listRepeating.mockRejectedValueOnce(new Error("offline"));
    edit(editor());
    fireEvent.click(screen.getByRole("button", { name: "Edit routine Water the plants" }));
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Couldn't open this routine. Try again."),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    await openRow();
    expect(listRepeating).toHaveBeenCalledTimes(2);
  });

  it("a series that was stopped meanwhile (its newest task no longer repeats) does not open", async () => {
    listRepeating.mockResolvedValue(SERIES({ recurrence: null }));
    edit(editor());
    fireEvent.click(screen.getByRole("button", { name: "Edit routine Water the plants" }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a routine with a very long CJK title opens whole", async () => {
    const title = "给阳台上所有的植物浇水".repeat(12);
    listRepeating.mockResolvedValue(SERIES({ title }));
    view([routine({ title, lastDay: "2026-12-02" })], { editor: editor() });
    fireEvent.click(screen.getByRole("button", { name: `Edit routine ${title}` }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Title") as HTMLInputElement).value).toBe(title);
  });
});

describe("RoutinesView layout on desktop", () => {
  const rowOf = (heading: HTMLElement) => heading.closest("h2")!.parentElement!;

  it("empty: the heading row, then one wide card, and no Add new in the row", () => {
    view([]);
    const title = screen.getByRole("heading", { name: "Routines" });
    const card = screen.getByRole("heading", { name: "No routine tasks yet" }).parentElement!;
    // Heading comes first in the page order, the card right after it, in the same column.
    expect(title.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.className).toContain("border-dashed");
    expect(card.className).toContain("lg:min-h-[26rem]");
    expect(rowOf(title).querySelector("[data-page-actions]")).toBeNull();
    expect(screen.getAllByRole("button", { name: "New routine" })).toHaveLength(1);
  });

  it("with routines: Add new has its place at the right of the heading row, Daily and Weekly sit side by side", () => {
    view([routine(), routine({ id: "r2", title: "Change bedsheets", recurrence: ["Fri"] })]);
    const title = screen.getByRole("heading", { name: "Routines" });
    const row = rowOf(title);
    expect(row.querySelectorAll("[data-page-actions]")).toHaveLength(1);
    expect(row.className).toContain("justify-between");
    const daily = screen.getByRole("region", { name: "Daily" });
    const weekly = screen.getByRole("region", { name: "Weekly" });
    expect(daily.parentElement).toBe(weekly.parentElement);
    expect(daily.parentElement!.className).toContain("lg:grid-cols-2");
    expect(screen.getAllByRole("button", { name: "Add new" })).toHaveLength(1);
  });
});
