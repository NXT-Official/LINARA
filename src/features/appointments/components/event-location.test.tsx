// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Appointment, SaveOutcome } from "../appointment.types";
import { EditAppointmentModal } from "./edit-appointment-modal";
import { NewAppointmentModal } from "./new-appointment-modal";

afterEach(cleanup);

const saved: SaveOutcome = { kind: "saved" };
const FORBIDDEN = "Forbidden: only managers can change an appointment's location";

function openNew(over: Partial<Parameters<typeof NewAppointmentModal>[0]> = {}) {
  const onAdd = vi.fn().mockResolvedValue(saved);
  const onClose = vi.fn();
  const onSetLocation = vi.fn().mockResolvedValue(saved);
  render(
    <NewAppointmentModal
      activeHelpers={[]}
      onClose={onClose}
      onAdd={onAdd}
      onSetLocation={onSetLocation}
      defaultDate="2026-12-05"
      {...over}
    />,
  );
  fireEvent.change(screen.getByPlaceholderText(/sir/i), { target: { value: "Pedia check-up" } });
  return { onAdd, onClose, onSetLocation };
}

const field = () => screen.getByLabelText(/^Location/) as HTMLInputElement;
const type = (v: string) => fireEvent.change(field(), { target: { value: v } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save appointment" }));

describe("new event: the Location field", () => {
  it("is an optional text field with the drawn examples as its placeholder", () => {
    openNew();
    expect(field().placeholder).toBe("e.g. St. Luke's or At home");
    expect(field().required).toBe(false);
  });

  it("creating without a location sends none", async () => {
    const { onAdd, onClose } = openNew();
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd.mock.calls[0][2]).toBeUndefined();
  });

  it("creating with a location sends it, trimmed", async () => {
    const { onAdd, onClose } = openNew();
    type("  St. Luke's  ");
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdd.mock.calls[0][2]).toBe("St. Luke's");
  });

  it("only spaces, tabs and line breaks count as no location", async () => {
    const { onAdd, onClose } = openNew();
    type("   \t \n  ");
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdd.mock.calls[0][2]).toBeUndefined();
  });

  it("keeps emoji and CJK exactly as typed", async () => {
    const { onAdd, onClose } = openNew();
    type("聖ルカ病院 🏥");
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdd.mock.calls[0][2]).toBe("聖ルカ病院 🏥");
  });

  it("accepts exactly 120 characters and refuses 121, with the database's wording", async () => {
    const { onAdd, onClose } = openNew();
    type("a".repeat(121));
    expect(screen.getByRole("alert").textContent).toBe(
      "Keep the location to 120 characters or fewer",
    );
    expect(
      (screen.getByRole("button", { name: "Save appointment" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    save();
    expect(onAdd).not.toHaveBeenCalled();
    type("a".repeat(120));
    expect(screen.queryByRole("alert")).toBeNull();
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdd.mock.calls[0][2]).toBe("a".repeat(120));
  });

  it("counts an emoji as one character, the way the database does (120 emoji pass, 121 do not)", async () => {
    const { onAdd, onClose } = openNew();
    type("🏥".repeat(121));
    expect(screen.getByRole("alert").textContent).toContain("120 characters");
    save();
    expect(onAdd).not.toHaveBeenCalled();
    type("🏥".repeat(120));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("120 of 120")).toBeTruthy();
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("counts CJK one per character too", async () => {
    const { onAdd, onClose } = openNew();
    type("病".repeat(120));
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdd.mock.calls[0][2]).toBe("病".repeat(120));
  });

  it("padding does not count against the limit: 120 characters with spaces around pass", async () => {
    const { onAdd, onClose } = openNew();
    type(`   ${"b".repeat(120)}   `);
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdd.mock.calls[0][2]).toBe("b".repeat(120));
  });

  it("shows the character count only when close to the limit", () => {
    openNew();
    type("a".repeat(99));
    expect(screen.queryByText(/ of 120/)).toBeNull();
    type("a".repeat(100));
    expect(screen.getByText("100 of 120")).toBeTruthy();
    type("a".repeat(120));
    expect(screen.getByText("120 of 120")).toBeTruthy();
  });

  it("a double tap on Save creates the event once", async () => {
    let finish!: (o: SaveOutcome) => void;
    const onAdd = vi.fn(() => new Promise<SaveOutcome>((r) => (finish = r)));
    const { onClose } = openNew({ onAdd });
    type("St. Luke's");
    const button = screen.getByRole("button", { name: "Save appointment" });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish(saved));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("is left out when the database has no location column", () => {
    openNew({ locationSupported: false });
    expect(screen.queryByLabelText("Location")).toBeNull();
  });

  it("when the create fails, the form stays with everything typed, and can be tried again", async () => {
    const onAdd = vi.fn().mockResolvedValueOnce({ kind: "failed" }).mockResolvedValueOnce(saved);
    const { onClose } = openNew({ onAdd });
    type("St. Luke's");
    save();
    await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1));
    expect(onClose).not.toHaveBeenCalled();
    expect(field().value).toBe("St. Luke's");
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Save appointment" }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    save();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onAdd).toHaveBeenCalledTimes(2);
  });
});

