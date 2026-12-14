// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { BillingPayment, MyBilling } from "./plan.actions";

// Only the server, the router's Link and the app shell are mocked: the store,
// the plan rules and the screens are real.
const server = vi.hoisted(() => ({
  getMyBillingFn: vi.fn(),
  startCheckoutFn: vi.fn(),
  startTrialFn: vi.fn(),
}));
const inApp = vi.hoisted(() => ({ value: false }));
vi.mock("./plan.actions", () => server);
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    search,
    children,
  }: {
    to: string;
    search?: Record<string, string>;
    children: ReactNode;
  }) => <a href={search ? `${to}?${new URLSearchParams(search)}` : to}>{children}</a>,
}));
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({
    session: {
      households: [{ id: "h1", name: "Aquino", role: "primary_manager", isCurrent: true }],
      admins: [{ id: "a1", type: "primary" }],
    },
    invites: { invites: [] },
  }),
}));
vi.mock("@/lib/mobile-app", () => ({ inMobileApp: () => inApp.value }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

import { PlanGate } from "./components/plan-gate";
import { MyPlanPage } from "./pages/my-plan-page";
import { CATALOG, setCatalog } from "./plan.sample";
import { connectPlan, loadPlanFor } from "./plan.store";
import type { MySubscription } from "./plan.types";

const PAY_ID = "6f1c1b0e-0000-4000-8000-000000000001";
const DAY = 86_400_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();

const sub = (over: Partial<MySubscription> = {}): MySubscription => ({
  planId: "free",
  planVersion: 1,
  cycle: "monthly",
  addons: [],
  status: "active",
  cancelAtPeriodEnd: false,
  periodStart: null,
  periodEnd: null,
  ...over,
});
/** As Aquino Household was on 2026-12-14: Premium, paid to Dec 6, grace over. */
const overdue = (planId = "premium") =>
  sub({ planId, status: "restricted", periodStart: iso(-38 * DAY), periodEnd: iso(-8 * DAY) });
const paidUp = (planId = "premium") =>
  sub({ planId, periodStart: iso(-8 * DAY), periodEnd: iso(23 * DAY) });

const payment = (over: Partial<BillingPayment> = {}): BillingPayment => ({
  id: PAY_ID,
  kind: "plan",
  reference: "inv_1",
  planId: "premium",
  cycle: "monthly",
  amount: 34_900,
  method: null,
  status: "pending",
  at: iso(-60_000),
  paidAt: null,
  failureReason: null,
  invoiceUrl: "https://checkout-staging.xendit.co/web/inv_1",
  ...over,
});

const billing = (over: Partial<MyBilling> = {}): MyBilling => ({
  subscription: sub(),
  limits: { households: 1, kasambahay: 1, co_managers: 0 },
  usage: { households: 1, kasambahay: 1, co_managers: 0 },
  selection: null,
  payments: [],
  catalog: { plans: [...CATALOG], addons: [], switches: { staff_pay_hr: false } },
  testMode: true,
  owner: true,
  trialAvailable: false,
  paymentsOpen: true,
  ...over,
});

const serve = (b: MyBilling) =>
  server.getMyBillingFn.mockResolvedValue({ missing: false, billing: b });
const goLive = async (b: MyBilling) => {
  serve(b);
  await act(async () => {
    await connectPlan("u1", "token-1");
  });
};
const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const gate = () =>
  render(
    <PlanGate feature="pantry" bullets={["Track household inventory"]}>
      <p>Pantry screen</p>
    </PlanGate>,
  );

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...window.location, assign: vi.fn(), origin: "https://linara.test" },
  });
});
afterEach(async () => {
  cleanup();
  // Let a plan read still under way land before its server is reset.
  await flush();
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const fn of Object.values(server)) fn.mockReset();
  act(() => loadPlanFor(null));
  setCatalog(null);
  window.sessionStorage.clear();
  inApp.value = false;
});

