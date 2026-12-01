// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

describe("AppointmentsSection", () => {
  it("shows the empty message and still offers New appointment", () => {
    setup([]);
    expect(screen.getByText(/No upcoming appointments/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /New appointment/ })).toBeTruthy();
  });

  it("hides appointments that are already past", () => {
    setup([appt({ id: "old", title: "Old one", date: "2026-11-30" })]);
    expect(screen.queryByText("Old one")).toBeNull();
  });

  it("lists an appointment with its prep task, member and station", () => {
    setup(
      [appt({})],
      [
        {
          id: "p1",
          appointmentId: "a1",
          helperId: "h1",
          title: "Pack bags",
          time: "8:00 PM",
          scheduledDate: "2026-12-04",
          station: "Kitchen",
        } as unknown as Task,
      ],
    );
    expect(screen.getByText("Flight to Cebu")).toBeTruthy();
    expect(screen.getByText("Pack bags")).toBeTruthy();
    expect(screen.getByText(/8:00 PM · Rosa · Kitchen/)).toBeTruthy();
  });

  it("removes the right appointment, once per tap, even with a long CJK title", () => {
    const { remove } = setup([appt({}), appt({ id: "a2", title: "宴会".repeat(60) })]);
    fireEvent.click(screen.getAllByRole("button", { name: "Remove appointment" })[0]);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith("a1");
    expect(screen.getByText("宴会".repeat(60))).toBeTruthy();
  });

  it("opens the edit form and the new form from their buttons", () => {
    setup([appt({})]);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(screen.getByRole("dialog", { name: "Edit appointment" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /New appointment/ }));
    expect(screen.getByRole("dialog", { name: "New appointment" })).toBeTruthy();
  });
});
