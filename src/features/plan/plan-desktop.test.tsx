// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { mockMatchMedia } from "@/test/match-media";
import { LocaleProvider } from "@/lib/i18n/locale-context";

import type { BillingPayment, MyBilling } from "./plan.actions";

// Only the server is mocked: the store, the plan rules and the screens are real.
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
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({
    session: {
      households: [{ id: "h1", name: "Santos home", role: "primary_manager", isCurrent: true }],
      admins: [{ id: "a1", type: "primary" }],
    },
    invites: { invites: [] },
  }),
}));
vi.mock("@/lib/mobile-app", () => ({ inMobileApp: () => false }));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

import { PlanCards } from "./components/plan-cards";
import { MyPlanPage } from "./pages/my-plan-page";
import { CATALOG, SAMPLE_SUBSCRIPTION, setCatalog } from "./plan.sample";
import { connectPlan, loadPlanFor } from "./plan.store";
import type { MySubscription } from "./plan.types";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(() => {
  cleanup();
  for (const fn of Object.values(server)) fn.mockReset();
  act(() => loadPlanFor(null));
  setCatalog(null);
  // @ts-expect-error restore "no matchMedia" (the phone default of these tests)
  delete window.matchMedia;
});

const onFree: MySubscription = { ...SAMPLE_SUBSCRIPTION, planId: "free", periodEnd: null };

function cards(
  over: { sub?: MySubscription; canBuy?: boolean; onChoose?: (id: string) => void } = {},
) {
  return render(
    <LocaleProvider initial="en">
      <PlanCards
        sub={over.sub ?? onFree}
        canBuy={over.canBuy ?? true}
        owner
        confirming={false}
        onChoose={over.onChoose ?? (() => {})}
      />
    </LocaleProvider>,
  );
}
const trigger = (name: string) =>
  screen.getAllByRole("button").find((b) => b.textContent?.startsWith(name))!;