describe("the Pantry lock when the plan has it but its payment is overdue", () => {
  it("says the payment is overdue, never that Pantry needs the plan they already have", async () => {
    await goLive(billing({ subscription: overdue() }));
    gate();
    expect(screen.queryByText("Pantry screen")).toBeNull();
    expect(screen.getByText(/Your Premium plan's payment is overdue/)).toBeTruthy();
    expect(screen.queryByText(/Available on the/)).toBeNull();
    expect(screen.queryByText("See upgrade plans")).toBeNull();
    expect(screen.getByRole("link", { name: "Pay now" }).getAttribute("href")).toBe(
      "/manager/plan?from=pantry",
    );
  });

  it("a Free household still gets the upgrade card", async () => {
    await goLive(billing());
    gate();
    expect(screen.queryByText(/overdue/)).toBeNull();
    expect(screen.getByRole("link", { name: "See upgrade plans" }).getAttribute("href")).toBe(
      "/manager/plan?upgrade=normal&from=pantry",
    );
  });

  it("an overdue plan that never had the feature is an upgrade, not a late payment", async () => {
    await goLive(billing({ subscription: overdue("normal") }));
    render(<PlanGate feature="teams_labels">{null}</PlanGate>);
    expect(screen.queryByText(/payment is overdue/)).toBeNull();
  });

  it.each([
    ["a co-manager", { owner: false }, false],
    ["payments closed", { paymentsOpen: false }, false],
    ["the Android app", {}, true],
  ])("%s is told why but not asked to pay", async (_who, over, app) => {
    inApp.value = app;
    await goLive(billing({ subscription: overdue(), ...over }));
    gate();
    expect(screen.getByText(/payment is overdue/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Pay now" })).toBeNull();
    expect(screen.getByRole("link", { name: "See your plan" })).toBeTruthy();
  });

  it("still open during the 7 days of grace", async () => {
    await goLive(billing({ subscription: { ...overdue(), status: "past_due" } }));
    gate();
    expect(screen.getByText("Pantry screen")).toBeTruthy();
  });
});

describe("a locked Pantry opens by itself once the plan has it", () => {
  it("on coming back to the tab after paying somewhere else", async () => {
    await goLive(billing({ subscription: overdue() }));
    gate();
    await flush();
    expect(screen.queryByText("Pantry screen")).toBeNull();
    serve(billing({ subscription: paidUp() }));
    act(() => void window.dispatchEvent(new Event("focus")));
    await flush();
    expect(screen.getByText("Pantry screen")).toBeTruthy();
  });

  it("on opening Pantry when the plan changed since it was last read", async () => {
    await goLive(billing());
    serve(billing({ subscription: paidUp("normal") }));
    gate();
    await flush();
    expect(screen.getByText("Pantry screen")).toBeTruthy();
  });

  it("while it stays open, when Xendit confirms a payment just made", async () => {
    await goLive(billing({ payments: [payment()] }));
    gate();
    await flush();
    serve(billing({ subscription: paidUp(), payments: [payment({ status: "paid" })] }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(2_500)));
    expect(screen.getByText("Pantry screen")).toBeTruthy();
  });

  it("doesn't keep asking over a payment page abandoned long ago, or once open or closed", async () => {
    await goLive(billing({ payments: [payment({ at: iso(-3 * 3_600_000) })] }));
    const { unmount } = gate();
    await flush();
    server.getMyBillingFn.mockClear();
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(server.getMyBillingFn).not.toHaveBeenCalled();
    unmount();
    act(() => void window.dispatchEvent(new Event("focus")));
    await flush();
    expect(server.getMyBillingFn).not.toHaveBeenCalled();

    await goLive(billing({ subscription: paidUp(), payments: [payment()] }));
    server.getMyBillingFn.mockClear();
    gate();
    act(() => void window.dispatchEvent(new Event("focus")));
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    expect(server.getMyBillingFn).not.toHaveBeenCalled();
  });

  it("offline, the lock stays as it was", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await goLive(billing({ subscription: overdue() }));
    server.getMyBillingFn.mockRejectedValue(new Error("offline"));
    gate();
    act(() => void window.dispatchEvent(new Event("focus")));
    await flush();
    expect(screen.getByText(/payment is overdue/)).toBeTruthy();
  });
});

describe("after paying from the Pantry lock, back to Pantry", () => {
  /** Pays what's owed, as a manager who tapped the lock's button does. */
  const payFrom = async (from?: "pantry") => {
    server.startCheckoutFn.mockResolvedValue({
      ok: true,
      invoiceUrl: "https://checkout-staging.xendit.co/web/inv_1",
      paymentId: PAY_ID,
    });
    await goLive(billing({ subscription: overdue() }));
    render(<MyPlanPage from={from} onUnlocked={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^Pay .* now$/ }));
    const d = within(screen.getByRole("dialog"));
    await act(async () => void fireEvent.click(d.getByRole("button", { name: /on Xendit/ })));
    await flush();
    expect(server.startCheckoutFn).toHaveBeenCalledTimes(1);
    cleanup();
  };
  const comeBack = async (b: MyBilling, id = PAY_ID, result: "paid" | "failed" = "paid") => {
    const opened = vi.fn();
    await goLive(b);
    render(<MyPlanPage paymentId={id} paymentResult={result} onUnlocked={opened} />);
    await flush();
    return opened;
  };
  const confirmed = () =>
    billing({ subscription: paidUp(), payments: [payment({ status: "paid" })] });

  it("opens Pantry when Xendit's confirmation lands, not before, and only once", async () => {
    await payFrom("pantry");
    const opened = await comeBack(billing({ subscription: overdue(), payments: [payment()] }));
    expect(opened).not.toHaveBeenCalled();
    serve(confirmed());
    await act(async () => void (await vi.advanceTimersByTimeAsync(2_500)));
    expect(opened).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledWith("pantry");
    cleanup();
    expect(await comeBack(confirmed())).not.toHaveBeenCalled();
  });

  it("opens it when the payment was already confirmed on arrival", async () => {
    await payFrom("pantry");
    expect(await comeBack(confirmed())).toHaveBeenCalledWith("pantry");
  });

  it("stays on Your plan when the payment didn't start from Pantry", async () => {
    await payFrom();
    expect(await comeBack(confirmed())).not.toHaveBeenCalled();
  });

  it("stays for another payment than the one started from Pantry", async () => {
    await payFrom("pantry");
    const other = "6f1c1b0e-0000-4000-8000-000000000002";
    const b = billing({
      subscription: paidUp(),
      payments: [payment({ id: other, status: "paid" })],
    });
    expect(await comeBack(b, other)).not.toHaveBeenCalled();
  });

  it("stays when the payment failed", async () => {
    await payFrom("pantry");
    const b = billing({
      subscription: overdue(),
      payments: [payment({ status: "failed" })],
    });
    expect(await comeBack(b, PAY_ID, "failed")).not.toHaveBeenCalled();
  });

  it("stays when that payment failed, even if the plan is paid up some other way", async () => {
    await payFrom("pantry");
    const b = billing({ subscription: paidUp(), payments: [payment({ status: "failed" })] });
    expect(await comeBack(b, PAY_ID, "failed")).not.toHaveBeenCalled();
  });

  it.each([
    "{not json",
    '{"paymentId":"x"}',
    `{"paymentId":"${PAY_ID}","from":"//evil.test"}`,
    // On the plan, but not a screen to go back to.
    `{"paymentId":"${PAY_ID}","from":"teams_labels"}`,
  ])("ignores a damaged saved page: %s", async (raw) => {
    window.sessionStorage.setItem("linara_plan_return", raw);
    expect(await comeBack(confirmed())).not.toHaveBeenCalled();
  });

  it("a trial started from the lock opens Pantry too; a plan that already had it doesn't move", async () => {
    const opened = vi.fn();
    await goLive(billing());
    render(<MyPlanPage from="pantry" onUnlocked={opened} />);
    expect(opened).not.toHaveBeenCalled();
    await goLive(billing({ subscription: { ...paidUp("normal"), status: "trialing" } }));
    expect(opened).toHaveBeenCalledWith("pantry");
    cleanup();
    const again = vi.fn();
    render(<MyPlanPage from="pantry" onUnlocked={again} />);
    await flush();
    expect(again).not.toHaveBeenCalled();
  });
});
