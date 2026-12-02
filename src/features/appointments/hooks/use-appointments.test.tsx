// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetMissing } from "@/lib/optional-rpc";

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (m: string) => toastError(m), success: vi.fn() } }));

const api = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  reschedule: vi.fn(),
  remove: vi.fn(),
  setLocation: vi.fn(),
}));
vi.mock("../appointment.actions", () => ({
  listAppointmentsFn: api.list,
  createAppointmentFn: api.create,
  rescheduleAppointmentFn: api.reschedule,
  deleteAppointmentFn: api.remove,
  setAppointmentLocationFn: api.setLocation,
}));

import { useAppointments } from "./use-appointments";

const row = (over: Record<string, unknown> = {}) => ({
  id: "a1",
  title: "Pedia",
  scheduled_time: "2026-12-05T07:00:00.000Z",
  recipe_type: null,
  location: null,
  ...over,
});

function setup() {
  const refreshTasks = vi.fn();
  const hook = renderHook(() =>
    useAppointments({ token: "t", ready: true, refreshTasks, reachableHelperIds: [] }),
  );
  return { ...hook, refreshTasks };
}

const draft = { title: "Pedia", date: "2026-12-05", time: "3:00 PM" };
const FORBIDDEN = "Forbidden: only managers can change an appointment's location";

beforeEach(() => {
  resetMissing();
  vi.spyOn(console, "error").mockImplementation(() => {});
  api.list.mockReset().mockResolvedValue([row()]);
  api.create.mockReset().mockResolvedValue({ id: "new-1" });
  api.reschedule.mockReset().mockResolvedValue(undefined);
  api.setLocation.mockReset().mockResolvedValue({ status: "saved", location: null });
  toastError.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("reading the location", () => {
  it("carries the stored location onto the event, and none when it is null", async () => {
    api.list.mockResolvedValue([row({ location: "St. Luke's" }), row({ id: "a2" })]);
    const { result } = setup();
    await waitFor(() => expect(result.current.appointments).toHaveLength(2));
    expect(result.current.appointments[0].location).toBe("St. Luke's");
    expect(result.current.appointments[1].location).toBeUndefined();
    expect(result.current.locationSupported).toBe(true);
  });

  it("learns the column is missing from rows that lack the key, and never offers it again", async () => {
    const old: Record<string, unknown> = row();
    delete old.location;
    api.list.mockResolvedValue([old]);
    const { result } = setup();
    await waitFor(() => expect(result.current.appointments).toHaveLength(1));
    expect(result.current.locationSupported).toBe(false);
    expect(result.current.appointments[0].location).toBeUndefined();
    // A later mount in the same browser session starts without the field.
    const again = setup();
    expect(again.result.current.locationSupported).toBe(false);
  });

  it("an empty list says nothing about the column", async () => {
    api.list.mockResolvedValue([]);
    const { result } = setup();
    await waitFor(() => expect(api.list).toHaveBeenCalled());
    expect(result.current.locationSupported).toBe(true);
  });
});

describe("creating with a location", () => {
  it("without a location creates once and never calls the location function", async () => {
    const { result } = setup();
    let out: unknown;
    await act(async () => {
      out = await result.current.add(draft, []);
    });
    expect(out).toEqual({ kind: "saved" });
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.setLocation).not.toHaveBeenCalled();
  });

  it("with a location creates, then sets it on the new id, once each", async () => {
    const { result } = setup();
    let out: unknown;
    await act(async () => {
      out = await result.current.add(draft, [], "St. Luke's");
    });
    expect(out).toEqual({ kind: "saved" });
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.setLocation).toHaveBeenCalledTimes(1);
    expect(api.setLocation.mock.calls[0][0].data).toEqual({
      token: "t",
      appointmentId: "new-1",
      location: "St. Luke's",
    });
  });

  it("when the location fails the event still stands: no second create, the id and the reason come back", async () => {
    api.setLocation.mockRejectedValue(new Error(FORBIDDEN));
    const { result } = setup();
    let out: unknown;
    await act(async () => {
      out = await result.current.add(draft, [], "St. Luke's");
    });
    expect(out).toEqual({
      kind: "location-failed",
      appointmentId: "new-1",
      message: FORBIDDEN,
    });
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(toastError).not.toHaveBeenCalled();
    // The list is reloaded so the event shows.
    expect(api.list.mock.calls.length).toBeGreaterThanOrEqual(2);

    // The retry sets only the location.
    api.setLocation.mockResolvedValue({ status: "saved", location: "St. Luke's" });
    await act(async () => {
      out = await result.current.setLocation("new-1", "St. Luke's");
    });
    expect(out).toEqual({ kind: "saved" });
    expect(api.create).toHaveBeenCalledTimes(1);
    expect(api.setLocation).toHaveBeenCalledTimes(2);
  });

  it("a failed create reports failed with the old toast, and does not touch the location", async () => {
    api.create.mockRejectedValue(new Error("boom"));
    const { result } = setup();
    let out: unknown;
    await act(async () => {
      out = await result.current.add(draft, [], "St. Luke's");
    });
    expect(out).toEqual({ kind: "failed" });
    expect(toastError).toHaveBeenCalledWith("The appointment wasn't saved.");
    expect(api.setLocation).not.toHaveBeenCalled();
  });

  it("on a database without the function: event created, no error, no toast, never tried again", async () => {
    api.setLocation.mockResolvedValue({ status: "unsupported" });
    const { result } = setup();
    let out: unknown;
    await act(async () => {
      out = await result.current.add(draft, [], "St. Luke's");
    });
    expect(out).toEqual({ kind: "saved" });
    expect(toastError).not.toHaveBeenCalled();
    expect(result.current.locationSupported).toBe(false);
    await act(async () => {
      out = await result.current.add(draft, [], "At home");
    });
    expect(out).toEqual({ kind: "saved" });
    expect(api.setLocation).toHaveBeenCalledTimes(1);
    expect(api.create).toHaveBeenCalledTimes(2);
  });

  it("a network failure on the location is reported, not mistaken for a missing function", async () => {
    api.setLocation.mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = setup();
    let out: { kind: string } | undefined;
    await act(async () => {
      out = (await result.current.add(draft, [], "x")) as { kind: string };
    });
    expect(out?.kind).toBe("location-failed");
    expect(result.current.locationSupported).toBe(true);
  });
});

