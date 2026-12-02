// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";
import { UNKNOWN_HELPER } from "@/features/people/people.utils";
import type { Task } from "@/features/tasks/task.types";

import type { AppointmentStore } from "../hooks/use-appointments";
import type { Appointment } from "../appointment.types";
import { AppointmentsSection } from "./appointments-section";

vi.mock("../appointment.actions", () => ({ parseSchedulerFn: vi.fn() }));

afterEach(cleanup);

const rosa: Helper = { ...UNKNOWN_HELPER, id: "h1", name: "Rosa", short: "Rosa", initials: "R" };
const appt = (over: Partial<Appointment>): Appointment => ({
  id: "a1",
  title: "Flight to Cebu",
  date: "2026-12-05",
  time: "8:00 AM",
  ...over,
});

function setup(list: Appointment[], tasks: Task[] = []) {
  const remove = vi.fn();
  const store = { appointments: list, add: vi.fn(), remove, update: vi.fn() };
  render(
    <AppointmentsSection
      appointments={store as unknown as AppointmentStore}
      tasks={tasks}
      simDate={new Date(2026, 11, 1)}
      helpers={[rosa]}
      activeHelpers={[rosa]}
      token="t"
    />,
  );
  return { remove };
}

const prep = (over: Record<string, unknown> = {}) =>
  ({
    id: "p1",
    appointmentId: "a1",
    helperId: "h1",
    title: "Pack bags",
    time: "8:00 PM",
    scheduledDate: "2026-12-04",
    station: "Kitchen",
    ...over,
  }) as unknown as Task;

describe("AppointmentsSection", () => {
  it("shows the heading with its help bubble, and Add new", () => {
    setup([]);
    expect(screen.getByRole("heading", { name: "Fixed events" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "About Appointments" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add new" })).toBeTruthy();
    expect(screen.getByText(/No upcoming appointments/)).toBeTruthy();
  });

  it("hides appointments that are already past", () => {
    setup([appt({ id: "old", title: "Old one", date: "2026-11-30" })]);
    expect(screen.queryByText("Old one")).toBeNull();
  });

  it("draws a row with its date tile, title, when, and the prep summary with the member", () => {
    setup([appt({})], [prep()]);
    expect(screen.getByText("Flight to Cebu")).toBeTruthy();
    expect(screen.getByText("Dec")).toBeTruthy();
    expect(screen.getByText("5")).toBeTruthy();
    expect(screen.getByText("1 prep task - Rosa")).toBeTruthy();
    expect(screen.getByText(/8:00 AM/)).toBeTruthy();
  });

  it("counts several prep tasks and names each member once, and says Unassigned for none", () => {
    setup([appt({})], [prep(), prep({ id: "p2" }), prep({ id: "p3", helperId: null })]);
    expect(screen.getByText("3 prep tasks - Rosa and Unassigned")).toBeTruthy();
  });

  it("writes Today for an event today", () => {
    setup([appt({ date: "2026-12-01" })]);
    expect(screen.getByText("Today · 8:00 AM")).toBeTruthy();
  });

  it("shows no prep pill when there is no prep task", () => {
    setup([appt({})]);
    expect(screen.queryByText(/prep task/)).toBeNull();
  });

  it("opens the edit form from the row, with the prep read only, and removes the right one once", () => {
    const { remove } = setup([appt({}), appt({ id: "a2", title: "宴会".repeat(60) })], [prep()]);
    expect(screen.getByText("宴会".repeat(60))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Flight to Cebu/ }));
    const dialog = screen.getByRole("dialog", { name: "Edit appointment" });
    expect(within(dialog).getByText("Pack bags")).toBeTruthy();
    expect(within(dialog).getByText(/8:00 PM · Rosa · Kitchen/)).toBeTruthy();
    const del = within(dialog).getByRole("button", { name: "Remove appointment" });
    fireEvent.click(del);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith("a1");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Cancel in the edit form changes nothing", () => {
    const { remove } = setup([appt({})]);
    fireEvent.click(screen.getByRole("button", { name: /Flight to Cebu/ }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(remove).not.toHaveBeenCalled();
  });

  it("opens the new form from Add new", () => {
    setup([appt({})]);
    fireEvent.click(screen.getByRole("button", { name: "Add new" }));
    expect(screen.getByRole("dialog", { name: "New appointment" })).toBeTruthy();
  });
});