describe("Plans for every home, as an accordion on desktop", () => {
  it("starts with every plan closed: no limits, no actions, nothing but the row", () => {
    mockMatchMedia(true);
    cards();
    for (const n of ["Free", "Pro", "Premium"]) {
      expect(trigger(n).getAttribute("aria-expanded")).toBe("false");
    }
    expect(screen.queryByText("1 household")).toBeNull();
    expect(screen.queryByText("3 members")).toBeNull();
    expect(screen.queryByRole("button", { name: "Choose Pro" })).toBeNull();
  });

  it("each closed row reads name, price with its period, and the badge on the current plan only", () => {
    mockMatchMedia(true);
    cards();
    expect(trigger("Free").textContent).toContain("Current plan");
    expect(trigger("Free").textContent).toContain("₱0");
    expect(trigger("Pro").textContent).toMatch(/₱199\s*a month/);
    expect(trigger("Pro").textContent).not.toContain("Current plan");
    expect(trigger("Premium").textContent).toMatch(/₱349\s*a month/);
    expect(screen.getAllByText("Current plan")).toHaveLength(1);
    // The current plan is marked by its tint and aria-current, not by being open.
    expect(document.querySelectorAll("[aria-current]")).toHaveLength(1);
  });

  it("opens one at a time: opening Premium closes Pro and hides its limits", () => {
    mockMatchMedia(true);
    cards();
    fireEvent.click(trigger("Pro"));
    expect(trigger("Pro").getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("3 members")).toBeTruthy();
    expect(screen.getByText("+ Pantry and groceries")).toBeTruthy();
    fireEvent.click(trigger("Premium"));
    expect(trigger("Pro").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("3 members")).toBeNull();
    expect(screen.getByText("3 households")).toBeTruthy();
    expect(screen.getByText("+ Teams and labels")).toBeTruthy();
    expect(screen.queryByText(/Remote manager/)).toBeNull();
    // Clicking the open one again closes it (collapsible).
    fireEvent.click(trigger("Premium"));
    expect(screen.queryByText("3 households")).toBeNull();
  });

  it("the trigger is a native button, so Enter and Space work, and it names its panel", () => {
    mockMatchMedia(true);
    cards();
    const b = trigger("Pro") as HTMLButtonElement;
    expect(b.tagName).toBe("BUTTON");
    expect(b.type).toBe("button");
    fireEvent.click(b);
    const panel = screen.getByRole("region", { name: /Pro/ });
    expect(b.getAttribute("aria-controls")).toBe(panel.id);
  });

  it("keeps the action and the lower-plan note behind the click, and they still work", () => {
    mockMatchMedia(true);
    const onChoose = vi.fn();
    cards({ onChoose });
    expect(screen.queryByRole("button", { name: "Choose Pro" })).toBeNull();
    fireEvent.click(trigger("Pro"));
    fireEvent.click(screen.getByRole("button", { name: "Choose Pro" }));
    expect(onChoose).toHaveBeenCalledWith("normal");
    cleanup();
    cards({
      sub: {
        ...SAMPLE_SUBSCRIPTION,
        periodStart: new Date(Date.now() - 864e5).toISOString(),
        periodEnd: new Date(Date.now() + 29 * 864e5).toISOString(),
      },
    });
    expect(screen.queryByText("Lower than your plan: cancel first.")).toBeNull();
    fireEvent.click(trigger("Pro"));
    expect(screen.getByText("Lower than your plan: cancel first.")).toBeTruthy();
  });

  it("keeps the placeholder-price note reachable (inside the open card)", () => {
    mockMatchMedia(true);
    setCatalog({
      plans: CATALOG.map((p) => (p.id === "normal" ? { ...p, pricePlaceholder: true } : p)),
      addons: [],
    });
    cards();
    expect(screen.queryByText("(placeholder price)")).toBeNull();
    fireEvent.click(trigger("Pro"));
    expect(screen.getByText("(placeholder price)")).toBeTruthy();
  });

  it("a closed paid plan shows no price while payments are closed, and Free still shows its zero", () => {
    mockMatchMedia(true);
    cards({ canBuy: false });
    expect(trigger("Pro").textContent).not.toContain("₱");
    expect(trigger("Free").textContent).toContain("₱0");
  });

  it("on a phone the cards are the drawn ones: limits shown with no click, no accordion", () => {
    mockMatchMedia(false);
    cards();
    expect(screen.getByText("1 household")).toBeTruthy();
    expect(document.querySelector("[aria-expanded]")).toBeNull();
  });
});

const plan = (id: string, monthly: number) => ({
  ...CATALOG.find((p) => p.id === id)!,
  prices: { monthly, annual: monthly * 10, one_time: null },
  pricePlaceholder: false,
});
function billing(payments: BillingPayment[]): MyBilling {
  return {
    subscription: {
      planId: "normal",
      planVersion: 1,
      cycle: "monthly",
      addons: [],
      status: "active",
      cancelAtPeriodEnd: false,
      periodEnd: "2027-10-28T00:00:00.000Z",
    },
    limits: { households: 1, kasambahay: 3, co_managers: 1 },
    usage: { households: 1, kasambahay: 1, co_managers: 0 },
    selection: null,
    payments,
    catalog: {
      plans: [plan("free", 0), plan("normal", 25_000), plan("premium", 49_900)],
      addons: [],
      switches: { staff_pay_hr: false },
    },
    testMode: true,
    owner: true,
    trialAvailable: false,
    paymentsOpen: true,
  };
}
const pay = (n: number): BillingPayment => ({
  id: `6f1c1b0e-0000-4000-8000-00000000000${n}`,
  kind: "plan",
  reference: `inv_${n}`,
  planId: "normal",
  cycle: "monthly",
  amount: 25_000,
  method: null,
  status: "paid",
  at: `2026-10-0${n}T01:00:00.000Z`,
  paidAt: null,
  failureReason: null,
  invoiceUrl: null,
});
async function open(payments: BillingPayment[], desktop: boolean) {
  mockMatchMedia(desktop);
  server.getMyBillingFn.mockResolvedValue({ missing: false, billing: billing(payments) });
  await act(async () => {
    await connectPlan("u1", "token-1");
  });
  render(
    <LocaleProvider initial="en">
      <MyPlanPage />
    </LocaleProvider>,
  );
}