describe("editing", () => {
  it("leaves the location alone when it did not change (undefined)", async () => {
    const { result } = setup();
    await act(async () => {
      await result.current.update("a1", draft);
    });
    expect(api.reschedule).toHaveBeenCalledTimes(1);
    expect(api.setLocation).not.toHaveBeenCalled();
  });

  it("sets a new value, and clears with null", async () => {
    const { result } = setup();
    await act(async () => {
      await result.current.update("a1", draft, "At home");
    });
    expect(api.setLocation.mock.calls[0][0].data.location).toBe("At home");
    await act(async () => {
      await result.current.update("a1", draft, null);
    });
    expect(api.setLocation.mock.calls[1][0].data.location).toBeNull();
  });

  it("does not set the location when the reschedule itself fails", async () => {
    api.reschedule.mockRejectedValue(new Error("nope"));
    const { result } = setup();
    let out: unknown;
    await act(async () => {
      out = await result.current.update("a1", draft, "At home");
    });
    expect(out).toEqual({ kind: "failed" });
    expect(api.setLocation).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("a refused location after a good reschedule comes back as location-failed", async () => {
    api.setLocation.mockRejectedValue(new Error("Appointment not found"));
    const { result } = setup();
    let out: unknown;
    await act(async () => {
      out = await result.current.update("a1", draft, "At home");
    });
    expect(out).toEqual({
      kind: "location-failed",
      appointmentId: "a1",
      message: "Appointment not found",
    });
  });
});
