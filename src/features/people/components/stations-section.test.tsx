// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StationsSection } from "./stations-section";

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (m: string) => toastError(m), success: vi.fn() } }));

const store = {
  available: true,
  stations: [
    { id: "s1", name: "Cook", inUse: 2 },
    { id: "s2", name: "Driver", inUse: 1 },
    { id: "s3", name: "Garden", inUse: 0 },
  ],
  create: vi.fn(async (_n: string) => {}),
  rename: vi.fn(async (_id: string, _n: string) => {}),
  remove: vi.fn(async (_id: string) => {}),
};
let current: typeof store = store;
let pendingInvites: { status: string; station: string }[] = [];
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({ stations: current, invites: { invites: pendingInvites } }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  current = store;
  pendingInvites = [];
});

describe("StationsSection", () => {
  it("lists each station with how many people are on it", () => {
    render(<StationsSection canEdit />);
    expect(screen.getByText("Cook")).toBeTruthy();
    expect(screen.getByText("2 Members")).toBeTruthy();
    expect(screen.getByText("1 Member")).toBeTruthy();
    expect(screen.getByText("Assign a member")).toBeTruthy();
    expect(screen.queryByText("Pending")).toBeNull();
  });

  it("marks a station with someone who has not accepted yet as Pending", () => {
    pendingInvites = [
      { status: "pending", station: "Driver" },
      { status: "active", station: "Cook" },
    ];
    render(<StationsSection canEdit />);
    expect(screen.getAllByText("Pending")).toHaveLength(1);
    expect(screen.getByText("1 Member").parentElement?.textContent).toContain("Pending");
  });

  it("is read-only without edit rights", () => {
    render(<StationsSection canEdit={false} />);
    expect(screen.queryByRole("button", { name: /New station/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Cook/ })).toBeNull();
  });

  it("is read-only before the stations SQL is applied", () => {
    current = { ...store, available: false };
    render(<StationsSection canEdit />);
    expect(screen.getByText("Cook")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /New station/ })).toBeNull();
  });

  it("will not add an empty or blank name", () => {
    render(<StationsSection canEdit />);
    fireEvent.click(screen.getByRole("button", { name: /New station/ }));
    const add = screen.getByRole("button", { name: "Add" }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("New station's name"), { target: { value: "   " } });
    expect(add.disabled).toBe(true);
    fireEvent.keyDown(screen.getByLabelText("New station's name"), { key: "Enter" });
    expect(store.create).not.toHaveBeenCalled();
  });

  it("adds a station once, even on a double tap", async () => {
    let release: () => void = () => {};
    store.create.mockImplementationOnce(() => new Promise<void>((r) => (release = r)));
    render(<StationsSection canEdit />);
    fireEvent.click(screen.getByRole("button", { name: /New station/ }));
    fireEvent.change(screen.getByLabelText("New station's name"), {
      target: { value: "Gardener" },
    });
    const add = screen.getByRole("button", { name: "Add" });
    await act(async () => {
      fireEvent.click(add);
      fireEvent.click(add);
    });
    expect(store.create).toHaveBeenCalledTimes(1);
    expect(store.create).toHaveBeenCalledWith("Gardener");
    await act(async () => release());
  });

  it("says why a station in use cannot be removed instead of removing it", () => {
    render(<StationsSection canEdit />);
    fireEvent.click(screen.getByRole("button", { name: /Cook/ }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Cook" }));
    expect(screen.getByText(/2 people are on it/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(store.remove).not.toHaveBeenCalled();
  });

  it("asks before removing an empty station, then removes it", async () => {
    render(<StationsSection canEdit />);
    fireEvent.click(screen.getByRole("button", { name: /Garden/ }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Garden" }));
    expect(store.remove).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    });
    expect(store.remove).toHaveBeenCalledWith("s3");
  });

  it("keeps the station when the person says keep", () => {
    render(<StationsSection canEdit />);
    fireEvent.click(screen.getByRole("button", { name: /Garden/ }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Garden" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(store.remove).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Remove Garden" })).toBeTruthy();
  });

  it("renames with the typed name and shows a failure as a toast, staying in edit", async () => {
    store.rename.mockRejectedValueOnce(new Error("name taken"));
    render(<StationsSection canEdit />);
    fireEvent.click(screen.getByRole("button", { name: /Cook/ }));
    fireEvent.change(screen.getByLabelText("Rename Cook"), { target: { value: "Chef 厨师" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    });
    expect(store.rename).toHaveBeenCalledWith("s1", "Chef 厨师");
    expect(toastError).toHaveBeenCalledWith("name taken");
    expect(screen.getByLabelText("Rename Cook")).toBeTruthy();
  });

  it("will not remove the only station left", () => {
    current = { ...store, stations: [{ id: "s3", name: "Garden", inUse: 0 }] };
    render(<StationsSection canEdit />);
    fireEvent.click(screen.getByRole("button", { name: /Garden/ }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Garden" }));
    expect(screen.getByText("A household needs at least one station.")).toBeTruthy();
  });

  it("truncates a very long station name on one line", () => {
    const long = "Gardener and pool cleaner ".repeat(10).trim();
    current = { ...store, stations: [{ id: "x", name: long, inUse: 0 }] };
    render(<StationsSection canEdit />);
    expect(screen.getByText(long).className).toContain("truncate");
  });
});
