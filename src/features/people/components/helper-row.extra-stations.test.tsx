// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Invite } from "../people.types";
import { HelperRow } from "./helper-row";

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (m: string) => toastError(m), success: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const invite = (over: Partial<Invite> = {}): Invite => ({
  id: "h-1",
  code: "K7PQ2MXA",
  name: "Stella Reyes",
  station: "Yaya",
  employment: "live-in",
  shiftStart: "06:00",
  shiftEnd: "19:00",
  shift: "6:00 AM – 7:00 PM",
  restDay: "Sunday",
  wagePHP: 12000,
  phone: "",
  createdAt: 0,
  createdBy: "Ben",
  status: "active",
  flags: [],
  extraStations: [],
  ...over,
});

const STATIONS = ["Yaya", "Cook", "Laundry", "Driver", "House", "Gardener"];

const baseProps = () => ({
  canInvite: true,
  teamName: null,
  labels: [],
  selectable: false,
  selected: false,
  onSelect: vi.fn(),
  onShowCode: vi.fn(),
  onCancelInvite: vi.fn(),
  onEditWage: vi.fn(),
  onEnd: vi.fn(),
  onSetPantryRole: vi.fn(async () => {}),
  stations: STATIONS,
  onSetStation: vi.fn(async () => {}),
  onSetExtraStations: vi.fn(async () => {}),
});

const openSheet = () =>
  fireEvent.click(screen.getByRole("button", { name: /Account has been set-up|Invited/ }));
const sheet = () => within(screen.getByRole("dialog", { name: "Edit member" }));
const tag = (name: string) => sheet().getByRole("button", { name });
const save = () => sheet().getByRole("button", { name: "Save" }) as HTMLButtonElement;

describe("People roster row: extra stations", () => {
  it("shows each extra as a small chip, in order", () => {
    render(<HelperRow {...baseProps()} inv={invite({ extraStations: ["Driver", "Cook"] })} />);
    const chips = within(screen.getByTestId("extra-stations"));
    expect(chips.getByText("Driver")).toBeTruthy();
    expect(chips.getByText("Cook")).toBeTruthy();
    expect(screen.getByTestId("extra-stations").textContent).toBe("Also works asDriverCook");
  });

  it("shows nothing when there are none, or the database has no column yet", () => {
    const { unmount } = render(<HelperRow {...baseProps()} inv={invite()} />);
    expect(screen.queryByTestId("extra-stations")).toBeNull();
    unmount();
    render(<HelperRow {...baseProps()} inv={invite({ extraStations: undefined })} />);
    expect(screen.queryByTestId("extra-stations")).toBeNull();
  });

  it("keeps a very long station name inside the row", () => {
    const long = "Maintenance and grounds";
    render(<HelperRow {...baseProps()} inv={invite({ extraStations: [long] })} />);
    expect(screen.getByText(long).className).toContain("truncate");
  });
});

