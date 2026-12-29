// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";
import { UNKNOWN_HELPER } from "@/features/people/people.utils";
import { mockMatchMedia } from "@/test/match-media";
import type { Task } from "@/features/tasks/task.types";

import type { AppointmentStore } from "../hooks/use-appointments";
import type { Appointment } from "../appointment.types";
import { AppointmentsSection } from "./appointments-section";

vi.mock("../appointment.actions", () => ({ parseSchedulerFn: vi.fn() }));

const originalMatchMedia = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
});

const rosa: Helper = { ...UNKNOWN_HELPER, id: "h1", name: "Rosa", short: "Rosa", initials: "R" };
const appt = (over: Partial<Appointment>): Appointment => ({
  id: "a1",
  title: "Flight to Cebu",
  date: "2026-12-05",
  time: "8:00 AM",
  ...over,
});

function setup(list: Appointment[], tasks: Task[] = [], locationSupported = true) {
  const remove = vi.fn();
  const store = { appointments: list, add: vi.fn(), remove, update: vi.fn(), locationSupported };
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
  it("shows the heading with its help bubble, and New event", () => {
    setup([]);
    expect(screen.getByRole("heading", { name: "Fixed events" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "About events" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "New event" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "No upcoming events yet" })).toBeTruthy();
    // One way to add, and no "Upcoming" label over nothing: the same on phones as on desktop.
    expect(screen.getAllByRole("button", { name: "New event" })).toHaveLength(1);
    expect(screen.queryByText("Upcoming")).toBeNull();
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
    const dialog = screen.getByRole("dialog", { name: "Edit event" });
    expect(within(dialog).getByText("Pack bags")).toBeTruthy();
    expect(within(dialog).getByText(/8:00 PM · Rosa · Kitchen/)).toBeTruthy();
    const del = within(dialog).getByRole("button", { name: "Remove event" });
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

  it("opens the new form from New event", () => {
    setup([appt({})]);
    fireEvent.click(screen.getByRole("button", { name: "New event" }));
    expect(screen.getByRole("dialog", { name: "New event" })).toBeTruthy();
  });

  it("draws a location as drawn: day, time, colon, place (hm-22)", () => {
    setup([appt({ date: "2026-12-01", location: "St. Luke's" })]);
    expect(screen.getByText("Today 8:00 AM: St. Luke's")).toBeTruthy();
  });

  it("does the same for a later day, with no dot between day and time", () => {
    setup([appt({ location: "At home" })]);
    const line = screen.getByText(/8:00 AM: At home$/);
    expect(line.textContent).not.toContain("·");
  });

  it("an event without a location (or an empty one) keeps today's line", () => {
    setup([appt({ date: "2026-12-01" }), appt({ id: "a2", date: "2026-12-01", location: "" })]);
    expect(screen.getAllByText("Today · 8:00 AM")).toHaveLength(2);
    expect(screen.queryByText(/:\s*$/)).toBeNull();
  });

  it("shows a long CJK location whole instead of cutting it", () => {
    const place = "聖ルカ国際病院".repeat(15);
    setup([appt({ date: "2026-12-01", location: place })]);
    expect(screen.getByText(`Today 8:00 AM: ${place}`)).toBeTruthy();
  });

  it("shows the place as text, never as markup", () => {
    setup([appt({ date: "2026-12-01", location: "<b>Clinic</b> {day}" })]);
    expect(screen.getByText("Today 8:00 AM: <b>Clinic</b> {day}")).toBeTruthy();
  });

  it("offers the Location field in the new and edit forms, and drops it when the database lacks it", () => {
    setup([appt({})]);
    fireEvent.click(screen.getByRole("button", { name: "New event" }));
    expect(screen.getByLabelText("Location")).toBeTruthy();
    cleanup();
    setup([appt({})], [], false);
    fireEvent.click(screen.getByRole("button", { name: "New event" }));
    expect(screen.queryByLabelText("Location")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: /Flight to Cebu/ }));
    expect(screen.queryByLabelText("Location")).toBeNull();
  });
});

describe("AppointmentsSection layout on desktop", () => {
  const rowOf = (heading: HTMLElement) => heading.closest("h2")!.parentElement!;

  it("no events: one column, heading then a full-width EmptyState card with one New event", () => {
    mockMatchMedia(true);
    setup([]);
    const title = screen.getByRole("heading", { name: "Fixed events" });
    const card = screen.getByRole("heading", { name: "No upcoming events yet" }).parentElement!;
    expect(title.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card.className).toContain("border-dashed");
    expect(card.className).toContain("lg:min-h-[26rem]");
    expect(rowOf(title).querySelector("[data-page-actions]")).toBeNull();
    expect(screen.getAllByRole("button", { name: "New event" })).toHaveLength(1);
    expect(screen.queryByText("Upcoming")).toBeNull();
  });

  it("with events: New event has its place in the heading row, the Upcoming label, cards three across", () => {
    mockMatchMedia(true);
    setup([appt({}), appt({ id: "a2", title: "Dentist" }), appt({ id: "a3", title: "Water" })]);
    const title = screen.getByRole("heading", { name: "Fixed events" });
    expect(rowOf(title).querySelectorAll("[data-page-actions]")).toHaveLength(1);
    expect(screen.getByText("Upcoming")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "No upcoming events yet" })).toBeNull();
    const list = screen.getByText("Dentist").closest("ul")!;
    expect(list.className).toContain("lg:grid-cols-3");
    expect(list.querySelectorAll(":scope > li")).toHaveLength(3);
    // Each event is a card of its own on desktop.
    for (const li of list.querySelectorAll(":scope > li")) {
      expect(li.className).toContain("lg:rounded-card");
    }
    expect(screen.getAllByRole("button", { name: "New event" })).toHaveLength(1);
  });
});
