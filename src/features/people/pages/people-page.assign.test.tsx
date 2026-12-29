// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockMatchMedia } from "@/test/match-media";

// "Assign member to station" on Stations opens Members with the list marked.
// Boundaries only: the stores. The page, Stations and Members are the real ones.
const stores = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/features/dashboard/app-store-context", () => ({ useAppStores: () => stores.current }));
vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));
vi.mock("@/features/plan/plan.store", () => ({
  usePlan: () => ({ known: true, owner: true, live: true }),
}));
vi.mock("@/features/plan/hooks/use-can-add", () => ({ useCanAdd: () => ({ ok: true }) }));
vi.mock("@/features/plan/components/plan-gate", () => ({ LimitNotice: () => null }));
vi.mock("@/features/plan/components/plan-summary", () => ({ PlanSummary: () => null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/components/shared/screen-header", () => ({
  ScreenHeaderTitle: () => null,
  ScreenHeaderTabs: ({
    tabs,
    onChange,
  }: {
    tabs: { key: string }[];
    onChange: (k: string) => void;
  }) =>
    tabs.map((t) => (
      <button key={t.key} onClick={() => onChange(t.key)}>
        tab {t.key}
      </button>
    )),
}));
vi.mock("@/features/teams/hooks/use-staff-scope", () => ({
  useStaffScope: () => ({ show: false, apply: <T,>(x: T) => x }),
}));
vi.mock("@/features/sharing/components/places-section", () => ({ PlacesSection: () => null }));
vi.mock("@/features/sharing/components/shared-staff-section", () => ({
  SharedStaffSection: () => null,
}));
vi.mock("@/features/teams/components/teams-labels-section", () => ({
  TeamsLabelsSection: () => null,
}));
vi.mock("@/features/people/components/account-section", () => ({ AccountSection: () => null }));
vi.mock("@/features/people/components/managers-section", () => ({ ManagersSection: () => null }));
vi.mock("@/features/people/components/past-staff-section", () => ({
  PastStaffSection: () => null,
}));

import { PeoplePage } from "./people-page";
import type { PeopleTab } from "../people-tabs";

const rosa = {
  id: "h1",
  helperId: "h1",
  name: "Rosa",
  claimedName: "Rosa",
  station: "Cook",
  employment: "live-in",
  shift: "06:00 - 19:00",
  restDay: "Sunday",
  status: "active",
  flags: [],
  code: "ABC",
};

function setup(adminType = "primary", invites: object[] = [rosa]) {
  stores.current = {
    session: {
      token: "t",
      adminType,
      currentAdmin: { name: "Ana" },
      householdsLoaded: true,
      households: [],
      admins: [],
    },
    invites: { loaded: true, invites, helperProfiles: [] },
    teams: { available: false, loaded: true, teamById: new Map(), labelsOf: () => [] },
    stations: {
      loaded: true,
      available: true,
      names: ["Cook"],
      stations: [{ id: "s1", name: "Cook", inUse: invites.length }],
    },
    sharing: { loaded: true, householdsOf: () => [], family: [] },
    helpers: [],
    activeHelpers: [],
    employedHelpers: [],
    payslips: { payslips: [] },
    payPeriods: { byHelper: {} },
    vales: { vales: [] },
    board: {},
    timeOff: { leave: [] },
    clock: { nowTs: Date.now() },
  };
}
function Page({ start = "stations" as PeopleTab }) {
  const [tab, setTab] = useState<PeopleTab>(start);
  return <PeoplePage tab={tab} onTabChange={setTab} />;
}
const HINT = /tap a member/i;
const marked = () => document.querySelector("[data-pick-for-station]");

const original = window.matchMedia;
const scroll = vi.fn();
Element.prototype.scrollIntoView = scroll;
afterEach(() => {
  cleanup();
  scroll.mockClear();
  window.matchMedia = original;
});

describe.each([
  ["phone", false],
  ["desktop", true],
])("Assign member to station, %s", (_, desktop) => {
  it("opens Members with the list marked and in view, and clears once another tab is opened", () => {
    mockMatchMedia(desktop);
    setup();
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Assign member to station" }));
    expect(marked()?.textContent).toContain("Rosa");
    expect(marked()?.textContent).toMatch(HINT);
    expect(scroll).toHaveBeenCalled();
    fireEvent.click(screen.getByText("tab stations"));
    fireEvent.click(screen.getByText("tab members"));
    expect(screen.getByText("Rosa")).toBeTruthy();
    expect(marked()).toBeNull();
  });

  it("marks nothing when Members is opened the usual way", () => {
    mockMatchMedia(desktop);
    setup();
    render(<Page start="members" />);
    expect(screen.getByText("Rosa")).toBeTruthy();
    expect(marked()).toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it("asks for no tap when there is nobody to tap", () => {
    mockMatchMedia(desktop);
    setup("primary", []);
    render(<Page />);
    fireEvent.click(screen.getByRole("button", { name: "Assign member to station" }));
    expect(marked()).toBeNull();
    expect(screen.queryByText(HINT)).toBeNull();
  });

  it("isn't offered to a remote manager, who can't change stations", () => {
    mockMatchMedia(desktop);
    setup("remote");
    render(<Page />);
    expect(screen.queryByRole("button", { name: /Assign member/ })).toBeNull();
  });
});
