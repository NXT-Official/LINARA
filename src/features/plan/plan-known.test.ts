// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Only the server is the boundary: the store, its storage and its rules are real.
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

/** A fresh copy of the store, as after a page load. */
async function freshStore() {
  vi.resetModules();
  store = await import("./plan.store");
  return store;
}
/** The last fresh store, signed out after each test so a retry it left waiting never fires in the next. */
let store: typeof import("./plan.store") | null = null;

const SNAP = (id: string) => `linara_plan_last:${id}`;
const PREVIEW = (id: string) => `linara_plan_preview:${id}`;

const sub = (planId: string, over: Record<string, unknown> = {}) => ({
  planId,
  planVersion: 1,
  cycle: "monthly",
  addons: [],
  status: "active",
  cancelAtPeriodEnd: false,
  periodStart: null,
  periodEnd: null,
  ...over,
});

const billing = (planId = "free", over: Record<string, unknown> = {}) => ({
  subscription: sub(planId),
  limits: { households: 1, kasambahay: 1, co_managers: 0 },
  usage: { households: 1, kasambahay: 1, co_managers: 0 },
  selection: null,
  payments: [],
  catalog: { plans: [], addons: [], switches: { staff_pay_hr: false } },
  testMode: true,
  owner: true,
  trialAvailable: true,
  paymentsOpen: true,
  ...over,
});

const answer = (planId = "free", over: Record<string, unknown> = {}) => ({
  missing: false,
  billing: billing(planId, over),
});

