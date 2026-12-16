// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockMatchMedia } from "@/test/match-media";

import type { Invite } from "../people.types";
import { HelperRow } from "./helper-row";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const original = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = original;
  vi.clearAllMocks();
});

const invite = (over: Partial<Invite> = {}): Invite => ({
  id: "h-1",
  code: "K7PQ2MXA",
  name: "Rosa Dela Cruz",
  station: "Cook",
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
  ...over,
});

const props = () => ({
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
  onEditTeam: vi.fn(),
});

const open = () =>
  fireEvent.click(screen.getByRole("button", { name: /Account has been set-up|Invited/ }));
const dialog = () => screen.getByRole("dialog", { name: "Edit member" });

describe("Edit member: the destructive action", () => {
  it("desktop, claimed member: Remove from household is the last row, centred, under a divider", async () => {
    mockMatchMedia(true);
    const p = props();
    render(<HelperRow {...p} inv={invite()} />);
    open();
    await waitFor(() => expect(screen.queryByTestId("edit-member-footer")).not.toBeNull());
    const footer = screen.getByTestId("edit-member-footer");
    expect(footer.className).toContain("border-t");
    const remove = within(footer).getByRole("button", { name: /Remove from household/ });
    // Centred row (hm-35), and one copy only.
    expect(remove.parentElement?.className).toContain("justify-center");
    expect(remove.parentElement?.className).not.toContain("justify-end");
    expect(within(dialog()).getAllByRole("button", { name: /Remove from household/ })).toHaveLength(
      1,
    );
    // After the form: Teams & houses comes before the footer in the document.
    const teams = within(dialog()).getByRole("button", { name: /Teams/ });
    expect(teams.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(remove);
    expect(p.onEnd).not.toHaveBeenCalled(); // runs after the sheet has closed, as before
    await waitFor(() => expect(p.onEnd).toHaveBeenCalledTimes(1));
  });

  it("desktop, pending invite: Cancel invite sits in the footer and keeps its confirm step", async () => {
    mockMatchMedia(true);
    const p = props();
    render(<HelperRow {...p} inv={invite({ status: "pending" })} />);
    open();
    await waitFor(() => expect(screen.queryByTestId("edit-member-footer")).not.toBeNull());
    const footer = screen.getByTestId("edit-member-footer");
    fireEvent.click(within(footer).getByRole("button", { name: "Cancel invite" }));
    // Nothing is cancelled by the first tap; the confirm is in the footer too.
    expect(p.onCancelInvite).not.toHaveBeenCalled();
    const confirm = within(screen.getByTestId("edit-member-footer")).getByRole("alert");
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel invite" }));
    await waitFor(() => expect(p.onCancelInvite).toHaveBeenCalledTimes(1));
  });

  it("desktop, no manage rights: no footer and no destructive button", async () => {
    mockMatchMedia(true);
    render(<HelperRow {...props()} canInvite={false} inv={invite()} />);
    open();
    await screen.findByRole("dialog", { name: "Edit member" });
    expect(screen.queryByTestId("edit-member-footer")).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove from household/ })).toBeNull();
  });

  it("phone: no footer; the button stays centred under the station field", () => {
    mockMatchMedia(false);
    render(<HelperRow {...props()} inv={invite()} />);
    open();
    expect(screen.queryByTestId("edit-member-footer")).toBeNull();
    const remove = within(dialog()).getByRole("button", { name: /Remove from household/ });
    expect(remove.parentElement?.className).toContain("justify-center");
  });

  it("resizing from desktop to phone moves it back, never rendering two copies", async () => {
    const mm = mockMatchMedia(true);
    render(<HelperRow {...props()} inv={invite()} />);
    open();
    await waitFor(() => expect(screen.queryByTestId("edit-member-footer")).not.toBeNull());
    mm.set(false);
    expect(screen.queryByTestId("edit-member-footer")).toBeNull();
    expect(within(dialog()).getAllByRole("button", { name: /Remove from household/ })).toHaveLength(
      1,
    );
  });
});
