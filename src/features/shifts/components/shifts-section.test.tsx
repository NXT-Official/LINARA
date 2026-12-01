// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Invite } from "@/features/people/people.types";

import type { ScheduleStore } from "../hooks/use-schedules";
import type { HelperSchedule } from "../shift.types";
import { ShiftsSection } from "./shifts-section";

afterEach(cleanup);

const invite = (id: string, name: string): Invite =>
  ({ id, name, station: "Kitchen", status: "active" }) as unknown as Invite;

const sched = (weeklyRestDay: number): HelperSchedule => ({
  shiftStart: "06:00",
  shiftEnd: "18:00",
  weeklyRestDay,
});

const store = (
  byHelper: Record<string, HelperSchedule>,
  update: ScheduleStore["update"] = vi.fn(async () => {}),
): ScheduleStore => ({ byHelper, update }) as unknown as ScheduleStore;

describe("ShiftsSection", () => {
  it("says so when there is nobody to schedule", () => {
    render(<ShiftsSection schedules={store({})} helpers={[]} />);
    expect(screen.getByText("No active members yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("shows one row with shift, rest day and an Edit button", () => {
    render(<ShiftsSection schedules={store({ a: sched(0) })} helpers={[invite("a", "Rosa")]} />);
    expect(screen.getByText("Rosa")).toBeTruthy();
    expect(screen.getByText(/Rest: Sunday/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("copes with a very long and a CJK name without losing it", () => {
    const long = "Maria Concepcion de la Santisima Trinidad ".repeat(5).trim();
    render(
      <ShiftsSection
        schedules={store({ a: sched(1), b: sched(2) })}
        helpers={[invite("a", long), invite("b", "玛丽亚·桑托斯")]}
      />,
    );
    expect(screen.getByText(long)).toBeTruthy();
    expect(screen.getByText("玛丽亚·桑托斯")).toBeTruthy();
  });

  it("is look-only when read only", () => {
    render(
      <ShiftsSection schedules={store({ a: sched(0) })} helpers={[invite("a", "Rosa")]} readOnly />,
    );
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("warns when everyone rests the same day, and not for one member", () => {
    const { rerender } = render(
      <ShiftsSection
        schedules={store({ a: sched(0), b: sched(0) })}
        helpers={[invite("a", "Rosa"), invite("b", "Ana")]}
      />,
    );
    expect(screen.getByRole("status").textContent).toContain("No one covers Sunday");
    rerender(<ShiftsSection schedules={store({ a: sched(0) })} helpers={[invite("a", "Rosa")]} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("saves once on a double tap and closes", async () => {
    let finish: () => void = () => {};
    const update = vi.fn(() => new Promise<void>((r) => (finish = r)));
    render(
      <ShiftsSection
        schedules={store({ a: sched(0) }, update as unknown as ScheduleStore["update"])}
        helpers={[invite("a", "Rosa")]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: /Saving/ }));
    expect(update).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save" })).toBeNull());
  });

  it("shows the reason when the save fails and stays open", async () => {
    const update = vi.fn(async () => {
      throw new Error("Shift must end after it starts");
    });
    render(
      <ShiftsSection
        schedules={store({ a: sched(0) }, update as unknown as ScheduleStore["update"])}
        helpers={[invite("a", "Rosa")]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Shift must end after it starts")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });
});