/** A read that stays open until the test lets it answer. */
function pending() {
  let resolve!: (v: unknown) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeAll(async () => {
  // Compile the store's module graph once, under real timers.
  await import("./plan.store");
});
beforeEach(() => {
  window.localStorage.clear();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  await store?.connectPlan(null, null);
  store = null;
  vi.restoreAllMocks();
  for (const fn of Object.values(server)) fn.mockReset();
});

describe("the plan is not known until the first answer", () => {
  it("signed in: known is false while the read is pending, and Premium is never shown to a Free account", async () => {
    const store = await freshStore();
    const read = pending();
    server.getMyBillingFn.mockReturnValue(read.promise);
    const seen: string[] = [];
    const unsub = vi.fn();
    void unsub;
    const done = store.connectPlan("u1", "tok");
    const during = store.getPlanState();
    seen.push(during.subscription.planId);
    expect(during.known).toBe(false);
    expect(during.live).toBe(false);
    expect(during.subscription.planId).not.toBe("premium");
    read.resolve(answer("free"));
    await done;
    const after = store.getPlanState();
    expect(after).toMatchObject({ known: true, live: true });
    expect(after.subscription.planId).toBe("free");
    expect(seen).not.toContain("premium");
  });

  it("signed out and the sample preview are known at once", async () => {
    const store = await freshStore();
    expect(store.getPlanState().known).toBe(true);
    store.loadPlanFor(null);
    expect(store.getPlanState()).toMatchObject({ known: true, live: false });
    store.loadPlanFor("u1");
    expect(store.getPlanState()).toMatchObject({ known: true, live: false });
    expect(store.getPlanState().subscription.planId).toBe("premium");
  });

  it("billing missing in the database: the sample preview, known", async () => {
    const store = await freshStore();
    server.getMyBillingFn.mockResolvedValue({ missing: true });
    expect(await store.connectPlan("u1", "tok")).toBe(false);
    expect(store.getPlanState()).toMatchObject({ known: true, live: false });
    expect(store.getPlanState().subscription.planId).toBe("premium");
  });

  it("billing missing with a saved sample preview: that preview, known", async () => {
    let store = await freshStore();
    store.loadPlanFor("u1");
    store.changePlan("free", "monthly", []);
    store = await freshStore();
    server.getMyBillingFn.mockResolvedValue({ missing: true });
    await store.connectPlan("u1", "tok");
    expect(store.getPlanState()).toMatchObject({ known: true, live: false });
    expect(store.getPlanState().subscription.planId).toBe("free");
  });

  it("a failed read with nothing remembered shows no plan and sells nothing, never the sample's Premium", async () => {
    const store = await freshStore();
    server.getMyBillingFn.mockRejectedValue(new Error("offline"));
    expect(await store.connectPlan("u1", "tok")).toBe(false);
    expect(store.getPlanState()).toMatchObject({ known: false, live: false, paymentsOpen: false });
    expect(store.getPlanState().subscription.planId).not.toBe("premium");
    // The sample checkout (a made-up receipt) must not run for a real account.
    expect(await store.payForPlan("premium", "annual", [], "gcash")).toMatchObject({ ok: false });
    expect(window.localStorage.getItem(PREVIEW("u1"))).toBeNull();
  });

  it("a failed read is tried again by itself until the plan lands", async () => {
    const store = await freshStore();
    vi.useFakeTimers();
    try {
      server.getMyBillingFn
        .mockRejectedValueOnce(new Error("offline"))
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(answer("normal"));
      await store.connectPlan("u1", "tok");
      await vi.advanceTimersByTimeAsync(60_000);
      expect(store.getPlanState()).toMatchObject({ known: true, live: true });
      expect(store.getPlanState().subscription.planId).toBe("normal");
      // Landed: no more reads.
      const reads = server.getMyBillingFn.mock.calls.length;
      expect(reads).toBe(3);
      await vi.advanceTimersByTimeAsync(300_000);
      expect(server.getMyBillingFn).toHaveBeenCalledTimes(reads);
    } finally {
      vi.useRealTimers();
    }
  });

  it("signing out stops the retries: the old token is never sent again", async () => {
    const store = await freshStore();
    vi.useFakeTimers();
    try {
      server.getMyBillingFn.mockRejectedValue(new Error("offline"));
      await store.connectPlan("u1", "tok");
      await store.connectPlan(null, null);
      await vi.advanceTimersByTimeAsync(300_000);
      expect(server.getMyBillingFn).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a read that is refused with a remembered plan keeps showing the remembered plan", async () => {
    window.localStorage.setItem(SNAP("u1"), JSON.stringify(sub("free")));
    const store = await freshStore();
    server.getMyBillingFn.mockRejectedValue(new Error("offline"));
    await store.connectPlan("u1", "tok");
    expect(store.getPlanState()).toMatchObject({ known: true, live: false });
    expect(store.getPlanState().subscription.planId).toBe("free");
  });

  it("an older answer arriving late does not overwrite a newer one", async () => {
    const store = await freshStore();
    const first = pending();
    server.getMyBillingFn
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(answer("premium"));
    const a = store.connectPlan("u1", "old");
    // Asked and still waiting (two imports at once would get the unmocked actions).
    await vi.waitFor(() => expect(server.getMyBillingFn).toHaveBeenCalledTimes(1));
    await store.connectPlan("u1", "new");
    first.resolve(answer("free"));
    await a;
    expect(store.getPlanState().subscription.planId).toBe("premium");
    // Live too: the sample is also on Premium, so the plan alone proves nothing.
    expect(store.getPlanState()).toMatchObject({ known: true, live: true });
  });

  it("a refresh while live never drops back to unknown", async () => {
    const store = await freshStore();
    server.getMyBillingFn.mockResolvedValueOnce(answer("free"));
    await store.connectPlan("u1", "tok");
    const again = pending();
    server.getMyBillingFn.mockReturnValueOnce(again.promise);
    const p = store.refreshPlan();
    expect(store.getPlanState()).toMatchObject({ known: true, live: true });
    again.resolve(answer("normal"));
    await p;
    expect(store.getPlanState().subscription.planId).toBe("normal");
  });
});

describe("the last live plan is remembered per account", () => {
  it("saves only the subscription, under its own key, and never into the preview key", async () => {
    const store = await freshStore();
    server.getMyBillingFn.mockResolvedValue(
      answer("free", {
        payments: [{ id: "p1", secret: "x" }],
        usage: { households: 9, kasambahay: 9, co_managers: 9 },
      }),
    );
    await store.connectPlan("u1", "tok");
    const raw = window.localStorage.getItem(SNAP("u1"));
    expect(raw).not.toBeNull();
    const saved = JSON.parse(raw as string);
    expect(saved.planId).toBe("free");
    expect(Object.keys(saved).sort()).toEqual(
      [
        "addons",
        "cancelAtPeriodEnd",
        "cycle",
        "periodEnd",
        "periodStart",
        "planId",
        "planVersion",
        "status",
      ].sort(),
    );
    expect(window.localStorage.getItem(PREVIEW("u1"))).toBeNull();
  });

  it("the next load shows it at once, known, and not live", async () => {
    let store = await freshStore();
    server.getMyBillingFn.mockResolvedValue(answer("free"));
    await store.connectPlan("u1", "tok");

    store = await freshStore();
    const read = pending();
    server.getMyBillingFn.mockReturnValue(read.promise);
    const done = store.connectPlan("u1", "tok");
    expect(store.getPlanState()).toMatchObject({ known: true, live: false });
    expect(store.getPlanState().subscription.planId).toBe("free");
    // Stale but right: nothing is bought, started or paid on it.
    expect(store.getPlanState().paymentsOpen).toBe(false);
    expect(store.changePlan("premium", "monthly", [])).toMatchObject({ ok: false });
    expect(await store.payForPlan("premium", "monthly", [], "gcash")).toMatchObject({ ok: false });
    expect(await store.checkout("plan", "premium", "monthly", [])).toMatchObject({ ok: false });
    expect(server.startCheckoutFn).not.toHaveBeenCalled();
    expect(store.getPlanState().subscription.planId).toBe("free");
    // And nothing it did is written to the sample preview.
    expect(window.localStorage.getItem(PREVIEW("u1"))).toBeNull();

    read.resolve(answer("normal"));
    await done;
    expect(store.getPlanState()).toMatchObject({ known: true, live: true, paymentsOpen: true });
    expect(store.getPlanState().subscription.planId).toBe("normal");
    expect(JSON.parse(window.localStorage.getItem(SNAP("u1")) as string).planId).toBe("normal");
  });

  it("the live answer replaces a remembered plan that has gone stale", async () => {
    window.localStorage.setItem(SNAP("u1"), JSON.stringify(sub("premium")));
    const store = await freshStore();
    server.getMyBillingFn.mockResolvedValue(answer("free"));
    const done = store.connectPlan("u1", "tok");
    expect(store.getPlanState().subscription.planId).toBe("premium");
    await done;
    expect(store.getPlanState().subscription.planId).toBe("free");
  });

  it("another account never reads it", async () => {
    window.localStorage.setItem(SNAP("u1"), JSON.stringify(sub("premium")));
    const store = await freshStore();
    const read = pending();
    server.getMyBillingFn.mockReturnValue(read.promise);
    void store.connectPlan("u2", "tok");
    await vi.waitFor(() => expect(server.getMyBillingFn).toHaveBeenCalled(), { timeout: 8000 });
    expect(store.getPlanState().known).toBe(false);
    expect(store.getPlanState().subscription.planId).not.toBe("premium");
  });

  it("switching account in one page load never carries the first one's plan over", async () => {
    const store = await freshStore();
    server.getMyBillingFn.mockResolvedValueOnce(answer("premium"));
    await store.connectPlan("u1", "tok");
    const read = pending();
    server.getMyBillingFn.mockReturnValueOnce(read.promise);
    void store.connectPlan("u2", "tok2");
    await vi.waitFor(() => expect(server.getMyBillingFn).toHaveBeenCalledTimes(2), {
      timeout: 8000,
    });
    expect(store.getPlanState()).toMatchObject({ known: false, live: false });
    expect(store.getPlanState().subscription.planId).not.toBe("premium");
  });

  it.each([
    ["bad JSON", "{nope"],
    ["not an object", "[1,2]"],
    ["null", "null"],
    ["an unknown plan", JSON.stringify(sub("platinum"))],
    ["a plan id of the wrong type", JSON.stringify(sub("free", { planId: 5 }))],
    ["a bad cycle", JSON.stringify(sub("free", { cycle: "weekly" }))],
    ["add-ons of the wrong type", JSON.stringify(sub("free", { addons: "many" }))],
    [
      "a negative add-on",
      JSON.stringify(sub("free", { addons: [{ addonId: "x", quantity: -1 }] })),
    ],
    ["a status it doesn't have", JSON.stringify(sub("free", { status: "vip" }))],
    ["cancelAtPeriodEnd as text", JSON.stringify(sub("free", { cancelAtPeriodEnd: "no" }))],
    ["a bad period end", JSON.stringify(sub("free", { periodEnd: "never" }))],
    ["a bad version", JSON.stringify(sub("free", { planVersion: 0 }))],
    ["a whole plan state instead of a subscription", JSON.stringify({ subscription: sub("free") })],
  ])("a tampered snapshot (%s) is ignored: the plan stays unknown", async (_name, raw) => {
    window.localStorage.setItem(SNAP("u1"), raw);
    const store = await freshStore();
    const read = pending();
    server.getMyBillingFn.mockReturnValue(read.promise);
    void store.connectPlan("u1", "tok");
    await vi.waitFor(() => expect(server.getMyBillingFn).toHaveBeenCalled(), { timeout: 8000 });
    expect(store.getPlanState().known).toBe(false);
    expect(store.getPlanState().live).toBe(false);
  });

  it("blocked storage neither throws on read nor on save", async () => {
    const store = await freshStore();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    server.getMyBillingFn.mockResolvedValue(answer("free"));
    await expect(store.connectPlan("u1", "tok")).resolves.toBe(true);
    expect(store.getPlanState()).toMatchObject({ known: true, live: true });
  });

  it("billing missing forgets the snapshot", async () => {
    window.localStorage.setItem(SNAP("u1"), JSON.stringify(sub("free")));
    const store = await freshStore();
    server.getMyBillingFn.mockResolvedValue({ missing: true });
    await store.connectPlan("u1", "tok");
    expect(window.localStorage.getItem(SNAP("u1"))).toBeNull();
    expect(store.getPlanState()).toMatchObject({ known: true, live: false });
    expect(store.getPlanState().subscription.planId).toBe("premium");
  });

  it("signing out clears the snapshot of the account that was signed in, and only that one", async () => {
    const store = await freshStore();
    server.getMyBillingFn.mockResolvedValue(answer("free"));
    await store.connectPlan("u1", "tok");
    window.localStorage.setItem(SNAP("u2"), JSON.stringify(sub("normal")));
    expect(window.localStorage.getItem(SNAP("u1"))).not.toBeNull();
    await store.connectPlan(null, null);
    expect(window.localStorage.getItem(SNAP("u1"))).toBeNull();
    expect(window.localStorage.getItem(SNAP("u2"))).not.toBeNull();
    expect(store.getPlanState()).toMatchObject({ known: true, live: false });
  });

  it("the very first signed-out render does not wipe a remembered plan", async () => {
    window.localStorage.setItem(SNAP("u1"), JSON.stringify(sub("free")));
    const store = await freshStore();
    await store.connectPlan(null, null);
    expect(window.localStorage.getItem(SNAP("u1"))).not.toBeNull();
  });
});
