// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Only the servers are mocked: the plan store, the teams hook and the rules are real.
const server = vi.hoisted(() => ({
  listTeamsAndLabelsFn: vi.fn(),
  createLabelFn: vi.fn(),
  createTeamFn: vi.fn(),
  deleteLabelFn: vi.fn(),
  deleteTeamFn: vi.fn(),
  renameTeamFn: vi.fn(),
  setHelpersTeamFn: vi.fn(),
  setLabelOnHelpersFn: vi.fn(),
  updateLabelFn: vi.fn(),
}));
vi.mock("./teams.actions", () => server);
const billingServer = vi.hoisted(() => ({ getMyBillingFn: vi.fn() }));
vi.mock("@/features/plan/plan.actions", () => billingServer);

import { connectPlan, loadPlanFor } from "@/features/plan/plan.store";
import { useTeams } from "./hooks/use-teams";

const SAVED = {
  available: true,
  teams: [{ id: "t1", name: "Kitchen" }],
  labels: [{ id: "l1", name: "Stay-in", tone: "sand" }],
  assignments: [{ helperId: "k1", labelId: "l1" }],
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

afterEach(() => {
  cleanup();
  act(() => loadPlanFor(null));
  window.localStorage.clear();
  server.listTeamsAndLabelsFn.mockReset();
  billingServer.getMyBillingFn.mockReset();
});

function pending() {
  let resolve!: (v: unknown) => void;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}

describe("teams wait for the plan", () => {
  it("until the plan is known: not loaded, not available, not locked, even when the teams have arrived", async () => {
    const read = pending();
    billingServer.getMyBillingFn.mockReturnValue(read.promise);
    server.listTeamsAndLabelsFn.mockResolvedValue(SAVED);
    let started!: Promise<boolean>;
    act(() => {
      started = connectPlan("u-teams", "tok");
    });
    const { result } = renderHook(() =>
      useTeams({ token: "t", ready: true, onRosterChange: async () => {} }),
    );
    await waitFor(() => expect(server.listTeamsAndLabelsFn).toHaveBeenCalled());
    await act(async () => {});
    expect(result.current.loaded).toBe(false);
    expect(result.current.available).toBe(false);
    expect(result.current.locked).toBe(false);
    expect(result.current.teams).toEqual([]);

    // A Free plan arrives: loaded, kept but hidden, locked. Premium was never shown.
    await act(async () => {
      read.resolve(answer("free"));
      await started;
    });
    expect(result.current.loaded).toBe(true);
    expect(result.current.available).toBe(false);
    expect(result.current.locked).toBe(true);
  });

  it("a Premium plan arriving later shows the teams, loaded", async () => {
    const read = pending();
    billingServer.getMyBillingFn.mockReturnValue(read.promise);
    server.listTeamsAndLabelsFn.mockResolvedValue(SAVED);
    let started!: Promise<boolean>;
    act(() => {
      started = connectPlan("u-teams", "tok");
    });
    const { result } = renderHook(() =>
      useTeams({ token: "t", ready: true, onRosterChange: async () => {} }),
    );
    await act(async () => {});
    expect(result.current.loaded).toBe(false);
    await act(async () => {
      read.resolve(answer("premium"));
      await started;
    });
    expect(result.current.loaded).toBe(true);
    expect(result.current.available).toBe(true);
    expect(result.current.teams.map((t) => t.name)).toEqual(["Kitchen"]);
  });

  it("when the teams read fails, it is still loaded once the plan is known", async () => {
    server.listTeamsAndLabelsFn.mockRejectedValue(new Error("down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { result } = renderHook(() =>
      useTeams({ token: "t", ready: true, onRosterChange: async () => {} }),
    );
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.available).toBe(false);
    err.mockRestore();
  });
});
