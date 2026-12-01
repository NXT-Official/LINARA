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
  it("shows the time, the title and no check or chip without a status", () => {
    render(<RoutineRow routine={routine()} onRemove={vi.fn()} />);
    expect(screen.getByText("11:00 AM")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Water the plants" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Water the plants" })).toBeNull();
    expect(screen.queryByText("To do")).toBeNull();
  });

  it.each([
    ["todo", "To do", "todo"],
    ["in_progress", "On it", "onit"],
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
    fireEvent.click(screen.getByRole("button", { name: "Remove routine" }));
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove routine" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("keeps a very long CJK title and a house note readable", () => {
    const title = "给阳台上所有的植物浇水，然后擦干净窗台".repeat(8);
    render(
      <RoutineRow routine={routine({ title, note: "ゆっくり、根元に" })} onRemove={vi.fn()} />,
    );
    expect(screen.getByRole("heading", { name: title })).toBeTruthy();
    expect(screen.getByText(/ゆっくり、根元に/)).toBeTruthy();
  });
});

describe("RoutinesView", () => {
  it("draws its own card and title by default", () => {
    view([routine()]);
    expect(screen.getByRole("heading", { name: "Routines" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "About Routines" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New routine" })).toBeTruthy();
  });

  it("renders only the inside of a card with bare, still with the rows and the add button", () => {
    view([routine()], { bare: true });
    expect(screen.queryByRole("heading", { name: "Routines" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Water the plants" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New routine" })).toBeTruthy();
  });

  it("says so when there are no routines, and still lets one be added", () => {
    view([]);
    expect(screen.getByText(/No routines yet/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "New routine" })).toBeTruthy();
  });

  it("puts a routine whose helper has left under Unassigned", () => {
    view([routine({ helperId: "gone" }), routine({ id: "r2", helperId: null, title: "Sweep" })]);
    const group = screen.getByRole("region", { name: "Unassigned" });
    expect(within(group).getByText("Water the plants")).toBeTruthy();
    expect(within(group).getByText("Sweep")).toBeTruthy();
  });

  it("passes today's status and the toggle through to the rows", () => {
    const onToggle = vi.fn();
    view([routine()], { statusFor: () => "done", onToggle });
    fireEvent.click(screen.getByRole("button", { name: "Water the plants" }));
    expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ id: "r1" }));
    expect(screen.getByText("Done")).toBeTruthy();
  });

  it("removes a routine only through the confirm", () => {
    const onRemove = vi.fn();
    view([routine()], { onRemove });
    fireEvent.click(screen.getByRole("button", { name: "Remove routine" }));
    expect(onRemove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onRemove).toHaveBeenCalledWith("r1");
  });
});
