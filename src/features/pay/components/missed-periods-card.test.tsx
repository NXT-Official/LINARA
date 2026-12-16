// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";

import type { PayPeriod, ThirteenthMonth } from "../pay.types";

const mode = vi.hoisted(() => ({ on: false }));
vi.mock("../payout-mode", () => ({
  get XENDIT_PAYOUTS_ON() {
    return mode.on;
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({ session: { token: "t" } }),
}));
vi.mock("../payout-account.actions", () => ({ getPayoutAccountFn: vi.fn(async () => null) }));
vi.mock("../pay.actions", () => ({
  previewPaymentFn: vi.fn(async () => ({ netPay: 0 })),
  getThirteenthMonthFn: vi.fn(),
}));
vi.mock("../period-estimate", () => ({
  periodEstimate: (_h: unknown, p: { fullStart: string }) =>
    p.fullStart === "2026-10-01" ? 4000 : p.fullStart === "2026-10-16" ? 0 : 1234567.6,
}));

import { getThirteenthMonthFn } from "../pay.actions";
import { MissedPeriodsCard } from "./missed-periods-card";

const thirteenth = vi.mocked(getThirteenthMonthFn);
const helper = {
  id: "h1",
  name: "Rosa Reyes",
  short: "Rosa",
  initials: "RR",
  phone: "0917",
} as Helper;

const period = (fullStart: string, fullEnd: string, over: Partial<PayPeriod> = {}): PayPeriod =>
  ({
    fullStart,
    fullEnd,
    workedStart: fullStart,
    workedEnd: fullEnd,
    isCurrent: false,
    isFinal: false,
    payslipId: null,
    payslipStatus: null,
    payslipProvider: null,
    ...over,
  }) as PayPeriod;

beforeEach(() => {
  thirteenth.mockResolvedValue({ amount: 0 } as ThirteenthMonth);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mode.on = false;
});

const show = (missed: PayPeriod[], over: Record<string, unknown> = {}) =>
  render(
    <MissedPeriodsCard
      helper={helper}
      missed={missed}
      token="t"
      payslipsVersion="v1"
      unsettledVales={0}
      canPay
      onPayNow={vi.fn()}
      onRecordOffApp={vi.fn(async () => ({}))}
      {...over}
    />,
  );

describe("MissedPeriodsCard", () => {
  it("renders nothing when nothing is owed", async () => {
    const { container } = show([]);
    await waitFor(() => expect(thirteenth).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("lists each unpaid period with its amount, an Unpaid chip, and the total in the title", () => {
    show([period("2026-10-01", "2026-10-15"), period("2026-10-16", "2026-10-31")]);
    expect(screen.getByText(/2 unpaid pay periods/)).toBeTruthy();
    expect(screen.getByText("₱4,000")).toBeTruthy();
    expect(screen.getByText("₱0")).toBeTruthy();
    expect(screen.getAllByText("Unpaid")).toHaveLength(2);
    // Title total is the sum before rounding per row: 4000 + 0.
    expect(screen.getByText(/·\s*₱4,000/)).toBeTruthy();
  });

  it("rounds a very large estimate the way fmtPeso always has", () => {
    show([period("2026-09-01", "2026-09-15")]);
    expect(screen.getByText("₱1,234,568")).toBeTruthy();
  });

  it("shows the advance still owed, which a manager needs before paying", () => {
    show([period("2026-10-01", "2026-10-15")], { unsettledVales: 650 });
    expect(screen.getByText(/₱650 advance still owed/)).toBeTruthy();
  });

  it("with live payments off, offers the labelled GCash or Maya control and a confirm step", () => {
    const onRecordOffApp = vi.fn(async () => ({}));
    show([period("2026-10-01", "2026-10-15")], { onRecordOffApp });
    fireEvent.click(screen.getByRole("button", { name: /Pay .* by GCash or Maya/ }));
    expect(onRecordOffApp).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("with live payments on, offers GCash, Maya and paid-outside, each named for the period", () => {
    mode.on = true;
    show([period("2026-10-01", "2026-10-15")]);
    expect(screen.getByRole("button", { name: /Pay .* via GCash/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Pay .* via Maya/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Paid outside Linara/ })).toBeTruthy();
  });

  it("a role that cannot pay still sees the amounts but no pay buttons", () => {
    show([period("2026-10-01", "2026-10-15")], { canPay: false });
    expect(screen.getByText("₱4,000")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Pay|Paid outside/ })).toBeNull();
  });

  it("shows 13th-month pay with its amount even when no period is missed", async () => {
    thirteenth.mockResolvedValue({
      year: 2026,
      amount: 9000,
      basicEarned: 108000,
      periodStart: "2026-01-01",
      dueBy: "2026-12-24",
      payable: true,
      payableFrom: "2026-12-01",
      payslipId: null,
      payslipStatus: null,
    } as unknown as ThirteenthMonth);
    show([]);
    expect(await screen.findByText("₱9,000")).toBeTruthy();
    expect(screen.getByText(/13th-month pay 2026/)).toBeTruthy();
  });

  it("a failed 13th-month lookup leaves the missed periods alone", async () => {
    thirteenth.mockRejectedValue(new Error("offline"));
    show([period("2026-10-01", "2026-10-15")]);
    await waitFor(() => expect(thirteenth).toHaveBeenCalled());
    expect(screen.getByText("₱4,000")).toBeTruthy();
  });

  it("caps a long list and keeps the rest one tap away", () => {
    show([
      period("2026-10-01", "2026-10-15"),
      period("2026-09-01", "2026-09-15"),
      period("2026-08-01", "2026-08-15"),
      period("2026-07-01", "2026-07-15"),
      period("2026-06-01", "2026-06-15"),
    ]);
    expect(screen.getAllByText("Unpaid")).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: /Show 2 more/ }));
    expect(screen.getAllByText("Unpaid")).toHaveLength(5);
  });
});
