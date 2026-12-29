// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Admin } from "../people.types";
import { ManagersSection } from "./managers-section";
import { revokeManagerInviteFn } from "../household.actions";

// Only the reload is replaced: the plan itself is the real store's.
const refreshPlan = vi.hoisted(() => vi.fn(async () => true));
vi.mock("@/features/plan/plan.store", async (original) => ({
  ...(await original<typeof import("@/features/plan/plan.store")>()),
  refreshPlan,
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("../household.actions", () => ({
  listManagerInvitesFn: vi.fn(async () => [
    { id: "inv1", code: "K7PQ2MXA", role: "remote_admin", expiresAt: "2026-10-10T00:00:00Z" },
  ]),
  createManagerInviteFn: vi.fn(),
  revokeManagerInviteFn: vi.fn(),
}));

const ben: Admin = {
  id: "u-ben",
  name: "Ben Reyes",
  short: "Ben",
  initials: "BR",
  type: "primary",
  location: "On-site",
};
const nora: Admin = {
  id: "u-nora",
  name: "Nora Reyes",
  short: "Nora",
  initials: "NR",
  type: "co",
  location: "On-site",
};
const fe: Admin = {
  id: "u-fe",
  name: "Lola Fe",
  short: "Lola",
  initials: "LF",
  type: "remote",
  location: "Remote",
};

const session = {
  admins: [ben, nora, fe],
  currentAdmin: ben,
  adminType: "primary" as Admin["type"],
  multiManager: true,
  token: "t",
  setManagerRole: vi.fn(async () => {}),
  removeManager: vi.fn(async () => {}),
  leaveHousehold: vi.fn(async () => {}),
  // Read by the plan's limit check on "Invite a manager".
  households: [],
};
let current = session;
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({ session: current, invites: { invites: [] } }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  current = session;
});

describe("ManagersSection", () => {
  it("lists every manager with their role", () => {
    render(<ManagersSection />);
    expect(screen.getByText("Ben Reyes")).toBeTruthy();
    expect(screen.getByText("Nora Reyes")).toBeTruthy();
    expect(screen.getByText("Lola Fe")).toBeTruthy();
    expect(screen.getAllByText("Remote manager").length).toBeGreaterThan(0);
  });

  it("gives the main manager the controls, and open codes", async () => {
    render(<ManagersSection />);
    const invite = screen.getByRole("button", { name: /Invite a manager/ });
    // The same apricot on phones and desktop.
    expect(invite.className.split(" ")).toContain("bg-apricot");
    expect(invite.className).not.toMatch(/apricot-deep|lg:bg-/);
    expect(screen.getAllByRole("button", { name: "Remove" })).toHaveLength(2);
    // Not for yourself.
    expect(screen.queryByLabelText("Ben Reyes's role")).toBeNull();
    await waitFor(() => expect(screen.getByText("K7PQ2MXA")).toBeTruthy());
  });

  it("asks before handing over primary, then hands it over", async () => {
    render(<ManagersSection />);
    fireEvent.click(screen.getAllByRole("button", { name: "Make main manager" })[0]);
    const prompt = screen.getByText(/Make Nora the main manager\? You'll become a co-manager/);
    expect(session.setManagerRole).not.toHaveBeenCalled();
    fireEvent.click(within(prompt).getByRole("button", { name: /Make main manager/ }));
    await waitFor(() =>
      expect(session.setManagerRole).toHaveBeenCalledWith("u-nora", "primary_manager"),
    );
  });

  it("asks before removing someone", async () => {
    render(<ManagersSection />);
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    const prompt = screen.getByText(/Take Lola off this household/);
    fireEvent.click(within(prompt).getByRole("button", { name: /Remove/ }));
    await waitFor(() => expect(session.removeManager).toHaveBeenCalledWith("u-fe"));
  });

  it("nobody can be made a remote manager; one from before can become a co-manager", async () => {
    render(<ManagersSection />);
    expect(screen.queryByLabelText("Nora Reyes's role")).toBeNull();
    const fe = screen.getByLabelText("Lola Fe's role") as HTMLSelectElement;
    expect(fe.value).toBe("remote_admin");
    fireEvent.change(fe, { target: { value: "remote_admin" } });
    expect(session.setManagerRole).not.toHaveBeenCalled();
    fireEvent.change(fe, { target: { value: "co_manager" } });
    await waitFor(() => expect(session.setManagerRole).toHaveBeenCalledWith("u-fe", "co_manager"));
  });

  it("an invite is for a co-manager, with no other role to pick", async () => {
    render(<ManagersSection />);
    fireEvent.click(screen.getByRole("button", { name: /Invite a manager/ }));
    const sheet = within(screen.getByRole("dialog"));
    expect(sheet.getByText("Co-manager")).toBeTruthy();
    expect(sheet.queryByText(/Remote manager/)).toBeNull();
    expect(sheet.queryByRole("radio")).toBeNull();
  });

  it("lets a co-manager leave, and nothing else", async () => {
    current = { ...session, currentAdmin: nora, adminType: "co" };
    render(<ManagersSection />);
    expect(screen.queryByRole("button", { name: /Invite a manager/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Leave household/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Leave$/ }));
    await waitFor(() => expect(session.leaveHousehold).toHaveBeenCalled());
  });

  it("offers nothing before the SQL is applied", () => {
    current = { ...session, admins: [ben], multiManager: false };
    render(<ManagersSection />);
    expect(screen.getByText("Ben Reyes")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Invite a manager/ })).toBeNull();
  });

  // The plan's count of co-managers comes from the database with the plan: not
  // read again, "Invite a manager" stayed off after a place opened (E1, 2026-12-13).
  it("reads the plan's count again once someone is removed, not before", async () => {
    let saved: () => void = () => {};
    session.removeManager.mockReturnValueOnce(new Promise<void>((r) => (saved = r)));
    render(<ManagersSection />);
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    const prompt = screen.getByText(/Take Lola off this household/);
    fireEvent.click(within(prompt).getByRole("button", { name: /Remove/ }));
    await waitFor(() => expect(session.removeManager).toHaveBeenCalled());
    expect(refreshPlan).not.toHaveBeenCalled();
    saved();
    await waitFor(() => expect(refreshPlan).toHaveBeenCalledTimes(1));
  });

  it("reads it again once an open code is cancelled", async () => {
    render(<ManagersSection />);
    await waitFor(() => expect(screen.getByText("K7PQ2MXA")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Cancel code" }));
    await waitFor(() => expect(revokeManagerInviteFn).toHaveBeenCalled());
    await waitFor(() => expect(refreshPlan).toHaveBeenCalledTimes(1));
  });

  it("leaves it alone when the removal is refused", async () => {
    session.removeManager.mockRejectedValueOnce(new Error("refused"));
    render(<ManagersSection />);
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]);
    const prompt = screen.getByText(/Take Lola off this household/);
    fireEvent.click(within(prompt).getByRole("button", { name: /Remove/ }));
    await waitFor(() => expect(session.removeManager).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(refreshPlan).not.toHaveBeenCalled();
  });
});
