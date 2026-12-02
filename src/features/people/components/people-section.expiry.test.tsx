// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setHouseholdTimeZone } from "@/lib/time";

import type { Invite } from "../people.types";
import { PeopleSection } from "./people-section";

const toastError = vi.fn();
vi.mock("sonner", () => ({
  toast: { error: (m: string) => toastError(m), success: vi.fn() },
}));

// Nothing here talks to the database; the imports just must not build a client.
vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));

// The page's stores and the plan gate are the section's surroundings, not what is tested here.
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({
    teams: { available: false, teamById: new Map(), labelsOf: () => [] },
    sharing: { householdsOf: () => [], family: [] },
    stations: {
      names: ["Cook", "Yaya"],
      available: false,
      setHelperStation: vi.fn(),
      setHelperEmployment: vi.fn(),
      create: vi.fn(),
    },
  }),
}));
vi.mock("@/features/teams/hooks/use-staff-scope", () => ({
  useStaffScope: () => ({ show: false, apply: <T,>(x: T) => x }),
}));
vi.mock("@/features/plan/hooks/use-can-add", () => ({ useCanAdd: () => ({ ok: true }) }));
vi.mock("@/features/plan/components/plan-gate", () => ({ LimitNotice: () => null }));

const NOW = new Date("2026-12-02T04:00:00Z");
const DAY = 86_400_000;
const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  setHouseholdTimeZone("UTC");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  setHouseholdTimeZone(null);
});

const invite = (over: Partial<Invite> = {}): Invite => ({
  id: "h-1",
  code: "AAAAAA",
  name: "Ana",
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
  status: "pending",
  flags: [],
  ...over,
});

const base = {
  canInvite: true,
  onInvite: vi.fn(),
  onCancelInvite: vi.fn(),
  onUpdateWage: vi.fn(),
  payPeriods: { byHelper: {} } as never,
  onSetPantryRole: vi.fn(),
  helpers: [],
  activeHelpers: [],
  token: "t",
  onEndEmployment: vi.fn(),
};

const five = [
  invite({ id: "a", name: "Ana", code: "AAAAAA", expiresAt: at(7 * DAY) }),
  invite({ id: "b", name: "Bea", code: "BBBBBB", expiresAt: at(DAY) }),
  invite({ id: "c", name: "Cora", code: "CCCCCC", expiresAt: at(3_600_000) }),
  invite({ id: "d", name: "Dina", code: "DDDDDD", expiresAt: at(-1000) }),
  invite({ id: "e", name: "Ella", code: "EEEEEE", expiresAt: null }),
];

const renewButtons = () => screen.queryAllByRole("button", { name: /^Renew the code for/ });
const copyButton = (name: string) =>
  screen.queryByRole("button", { name: `Copy code for ${name}` });

describe("Unused invite codes: expiry", () => {
  it("says when each code runs out, on the household's clock, and nothing for no expiry", () => {
    render(<PeopleSection {...base} invites={five} onRenewInvite={vi.fn()} />);
    expect(screen.getByText("expires in 7 days")).toBeTruthy();
    expect(screen.getByText("expires in 1 day")).toBeTruthy();
    expect(screen.getByText("expires today")).toBeTruthy();
    expect(screen.getByText("Expired")).toBeTruthy();
    // Ella (NULL) has a code row and no expiry words beside it.
    expect(screen.getByText("EEEEEE")).toBeTruthy();
    expect(screen.getAllByText(/^expires/)).toHaveLength(3);
  });

  it("an expired code gets Renew in place of Copy; every live one keeps Copy", () => {
    render(<PeopleSection {...base} invites={five} onRenewInvite={vi.fn()} />);
    expect(renewButtons().map((b) => b.getAttribute("aria-label"))).toEqual([
      "Renew the code for Dina",
    ]);
    expect(copyButton("Dina")).toBeNull();
    for (const n of ["Ana", "Bea", "Cora", "Ella"]) expect(copyButton(n)).toBeTruthy();
  });

  it("shows the expired word in rose", () => {
    render(<PeopleSection {...base} invites={five} onRenewInvite={vi.fn()} />);
    expect(screen.getByText("Expired").className).toContain("text-rose-ink");
    expect(screen.getByText("expires in 7 days").className).not.toContain("text-rose-ink");
  });

  it("a member whose invite ran out reads Invite expired in a rose pill, others still Has not accepted yet", () => {
    render(<PeopleSection {...base} invites={five} onRenewInvite={vi.fn()} />);
    const pill = screen.getByText("Invite expired");
    expect(pill.className).toContain("text-rose-ink");
    expect(screen.getAllByText("Has not accepted yet")).toHaveLength(4);
  });

  it("an accepted member shows no expiry, whatever the old column still holds", () => {
    render(
      <PeopleSection
        {...base}
        invites={[invite({ id: "z", name: "Zoe", status: "active", expiresAt: at(-DAY) })]}
        onRenewInvite={vi.fn()}
      />,
    );
    expect(screen.getByText("Account has been set-up")).toBeTruthy();
    expect(screen.queryByText("Invite expired")).toBeNull();
    expect(screen.queryByText("Expired")).toBeNull();
    expect(screen.queryByText("Unused invite codes")).toBeNull();
  });

  it("without the column (undefined) nothing about expiry shows: today's screen", () => {
    render(
      <PeopleSection
        {...base}
        invites={[invite({ expiresAt: undefined })]}
        onRenewInvite={vi.fn()}
      />,
    );
    expect(screen.queryByText(/^expires/)).toBeNull();
    expect(screen.queryByText("Expired")).toBeNull();
    expect(screen.getByText("Has not accepted yet")).toBeTruthy();
    expect(renewButtons()).toHaveLength(0);
    expect(copyButton("Ana")).toBeTruthy();
  });

  it("without the renew function (no handler) an expired code still reads Expired but offers no Renew", () => {
    render(<PeopleSection {...base} invites={five} />);
    expect(screen.getByText("Expired")).toBeTruthy();
    expect(renewButtons()).toHaveLength(0);
  });

  it("a role that cannot invite (remote manager, read only) gets no Renew, in the list or the sheet", () => {
    render(<PeopleSection {...base} canInvite={false} invites={five} onRenewInvite={vi.fn()} />);
    expect(renewButtons()).toHaveLength(0);
    fireEvent.click(screen.getAllByRole("button", { name: /Invited/ })[3]);
    const sheet = within(screen.getByRole("dialog", { name: "Edit member" }));
    expect(sheet.queryByRole("button", { name: "Renew invite code" })).toBeNull();
  });
});

