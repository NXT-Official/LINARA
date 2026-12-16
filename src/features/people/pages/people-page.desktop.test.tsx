// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockMatchMedia } from "@/test/match-media";

// Boundaries only: the app stores and the plan store. The page itself is real; the sections
// that draw rows are stubs, so this pins which of them the page mounts, and where.
const stores = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/features/dashboard/app-store-context", () => ({ useAppStores: () => stores.current }));
const plan = vi.hoisted(() => ({
  current: { known: true, owner: true, live: true } as {
    known: boolean;
    owner: boolean;
    live: boolean;
  },
}));
vi.mock("@/features/plan/plan.store", () => ({ usePlan: () => plan.current }));
vi.mock("@/features/plan/components/plan-summary", () => ({
  PlanSummary: () => <p>Plan card stub</p>,
}));
vi.mock("@/features/leave/leave.actions", () => ({ setPayDaysPerYearFn: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/components/shared/screen-header", () => ({
  ScreenHeaderTitle: () => null,
  ScreenHeaderTabs: () => null,
}));
vi.mock("@/features/leave/components/leave-section", () => ({
  LeaveSection: ({ sideEnd }: { sideEnd?: ReactNode }) => <>{sideEnd}</>,
}));
vi.mock("@/features/sharing/components/places-section", () => ({
  PlacesSection: () => <p>Places stub</p>,
}));
vi.mock("@/features/sharing/components/shared-staff-section", () => ({
  SharedStaffSection: () => null,
}));
vi.mock("@/features/people/components/account-section", () => ({
  AccountSection: () => <p>Account stub</p>,
}));
vi.mock("@/features/people/components/managers-section", () => ({ ManagersSection: () => null }));
vi.mock("@/features/people/components/past-staff-section", () => ({
  PastStaffSection: () => null,
}));
vi.mock("@/features/people/components/people-section", () => ({
  PeopleSection: ({ sideEnd }: { sideEnd?: ReactNode }) => (
    <>
      <p>People stub</p>
      {sideEnd}
    </>
  ),
}));
vi.mock("@/features/people/components/stations-section", () => ({
  StationsSection: () => <p>Stations stub</p>,
}));
vi.mock("@/features/teams/components/teams-labels-section", () => ({
  TeamsLabelsSection: () => <p>Teams stub</p>,
}));

import { PeoplePage } from "./people-page";

const original = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = original;
  plan.current = { known: true, owner: true, live: true };
});

function setup(adminType: "primary" | "co" | "remote") {
  stores.current = {
    session: {
      token: "t",
      adminType,
      currentAdmin: { name: "Ana" },
      householdsLoaded: true,
      households: [],
      admins: [],
    },
    invites: { loaded: true, invites: [], helperProfiles: [] },
    teams: { available: true, loaded: true, refresh: async () => {} },
    stations: { loaded: true },
    sharing: { loaded: true },
    helpers: [],
    activeHelpers: [],
    employedHelpers: [],
    payslips: { payslips: [] },
    payPeriods: {},
    vales: { vales: [] },
    board: {},
    timeOff: { leave: [] },
    clock: { nowTs: Date.now() },
  };
}

const tabs = ["members", "stations", "leave"] as const;

describe("People: the Your plan card next to the side menu's plan block", () => {
  it.each(tabs)("desktop, plan owner: no Your plan card on %s, Your account stays once", (tab) => {
    mockMatchMedia(true);
    setup("primary");
    render(<PeoplePage tab={tab} onTabChange={() => {}} />);
    expect(screen.queryByText("Plan card stub")).toBeNull();
    expect(screen.getAllByText("Account stub")).toHaveLength(1);
  });

  it.each(tabs)(
    "desktop, live plan but not the owner: the card stays on %s (the menu shows no plan)",
    (tab) => {
      mockMatchMedia(true);
      plan.current = { known: true, owner: false, live: true };
      setup("primary");
      render(<PeoplePage tab={tab} onTabChange={() => {}} />);
      expect(screen.getAllByText("Plan card stub")).toHaveLength(1);
      expect(screen.getAllByText("Account stub")).toHaveLength(1);
    },
  );

  it("desktop, plan not live: only the main manager's menu shows a plan, so a co-manager keeps the card", () => {
    mockMatchMedia(true);
    plan.current = { known: true, owner: true, live: false };
    setup("co");
    render(<PeoplePage tab="members" onTabChange={() => {}} />);
    expect(screen.getAllByText("Plan card stub")).toHaveLength(1);
  });

  it("desktop, plan not live, main manager: the card is hidden", () => {
    mockMatchMedia(true);
    plan.current = { known: true, owner: false, live: false };
    setup("primary");
    render(<PeoplePage tab="members" onTabChange={() => {}} />);
    expect(screen.queryByText("Plan card stub")).toBeNull();
  });

  it.each(tabs)("phone: the card stays on %s, once", (tab) => {
    mockMatchMedia(false);
    setup("primary");
    render(<PeoplePage tab={tab} onTabChange={() => {}} />);
    expect(screen.getAllByText("Plan card stub")).toHaveLength(1);
    expect(screen.getAllByText("Account stub")).toHaveLength(1);
  });

  it("resizing from desktop to phone brings the card back, never twice", () => {
    const mm = mockMatchMedia(true);
    setup("primary");
    render(<PeoplePage tab="stations" onTabChange={() => {}} />);
    expect(screen.queryByText("Plan card stub")).toBeNull();
    mm.set(false);
    expect(screen.getAllByText("Plan card stub")).toHaveLength(1);
    expect(screen.getAllByText("Account stub")).toHaveLength(1);
    expect(screen.getAllByText("Stations stub")).toHaveLength(1);
  });
});

describe("People: Stations and teams columns (hm-36)", () => {
  it("desktop: Stations and your account on the left, Places then Teams on the right", () => {
    mockMatchMedia(true);
    setup("primary");
    render(<PeoplePage tab="stations" onTabChange={() => {}} />);
    const stations = screen.getByText("Stations stub");
    const account = screen.getByText("Account stub");
    const places = screen.getByText("Places stub");
    const teams = screen.getByText("Teams stub");
    const grid = stations.closest(".grid-cols-2");
    expect(grid).not.toBeNull();
    expect(grid?.className).toContain("gap-x-[22px]");
    const left = grid?.children[0];
    const right = grid?.children[1];
    expect(left?.contains(stations) && left.contains(account)).toBe(true);
    expect(right?.contains(places) && right.contains(teams)).toBe(true);
    expect(places.compareDocumentPosition(teams) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("phone keeps its order: stations, places, teams, then account", () => {
    mockMatchMedia(false);
    setup("primary");
    render(<PeoplePage tab="stations" onTabChange={() => {}} />);
    const order = ["Stations stub", "Places stub", "Teams stub", "Account stub"].map((x) =>
      screen.getByText(x),
    );
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
  });
});
