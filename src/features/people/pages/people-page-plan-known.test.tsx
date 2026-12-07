// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// The servers are the boundary. The plan store, useTeams, PlanSummary and the
// page's own gating are real; the sections that only draw rows are stubs.
const billingServer = vi.hoisted(() => ({ getMyBillingFn: vi.fn() }));
vi.mock("@/features/plan/plan.actions", () => billingServer);
const teamsServer = vi.hoisted(() => ({ listTeamsAndLabelsFn: vi.fn() }));
vi.mock("@/features/teams/teams.actions", () => teamsServer);
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
const stores = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@/features/dashboard/app-store-context", () => ({ useAppStores: () => stores.current }));
vi.mock("@/features/leave/leave.actions", () => ({ setPayDaysPerYearFn: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/components/shared/screen-header", () => ({
  ScreenHeaderTitle: () => null,
  ScreenHeaderTabs: () => null,
}));
// The tab now receives the plan card and account as `sideEnd` and places them itself.
vi.mock("@/features/leave/components/leave-section", () => ({
  LeaveSection: ({ sideEnd }: { sideEnd?: ReactNode }) => <>{sideEnd}</>,
}));
vi.mock("@/features/sharing/components/places-section", () => ({
  PlacesSection: () => <p>Places stub</p>,
}));
vi.mock("@/features/sharing/components/shared-staff-section", () => ({
  SharedStaffSection: () => null,
}));
vi.mock("@/features/people/components/account-section", () => ({ AccountSection: () => null }));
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
  TeamsLabelsSection: () => <p>Teams and labels</p>,
}));

import { connectPlan, loadPlanFor } from "@/features/plan/plan.store";
import { useTeams } from "@/features/teams/hooks/use-teams";
import { PeoplePage } from "./people-page";

const SAVED = {
  available: true,
  teams: [{ id: "t1", name: "Kitchen" }],
  labels: [],
  assignments: [],
};
const answer = (planId: string) => ({
  missing: false,
  billing: {
    subscription: {
      planId,
      planVersion: 1,
      cycle: "monthly",
      addons: [],
      status: "active",
      cancelAtPeriodEnd: false,
      periodStart: null,
      periodEnd: null,
    },
    limits: { households: 1, kasambahay: 1, co_managers: 0 },
    usage: { households: 1, kasambahay: 1, co_managers: 0 },
    selection: null,
    payments: [],
    catalog: { plans: [], addons: [], switches: { staff_pay_hr: false } },
    testMode: true,
    owner: true,
    trialAvailable: false,
    paymentsOpen: true,
  },
});

/** Everything else on the page has loaded; only the plan is out. */
function Harness({ tab }: { tab: "members" | "stations" | "leave" }) {
  const teams = useTeams({ token: "t", ready: true, onRosterChange: async () => {} });
  stores.current = {
    session: {
      token: "t",
      adminType: "primary",
      currentAdmin: { name: "Ana" },
      householdsLoaded: true,
      households: [],
      admins: [],
    },
    invites: { loaded: true, invites: [], helperProfiles: [] },
    teams,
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
  return <PeoplePage tab={tab} onTabChange={() => {}} />;
}

function pending() {
  let resolve!: (v: unknown) => void;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(() => {
  cleanup();
  act(() => loadPlanFor(null));
  window.localStorage.clear();
  billingServer.getMyBillingFn.mockReset();
  teamsServer.listTeamsAndLabelsFn.mockReset();
});

describe("People does not show a plan it does not know", () => {
  it("stations tab: a skeleton, no plan name and no Teams and labels, while the plan is out", async () => {
    const read = pending();
    billingServer.getMyBillingFn.mockReturnValue(read.promise);
    teamsServer.listTeamsAndLabelsFn.mockResolvedValue(SAVED);
    let started!: Promise<boolean>;
    act(() => {
      started = connectPlan("u-page", "tok");
    });
    const { container } = render(<Harness tab="stations" />);
    await act(async () => {});
    expect(container.querySelector("[data-skeleton]")).not.toBeNull();
    expect(screen.queryByText(/Premium/)).toBeNull();
    expect(screen.queryByText(/Your plan/)).toBeNull();
    expect(screen.queryByText("Teams and labels")).toBeNull();
    expect(screen.queryByText("Stations stub")).toBeNull();

    await act(async () => {
      read.resolve(answer("free"));
      await started;
    });
    expect(container.querySelector("[data-skeleton]")).toBeNull();
    expect(screen.getByText(/Your plan/).textContent).toContain("Free");
    expect(screen.getByText("Stations stub")).toBeTruthy();
    expect(screen.queryByText("Teams and labels")).toBeNull();
    expect(screen.queryByText(/Premium/)).toBeNull();
  });

  it.each(["members", "leave"] as const)(
    "%s tab: the plan card holds its place with a placeholder, naming no plan",
    async (tab) => {
      const read = pending();
      billingServer.getMyBillingFn.mockReturnValue(read.promise);
      teamsServer.listTeamsAndLabelsFn.mockResolvedValue(SAVED);
      let started!: Promise<boolean>;
      act(() => {
        started = connectPlan("u-page", "tok");
      });
      render(<Harness tab={tab} />);
      await act(async () => {});
      expect(screen.queryByText(/Premium/)).toBeNull();
      expect(screen.queryByText(/Your plan/)).toBeNull();
      expect(screen.getByRole("status", { busy: true })).toBeTruthy();
      await act(async () => {
        read.resolve(answer("free"));
        await started;
      });
      expect(screen.getByText(/Your plan/).textContent).toContain("Free");
    },
  );

  it("a Premium plan arriving later shows Teams and labels in place of the skeleton", async () => {
    const read = pending();
    billingServer.getMyBillingFn.mockReturnValue(read.promise);
    teamsServer.listTeamsAndLabelsFn.mockResolvedValue(SAVED);
    let started!: Promise<boolean>;
    act(() => {
      started = connectPlan("u-page", "tok");
    });
    render(<Harness tab="stations" />);
    await act(async () => {});
    expect(screen.queryByText("Teams and labels")).toBeNull();
    await act(async () => {
      read.resolve(answer("premium"));
      await started;
    });
    await waitFor(() => expect(screen.getByText("Teams and labels")).toBeTruthy());
    expect(screen.getByText(/Your plan/).textContent).toContain("Premium");
  });

  it("a remembered Free plan shows Free from the first paint, with no Teams and labels", async () => {
    window.localStorage.setItem(
      "linara_plan_last:u-page",
      JSON.stringify({
        planId: "free",
        planVersion: 1,
        cycle: "monthly",
        addons: [],
        status: "active",
        cancelAtPeriodEnd: false,
        periodStart: null,
        periodEnd: null,
      }),
    );
    billingServer.getMyBillingFn.mockReturnValue(pending().promise);
    teamsServer.listTeamsAndLabelsFn.mockResolvedValue(SAVED);
    act(() => {
      void connectPlan("u-page", "tok");
    });
    render(<Harness tab="stations" />);
    await act(async () => {});
    await waitFor(() => expect(screen.getByText(/Your plan/)).toBeTruthy());
    expect(screen.getByText(/Your plan/).textContent).toContain("Free");
    expect(screen.queryByText("Teams and labels")).toBeNull();
    expect(screen.queryByText(/Premium/)).toBeNull();
  });
});
