// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppStoreContext } from "@/features/dashboard/app-store-context";

import { PlacesSection } from "./places-section";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

afterEach(cleanup);

function show({
  canEdit = true,
  detailAvailable = true,
  places = [
    { id: "p1", name: "St. Luke's BGC", detail: "Taguig" },
    { id: "p2", name: "Office", detail: null },
  ],
}: {
  canEdit?: boolean;
  detailAvailable?: boolean;
  places?: { id: string; name: string; detail: string | null }[];
} = {}) {
  const sharing = {
    available: true,
    family: [{ id: "h1", name: "My Household" }],
    places,
    placeDetailAvailable: detailAvailable,
    createPlace: vi.fn().mockResolvedValue({}),
    updatePlace: vi.fn().mockResolvedValue({}),
    deletePlace: vi.fn().mockResolvedValue(undefined),
  };
  render(
    <AppStoreContext.Provider value={{ sharing, session: { householdId: "h1" } } as never}>
      <PlacesSection canEdit={canEdit} />
    </AppStoreContext.Provider>,
  );
  return sharing;
}

describe("Places card (hm-36)", () => {
  it("shows each place's name and its detail as the second line, none when there is no detail", () => {
    show();
    const luke = screen.getByRole("button", { name: "Edit St. Luke's BGC" });
    expect(within(luke).getByText("Taguig")).toBeTruthy();
    const office = screen.getByRole("button", { name: "Edit Office" });
    expect(office.textContent).toBe("Office");
  });

  it("the household's own house is first, read-only, with just 'Your house' (it has no place row)", () => {
    show();
    const items = screen.getAllByRole("listitem");
    expect(items[0].textContent).toContain("My Household");
    expect(items[0].textContent).toContain("Your house");
    expect(within(items[0]).queryByRole("button")).toBeNull();
  });

  it("read-only roles see the detail but get no edit button, chevron or add row", () => {
    show({ canEdit: false });
    expect(screen.getByText("Taguig")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("tapping a place opens the sheet; saving sends its id, name and detail", async () => {
    const sharing = show();
    fireEvent.click(screen.getByRole("button", { name: "Edit St. Luke's BGC" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "St. Luke's" } });
    fireEvent.change(screen.getByLabelText(/^Details/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sharing.updatePlace).toHaveBeenCalledWith("p1", "St. Luke's", ""));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("removing from inside the sheet needs the confirm", async () => {
    const sharing = show();
    fireEvent.click(screen.getByRole("button", { name: "Edit Office" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Office" }));
    expect(sharing.deletePlace).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(sharing.deletePlace).toHaveBeenCalledWith("p2"));
  });

  it("without the column the sheet has no detail field and the new-place row has none either", () => {
    show({ detailAvailable: false });
    fireEvent.click(screen.getByRole("button", { name: "Edit Office" }));
    expect(screen.queryByLabelText(/^Details/)).toBeNull();
    cleanup();
    show({ detailAvailable: false });
    fireEvent.click(screen.getByRole("button", { name: "New place" }));
    expect(screen.queryByLabelText(/^Details/)).toBeNull();
  });

  it("a new place can carry a detail, or none", async () => {
    const sharing = show();
    fireEvent.click(screen.getByRole("button", { name: "New place" }));
    fireEvent.change(screen.getByLabelText("New place's name"), { target: { value: "School" } });
    fireEvent.change(screen.getByLabelText(/^Details/), { target: { value: "Katipunan" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(sharing.createPlace).toHaveBeenCalledWith("School", "Katipunan"));
    fireEvent.click(screen.getByRole("button", { name: "New place" }));
    fireEvent.change(screen.getByLabelText("New place's name"), { target: { value: "Lola's" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(sharing.createPlace).toHaveBeenLastCalledWith("Lola's", ""));
  });

  it("the new-place detail stops at 80 characters", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "New place" }));
    const detail = screen.getByLabelText(/^Details/) as HTMLInputElement;
    fireEvent.change(detail, { target: { value: "y".repeat(200) } });
    expect(detail.value).toHaveLength(80);
  });

  it("double tapping Add creates one place", async () => {
    let finish: () => void = () => {};
    const sharing = show();
    sharing.createPlace.mockImplementation(() => new Promise<void>((r) => (finish = r)));
    fireEvent.click(screen.getByRole("button", { name: "New place" }));
    fireEvent.change(screen.getByLabelText("New place's name"), { target: { value: "School" } });
    const add = screen.getByRole("button", { name: "Add" });
    fireEvent.click(add);
    fireEvent.click(add);
    fireEvent.keyDown(screen.getByLabelText("New place's name"), { key: "Enter" });
    expect(sharing.createPlace).toHaveBeenCalledTimes(1);
    finish();
  });
});
