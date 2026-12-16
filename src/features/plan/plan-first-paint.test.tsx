// @vitest-environment jsdom
// Tester report, 2026-12-11: after paying for Pro, the page sometimes showed
// "Premium" for a moment before "Pro". Premium is the sample preview's plan;
// it must never be what a signed-in manager sees, not on the server's render,
// not in the browser before the plan read starts.
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Only the server is the boundary.
const server = vi.hoisted(() => ({
  getMyBillingFn: vi.fn(),
  startCheckoutFn: vi.fn(),
  changeToFreeFn: vi.fn(),
  cancelPlanFn: vi.fn(),
  resumePlanFn: vi.fn(),
  removeAddonsFn: vi.fn(),
  saveSelectionFn: vi.fn(),
  getCatalogFn: vi.fn(),
  startTrialFn: vi.fn(),
}));
vi.mock("./plan.actions", () => server);

const TOKEN_KEY = "linara_manager_token";
const USER_ID_KEY = "linara_manager_user_id";
const LAST = (id: string) => `linara_plan_last:${id}`;

const sub = (planId: string) => ({
  planId,
  planVersion: 1,
  cycle: "monthly",
  addons: [],
  status: "active",
  cancelAtPeriodEnd: false,
  periodStart: null,
  periodEnd: null,
});

/** The store as a fresh page load finds it, before any effect runs. */
async function pageLoad() {
  vi.resetModules();
  return import("./plan.store");
}

const signedIn = (id = "u1") => {
  window.localStorage.setItem(TOKEN_KEY, "tok");
  window.localStorage.setItem(USER_ID_KEY, id);
};

beforeAll(async () => {
  await import("./plan.store");
});
beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const fn of Object.values(server)) fn.mockReset();
});

describe("first paint after a page load never shows the sample's Premium", () => {
  it("signed in, Pro remembered from the last visit (e.g. back from paying): Pro at once", async () => {
    signedIn();
    window.localStorage.setItem(LAST("u1"), JSON.stringify(sub("normal")));
    const store = await pageLoad();
    const s = store.getPlanState();
    expect(s.subscription.planId).toBe("normal");
    expect(s).toMatchObject({ known: true, remembered: true, live: false });
  });

  it("signed in, nothing remembered: the plan is not known yet, and it isn't Premium", async () => {
    signedIn();
    const store = await pageLoad();
    const s = store.getPlanState();
    expect(s.known).toBe(false);
    expect(s.subscription.planId).not.toBe("premium");
  });

  it("signed in, a broken remembered plan: not known, not Premium", async () => {
    signedIn();
    window.localStorage.setItem(LAST("u1"), "{not json");
    const store = await pageLoad();
    expect(store.getPlanState().known).toBe(false);
    expect(store.getPlanState().subscription.planId).not.toBe("premium");
  });

  it("another account's remembered plan is not used", async () => {
    signedIn("u2");
    window.localStorage.setItem(LAST("u1"), JSON.stringify(sub("premium")));
    const store = await pageLoad();
    expect(store.getPlanState().subscription.planId).not.toBe("premium");
    expect(store.getPlanState().known).toBe(false);
  });

  it("the plan read then lands as usual and replaces the remembered plan", async () => {
    signedIn();
    window.localStorage.setItem(LAST("u1"), JSON.stringify(sub("normal")));
    const store = await pageLoad();
    server.getMyBillingFn.mockResolvedValue({
      missing: false,
      billing: {
        subscription: sub("free"),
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
    await store.connectPlan("u1", "tok");
    expect(store.getPlanState()).toMatchObject({ known: true, live: true, remembered: false });
    expect(store.getPlanState().subscription.planId).toBe("free");
  });

  it("signed out: the sample preview, as before", async () => {
    const store = await pageLoad();
    expect(store.getPlanState()).toMatchObject({ known: true, live: false });
  });

  it("blocked storage on load: no crash, and still the sample only when signed out", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const store = await pageLoad();
    expect(store.getPlanState()).toMatchObject({ known: true, live: false });
  });

  it("the server's render (and hydration) shows no plan name", async () => {
    signedIn();
    const store = await pageLoad();
    // The server never knows the account: whatever its module holds, the
    // snapshot React renders on the server must not be a known plan.
    const Probe = () => {
      const s = store.usePlan();
      return <span>{s.known ? s.subscription.planId : "unknown"}</span>;
    };
    store.loadPlanFor(null); // the module now holds the sample (Premium)
    expect(store.getPlanState().subscription.planId).toBe("premium");
    expect(renderToString(<Probe />)).toContain("unknown");
  });
});