describe("Edit member: Also works as", () => {
  it("is not offered before the database has the column, or without a handler, or without rights", () => {
    const p = baseProps();
    const { unmount } = render(<HelperRow {...p} inv={invite({ extraStations: undefined })} />);
    openSheet();
    expect(sheet().queryByText("Also works as")).toBeNull();
    unmount();
    cleanup();
    render(<HelperRow {...p} onSetExtraStations={undefined} inv={invite()} />);
    openSheet();
    expect(sheet().queryByText("Also works as")).toBeNull();
    cleanup();
    render(<HelperRow {...p} canInvite={false} inv={invite()} />);
    openSheet();
    expect(sheet().queryByText("Also works as")).toBeNull();
  });

  it("explains it is a tag, and never offers the main station", () => {
    render(<HelperRow {...baseProps()} inv={invite()} />);
    openSheet();
    expect(
      sheet().getByText("Shown as a tag. Tasks and pay still follow the main role."),
    ).toBeTruthy();
    expect(sheet().queryByRole("button", { name: "Yaya" })).toBeNull();
    for (const name of ["Cook", "Laundry", "Driver", "House", "Gardener"]) {
      expect(tag(name).getAttribute("aria-pressed")).toBe("false");
    }
  });

  it("starts from the tags she has, and Save is off until something changes", () => {
    render(<HelperRow {...baseProps()} inv={invite({ extraStations: ["Driver"] })} />);
    openSheet();
    expect(tag("Driver").getAttribute("aria-pressed")).toBe("true");
    expect(save().disabled).toBe(true);
  });

  it("selects and deselects, and saves the array without touching the main station", async () => {
    const p = baseProps();
    render(<HelperRow {...p} inv={invite()} />);
    openSheet();
    fireEvent.click(tag("Driver"));
    fireEvent.click(tag("Cook"));
    expect(tag("Driver").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(tag("Cook"));
    expect(tag("Cook").getAttribute("aria-pressed")).toBe("false");
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(p.onSetExtraStations).toHaveBeenCalledWith(["Driver"]));
    expect(p.onSetStation).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("selecting then deselecting leaves nothing to save", () => {
    render(<HelperRow {...baseProps()} inv={invite()} />);
    openSheet();
    fireEvent.click(tag("Driver"));
    expect(save().disabled).toBe(false);
    fireEvent.click(tag("Driver"));
    expect(save().disabled).toBe(true);
  });

  it("removing her last tag saves an empty list", async () => {
    const p = baseProps();
    render(<HelperRow {...p} inv={invite({ extraStations: ["Driver"] })} />);
    openSheet();
    fireEvent.click(tag("Driver"));
    fireEvent.click(save());
    await waitFor(() => expect(p.onSetExtraStations).toHaveBeenCalledWith([]));
  });

  it("allows at most 4: the rest are switched off, and one can be freed", () => {
    render(<HelperRow {...baseProps()} inv={invite()} />);
    openSheet();
    for (const name of ["Cook", "Laundry", "Driver", "House"]) fireEvent.click(tag(name));
    const fifth = tag("Gardener") as HTMLButtonElement;
    expect(fifth.disabled).toBe(true);
    fireEvent.click(fifth);
    expect(fifth.getAttribute("aria-pressed")).toBe("false");
    expect(sheet().getByText("Up to 4 extra roles.")).toBeTruthy();
    // A chosen one stays switchable, so one can be swapped.
    fireEvent.click(tag("House"));
    expect(fifth.disabled).toBe(false);
    fireEvent.click(fifth);
    expect(fifth.getAttribute("aria-pressed")).toBe("true");
  });

  it("a main station picked in the same save is never sent as a tag", async () => {
    const p = baseProps();
    render(<HelperRow {...p} inv={invite({ extraStations: ["Driver", "Cook"] })} />);
    openSheet();
    fireEvent.change(sheet().getByLabelText("Station"), { target: { value: "Driver" } });
    // Driver is now the main station: no longer offered as a tag.
    expect(sheet().queryByRole("button", { name: "Driver" })).toBeNull();
    expect(tag("Yaya")).toBeTruthy();
    fireEvent.click(save());
    await waitFor(() => expect(p.onSetStation).toHaveBeenCalledWith("Driver"));
    await waitFor(() => expect(p.onSetExtraStations).toHaveBeenCalledWith(["Cook"]));
  });

  it("saves once on a double tap", async () => {
    let release: () => void = () => {};
    const p = baseProps();
    p.onSetExtraStations = vi.fn(() => new Promise<void>((r) => (release = r)));
    render(<HelperRow {...p} inv={invite()} />);
    openSheet();
    fireEvent.click(tag("Driver"));
    fireEvent.click(save());
    fireEvent.click(save());
    expect(p.onSetExtraStations).toHaveBeenCalledTimes(1);
    release();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps the sheet open, with the error, when saving fails", async () => {
    const p = baseProps();
    p.onSetExtraStations = vi.fn(async () => {
      throw new Error('There\'s no station called "Driver" in this household');
    });
    render(<HelperRow {...p} inv={invite()} />);
    openSheet();
    fireEvent.click(tag("Driver"));
    fireEvent.click(save());
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringContaining("Driver")));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(tag("Driver").getAttribute("aria-pressed")).toBe("true");
  });

  it("a roster refresh with the same tags doesn't wipe a draft in progress", () => {
    const p = baseProps();
    const { rerender } = render(<HelperRow {...p} inv={invite({ extraStations: ["Cook"] })} />);
    openSheet();
    fireEvent.click(tag("Driver"));
    rerender(<HelperRow {...p} inv={invite({ extraStations: ["Cook"] })} />);
    expect(tag("Driver").getAttribute("aria-pressed")).toBe("true");
  });
});