describe("Renew", () => {
  it("fires once however many times it is tapped, is disabled while it runs, then shows the new code and expiry", async () => {
    let finish!: () => void;
    const onRenew = vi.fn(() => new Promise<void>((r) => (finish = r)));
    const { rerender } = render(<PeopleSection {...base} invites={five} onRenewInvite={onRenew} />);
    const button = screen.getByRole("button", { name: "Renew the code for Dina" });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);
    expect(onRenew).toHaveBeenCalledTimes(1);
    expect(onRenew).toHaveBeenCalledWith("d");
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish());
    // The store patched her row with what the database returned.
    rerender(
      <PeopleSection
        {...base}
        invites={five.map((i) =>
          i.id === "d" ? { ...i, code: "NEWCDE", expiresAt: at(7 * DAY) } : i,
        )}
        onRenewInvite={onRenew}
      />,
    );
    expect(screen.getByText("NEWCDE")).toBeTruthy();
    expect(screen.queryByText("DDDDDD")).toBeNull();
    expect(screen.queryByText("Expired")).toBeNull();
    expect(screen.getAllByText("expires in 7 days")).toHaveLength(2);
    expect(copyButton("Dina")).toBeTruthy();
    expect(renewButtons()).toHaveLength(0);
    expect(screen.queryByText("Invite expired")).toBeNull();
  });

  it("shows the database's message when it refuses, keeps the row as it was, and can be tried again", async () => {
    const onRenew = vi
      .fn()
      .mockRejectedValueOnce(
        new Error("Forbidden: only the main manager or a co-manager can renew an invite"),
      )
      .mockResolvedValueOnce(undefined);
    render(<PeopleSection {...base} invites={five} onRenewInvite={onRenew} />);
    const button = screen.getByRole("button", { name: "Renew the code for Dina" });
    fireEvent.click(button);
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Forbidden: only the main manager or a co-manager can renew an invite",
      ),
    );
    expect(screen.getByText("DDDDDD")).toBeTruthy();
    expect(screen.getByText("Expired")).toBeTruthy();
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(onRenew).toHaveBeenCalledTimes(2));
  });

  it.each([
    "Invite not found",
    "Only an invite nobody has claimed yet can be renewed",
    "Couldn't make a new code. Try again.",
    "Not authenticated",
  ])("passes through: %s", async (message) => {
    const onRenew = vi.fn().mockRejectedValue(new Error(message));
    render(<PeopleSection {...base} invites={five} onRenewInvite={onRenew} />);
    fireEvent.click(screen.getByRole("button", { name: "Renew the code for Dina" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith(message));
  });

  it("says something even when the failure has no message", async () => {
    const onRenew = vi.fn().mockRejectedValue("offline");
    render(<PeopleSection {...base} invites={five} onRenewInvite={onRenew} />);
    fireEvent.click(screen.getByRole("button", { name: "Renew the code for Dina" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't save that."));
  });
});

describe("Edit member sheet for an invite that ran out", () => {
  const openDina = () => {
    fireEvent.click(screen.getAllByRole("button", { name: /Invited/ })[3]);
    return within(screen.getByRole("dialog", { name: "Edit member" }));
  };

  it("says the code has expired, that it still counts towards the plan, and offers Renew", async () => {
    const onRenew = vi.fn().mockResolvedValue(undefined);
    render(<PeopleSection {...base} invites={five} onRenewInvite={onRenew} />);
    const sheet = openDina();
    expect(
      sheet.getByText("This code has expired and no longer works. Renew it to get a new code."),
    ).toBeTruthy();
    expect(
      sheet.getByText("An expired invite still counts towards your plan until you cancel it."),
    ).toBeTruthy();
    expect(sheet.getByRole("button", { name: "Show code" })).toBeTruthy();
    const renew = sheet.getByRole("button", { name: "Renew invite code" });
    fireEvent.click(renew);
    fireEvent.click(renew);
    expect(onRenew).toHaveBeenCalledTimes(1);
    expect(onRenew).toHaveBeenCalledWith("d");
    await waitFor(() => expect((renew as HTMLButtonElement).disabled).toBe(false));
  });

  it("a live code in the sheet says when it expires, with no Renew and no plan line", () => {
    render(<PeopleSection {...base} invites={five} onRenewInvite={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button", { name: /Invited/ })[0]);
    const sheet = within(screen.getByRole("dialog", { name: "Edit member" }));
    expect(sheet.getByText("This code expires in 7 days.")).toBeTruthy();
    expect(sheet.queryByRole("button", { name: "Renew invite code" })).toBeNull();
    expect(sheet.queryByText(/still counts towards your plan/)).toBeNull();
  });

  it("shows the Expired text and the plan line, but no Renew, when the function is missing", () => {
    render(<PeopleSection {...base} invites={five} />);
    const sheet = openDina();
    expect(sheet.queryByRole("button", { name: "Renew invite code" })).toBeNull();
  });
});