describe("new event: the location does not save", () => {
  const failed = (message = FORBIDDEN): SaveOutcome => ({
    kind: "location-failed",
    appointmentId: "new-1",
    message,
  });

  it("says plainly the event was saved but not the location, and keeps the dialog open", async () => {
    const { onClose } = openNew({ onAdd: vi.fn().mockResolvedValue(failed()) });
    type("St. Luke's");
    save();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The event was saved, but its location was not.");
    expect(alert.textContent).toContain(FORBIDDEN);
    expect(onClose).not.toHaveBeenCalled();
    // Only the location can be tried again: the event cannot be created twice from here.
    expect(screen.queryByRole("button", { name: "Save appointment" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save location" })).toBeTruthy();
  });

  it("Save location retries only the location, on the same event, and closes when it works", async () => {
    const onAdd = vi.fn().mockResolvedValue(failed());
    const { onClose, onSetLocation } = openNew({ onAdd });
    type("St. Luke's");
    save();
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Save location" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onSetLocation).toHaveBeenCalledWith("new-1", "St. Luke's");
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("a second failure keeps the dialog open with the new reason, and a double tap retries once", async () => {
    let finish!: (o: SaveOutcome) => void;
    const onSetLocation = vi.fn(() => new Promise<SaveOutcome>((r) => (finish = r)));
    const { onClose } = openNew({ onAdd: vi.fn().mockResolvedValue(failed()), onSetLocation });
    type("St. Luke's");
    save();
    await screen.findByRole("alert");
    const retry = screen.getByRole("button", { name: "Save location" });
    fireEvent.click(retry);
    fireEvent.click(retry);
    expect(onSetLocation).toHaveBeenCalledTimes(1);
    await act(async () => finish(failed("Appointment not found")));
    expect(screen.getByRole("alert").textContent).toContain("Appointment not found");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("the retry can clear the location by emptying the field", async () => {
    const { onClose, onSetLocation } = openNew({ onAdd: vi.fn().mockResolvedValue(failed()) });
    type("St. Luke's");
    save();
    await screen.findByRole("alert");
    fireEvent.change(field(), { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "Save location" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSetLocation).toHaveBeenCalledWith("new-1", null);
  });

  it("Close leaves the event as created without asking for anything more", async () => {
    const { onClose } = openNew({ onAdd: vi.fn().mockResolvedValue(failed()) });
    type("x");
    save();
    await screen.findByRole("alert");
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[1]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

const appt = (over: Partial<Appointment> = {}): Appointment => ({
  id: "a1",
  title: "Pedia check-up",
  date: "2026-12-05",
  time: "3:00 PM",
  ...over,
});

function openEdit(a: Appointment, over: Partial<Parameters<typeof EditAppointmentModal>[0]> = {}) {
  const onSave = vi.fn().mockResolvedValue(saved);
  const onClose = vi.fn();
  const onSetLocation = vi.fn().mockResolvedValue(saved);
  render(
    <EditAppointmentModal
      appointment={a}
      onClose={onClose}
      onSave={onSave}
      onSetLocation={onSetLocation}
      {...over}
    />,
  );
  return { onSave, onClose, onSetLocation };
}
const saveChanges = () => fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

describe("edit event: the Location field", () => {
  it("starts with the stored location", () => {
    openEdit(appt({ location: "St. Luke's" }));
    expect(field().value).toBe("St. Luke's");
  });

  it("sends no location when it did not change (the function must not be called)", async () => {
    const { onSave, onClose } = openEdit(appt({ location: "St. Luke's" }));
    fireEvent.change(screen.getByDisplayValue("Pedia check-up"), { target: { value: "Pedia" } });
    saveChanges();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][0].title).toBe("Pedia");
    expect(onSave.mock.calls[0][1]).toBeUndefined();
  });

  it("adding spaces around the same location is not a change", async () => {
    const { onSave, onClose } = openEdit(appt({ location: "St. Luke's" }));
    type("  St. Luke's ");
    saveChanges();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][1]).toBeUndefined();
  });

  it("a new value is sent trimmed", async () => {
    const { onSave, onClose } = openEdit(appt({ location: "St. Luke's" }));
    type(" At home ");
    saveChanges();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][1]).toBe("At home");
  });

  it("emptying it clears it (null), and spaces only clear it too", async () => {
    const first = openEdit(appt({ location: "St. Luke's" }));
    type("");
    saveChanges();
    await waitFor(() => expect(first.onClose).toHaveBeenCalled());
    expect(first.onSave.mock.calls[0][1]).toBeNull();
    cleanup();
    const second = openEdit(appt({ location: "St. Luke's" }));
    type("   ");
    saveChanges();
    await waitFor(() => expect(second.onClose).toHaveBeenCalled());
    expect(second.onSave.mock.calls[0][1]).toBeNull();
  });

  it("clearing an event that has none is not a change", async () => {
    const { onSave, onClose } = openEdit(appt());
    type("   ");
    saveChanges();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][1]).toBeUndefined();
  });

  it("refuses 121 characters and takes 120", async () => {
    const { onSave, onClose } = openEdit(appt());
    type("x".repeat(121));
    expect(
      (screen.getByRole("button", { name: "Save changes" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    saveChanges();
    expect(onSave).not.toHaveBeenCalled();
    type("x".repeat(120));
    saveChanges();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][1]).toBe("x".repeat(120));
  });

  it("a double tap on Save saves once", async () => {
    let finish!: (o: SaveOutcome) => void;
    const onSave = vi.fn(() => new Promise<SaveOutcome>((r) => (finish = r)));
    const { onClose } = openEdit(appt(), { onSave });
    type("At home");
    const button = screen.getByRole("button", { name: "Save changes" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => finish(saved));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("is left out when the database has no location column, and then never asks to change it", async () => {
    const { onSave, onClose } = openEdit(appt({ location: "St. Luke's" }), {
      locationSupported: false,
    });
    expect(screen.queryByLabelText("Location")).toBeNull();
    saveChanges();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave.mock.calls[0][1]).toBeUndefined();
  });

  it("a failed reschedule keeps the form open", async () => {
    const onSave = vi.fn().mockResolvedValue({ kind: "failed" });
    const { onClose } = openEdit(appt(), { onSave });
    type("At home");
    saveChanges();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onClose).not.toHaveBeenCalled();
    expect(field().value).toBe("At home");
  });

  it("when only the location is refused: says the changes were saved, retries just the location", async () => {
    const onSave = vi
      .fn()
      .mockResolvedValue({ kind: "location-failed", appointmentId: "a1", message: FORBIDDEN });
    const { onClose, onSetLocation } = openEdit(appt(), { onSave });
    type("At home");
    saveChanges();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Your changes were saved, but the location was not.");
    expect(alert.textContent).toContain(FORBIDDEN);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Save location" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSetLocation).toHaveBeenCalledWith("a1", "At home");
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
