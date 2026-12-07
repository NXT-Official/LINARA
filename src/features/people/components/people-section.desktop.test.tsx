// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockMatchMedia } from "@/test/match-media";

import type { Invite } from "../people.types";
import { PeopleSection } from "./people-section";
import { StationsSection } from "./stations-section";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));
const stationStore = vi.hoisted(() => ({
  available: true,
  names: ["Cook", "Yaya"],
  stations: [{ id: "s1", name: "Cook", inUse: 1 }],
  setHelperStation: vi.fn(),
  setHelperEmployment: vi.fn(),
  create: vi.fn(),
}));
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({
    teams: { available: false, teamById: new Map(), labelsOf: () => [] },
    sharing: { householdsOf: () => [], family: [] },
    stations: stationStore,
    invites: { invites: [] },
  }),
}));
vi.mock("@/features/teams/hooks/use-staff-scope", () => ({
  useStaffScope: () => ({ show: false, apply: <T,>(x: T) => x }),
}));
vi.mock("@/features/plan/hooks/use-can-add", () => ({ useCanAdd: () => ({ ok: true }) }));
vi.mock("@/features/plan/components/plan-gate", () => ({ LimitNotice: () => null }));

const original = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = original;
  vi.clearAllMocks();
});

const invite = (over: Partial<Invite> = {}): Invite => ({
  id: "h-1",
  code: "K7PQ2MXA",
  name: "Nena",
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
  expiresAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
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

const card = (el: HTMLElement) => el.closest("[class*='bg-card']") as HTMLElement;

describe("Members on desktop (hm-47)", () => {
  it("one Members card holds its heading, ?, one Invite a member, and the rows with no card inside", () => {
    mockMatchMedia(true);
    render(
      <PeopleSection
        {...base}
        invites={[invite(), invite({ id: "h-2", name: "Lourdes", status: "active", code: "" })]}
      />,
    );
    const members = card(screen.getByRole("heading", { name: "Members" }));
    expect(within(members).getAllByRole("button", { name: /Invite a member/ })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /Invite a member/ })).toHaveLength(1);
    // The description moved into the "?" bubble.
    expect(within(members).getByRole("button", { name: "About Members" })).toBeTruthy();
    expect(screen.queryByText("View your members by station/role.")).toBeNull();
    // Rows are plain rows inside this card: the nearest card of a row is the Members card.
    expect(card(within(members).getByText("Lourdes"))).toBe(members);
    // Pending: "Has not accepted yet" is the status line, said once, with no pill beside it.
    expect(within(members).getAllByText("Has not accepted yet")).toHaveLength(1);
    expect(
      within(members).getByRole("button", { name: /Nena.*Invited.*Has not accepted yet/ }),
    ).toBeTruthy();
  });

  it("empty: the only Invite a member button is in the dashed block, not in the heading", () => {
    mockMatchMedia(true);
    render(<PeopleSection {...base} invites={[]} />);
    const buttons = screen.getAllByRole("button", { name: /Invite a member/ });
    expect(buttons).toHaveLength(1);
    const members = card(screen.getByRole("heading", { name: "Members" }));
    const dashed = members.querySelector(".border-dashed") as HTMLElement;
    expect(dashed).not.toBeNull();
    expect(dashed.contains(buttons[0])).toBe(true);
  });

  it("empty and not allowed to invite: no button at all", () => {
    mockMatchMedia(true);
    render(<PeopleSection {...base} canInvite={false} invites={[]} />);
    expect(screen.queryByRole("button", { name: /Invite a member/ })).toBeNull();
  });

  it("phone: an empty list still shows the heading button and the block's button, as before", () => {
    mockMatchMedia(false);
    render(<PeopleSection {...base} invites={[]} />);
    expect(screen.getAllByRole("button", { name: /Invite a member/ })).toHaveLength(2);
  });

  it("Unused invite codes is its own card with a ?, the name, the code and one Copy", () => {
    mockMatchMedia(true);
    render(
      <PeopleSection
        {...base}
        invites={[invite({ name: "Nena Santos Dela Cruz-Villanueva the Third" })]}
      />,
    );
    const codes = card(screen.getByRole("heading", { name: "Unused invite codes" }));
    expect(within(codes).getByRole("button", { name: "About Unused invite codes" })).toBeTruthy();
    expect(within(codes).getByText("K7PQ2MXA")).toBeTruthy();
    expect(within(codes).getAllByRole("button", { name: /Copy/ })).toHaveLength(1);
    expect(codes.textContent).toContain("Nena Santos Dela Cruz-Villanueva the Third");
    // Not inside the Members card.
    expect(codes).not.toBe(card(screen.getByRole("heading", { name: "Members" })));
  });

  it("no open codes: no Unused invite codes card", () => {
    mockMatchMedia(true);
    render(<PeopleSection {...base} invites={[invite({ status: "active", code: "" })]} />);
    expect(screen.queryByRole("heading", { name: "Unused invite codes" })).toBeNull();
  });
});

describe("Stations on desktop (hm-36)", () => {
  it("one card; Learn more replaces the note, which stays reachable in its bubble", () => {
    mockMatchMedia(true);
    render(<StationsSection canEdit />);
    const stations = card(screen.getByRole("heading", { name: "Stations" }));
    expect(within(stations).getByRole("button", { name: "About Stations" })).toBeTruthy();
    expect(within(stations).getAllByRole("button", { name: /Learn more/i })).toHaveLength(1);
    expect(within(stations).getAllByRole("button", { name: /New station/ })).toHaveLength(1);
    expect(stations.textContent).not.toContain("Add new stations like Gardener");
    expect(card(within(stations).getByText("Cook"))).toBe(stations);
  });

  it("phone: the note is printed under the card, with no Learn more", () => {
    mockMatchMedia(false);
    render(<StationsSection canEdit />);
    expect(screen.getByText(/Add new stations like Gardener/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Learn more/i })).toBeNull();
  });
});

export type { Invite };