describe("Payments on desktop", () => {
  it("shows the 3 newest, then every payment after the toggle, and folds back", async () => {
    await open([pay(5), pay(4), pay(3), pay(2), pay(1)], true);
    const region = within(screen.getByRole("region", { name: "Payments" }));
    expect(region.getAllByText("Paid")).toHaveLength(3);
    expect(region.getByText("Ref. inv_5")).toBeTruthy();
    expect(region.queryByText("Ref. inv_2")).toBeNull();
    const toggle = region.getByRole("button", { name: "Show all 5 payments" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(region.getAllByText("Paid")).toHaveLength(5);
    expect(region.getByText("Ref. inv_1")).toBeTruthy();
    const back = region.getByRole("button", { name: "Show the latest 3 only" });
    expect(back.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(back);
    expect(region.getAllByText("Paid")).toHaveLength(3);
  });

  it("exactly 3 payments need no toggle", async () => {
    await open([pay(3), pay(2), pay(1)], true);
    const region = within(screen.getByRole("region", { name: "Payments" }));
    expect(region.getAllByText("Paid")).toHaveLength(3);
    expect(region.queryByRole("button")).toBeNull();
  });

  it("on a phone every payment is listed, no toggle", async () => {
    await open([pay(5), pay(4), pay(3), pay(2), pay(1)], false);
    const region = within(screen.getByRole("region", { name: "Payments" }));
    expect(region.getAllByText("Paid")).toHaveLength(5);
    expect(region.queryByRole("button", { name: /Show all/ })).toBeNull();
  });
});

describe("Where the cards go", () => {
  const order = () =>
    [...document.querySelectorAll("h2[id]")]
      .map((h) => h.id)
      .filter((id) => /^(plan|plans|usage|features|addons|payments)-heading$/.test(id));

  it("desktop: payments sit in the same column as the plans, not level with the last card", async () => {
    await open([pay(1)], true);
    const payments = screen.getByRole("region", { name: "Payments" });
    const plans = document.getElementById("plans-heading")!.closest("section")!;
    expect(payments.parentElement).toBe(plans.parentElement);
    expect(plans.nextElementSibling).toBe(payments);
    expect(screen.getAllByRole("region", { name: "Payments" })).toHaveLength(1);
  });

  it("phone: payments stay after everything else", async () => {
    await open([pay(1)], false);
    expect(order().slice(0, 4)).toEqual([
      "plan-heading",
      "plans-heading",
      "usage-heading",
      "features-heading",
    ]);
    expect(order().at(-1)).toBe("payments-heading");
    expect(screen.getAllByRole("region", { name: "Payments" })).toHaveLength(1);
  });
});

describe("Your plan card on desktop", () => {
  const sentence = /nothing real is charged/;
  it("moves the test-mode sentence into the ? tip and keeps the Test mode chip in view", async () => {
    await open([], true);
    expect(screen.getByText("Test mode")).toBeTruthy();
    expect(screen.queryByText(sentence)).toBeNull();
    expect(screen.getByRole("button", { name: "About your plan" })).toBeTruthy();
    // Still reachable: open the tip.
    fireEvent.click(screen.getByRole("button", { name: "About your plan" }));
    expect(await screen.findByText(sentence)).toBeTruthy();
  });

  it("on a phone the test-mode sentence stays in view", async () => {
    await open([], false);
    expect(screen.getByText(sentence)).toBeTruthy();
    expect(screen.getByText("Test mode")).toBeTruthy();
  });
});
