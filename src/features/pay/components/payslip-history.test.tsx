// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";

import type { Payslip } from "../pay.types";

const mode = vi.hoisted(() => ({ on: false }));
vi.mock("../payout-mode", () => ({
  get XENDIT_PAYOUTS_ON() {
    return mode.on;
  },
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({ session: { token: "t" } }),
}));
vi.mock("../payout-account.actions", () => ({ getPayoutAccountFn: vi.fn(async () => null) }));
vi.mock("../pay.actions", () => ({ previewPaymentFn: vi.fn(async () => ({ netPay: 0 })) }));

import { PayslipHistory } from "./payslip-history";

afterEach(() => {
  cleanup();
  mode.on = false;
});

const helper = {
  id: "h1",
  name: "Rosa Reyes",
  short: "Rosa",
  initials: "RR",
  phone: "0917",
} as Helper;
const cutoff = { cutoffStart: "2026-12-01", cutoffEnd: "2026-12-15" };

const slip = (over: Partial<Payslip> = {}): Payslip => ({
  id: "p1",
  helperId: "h1",
  cutoffStart: "2026-11-01",
  cutoffEnd: "2026-11-15",
  basePay: 0,
  statutoryEmployeeShare: 0,
  valeDeductions: 0,
  unpaidLeaveDays: 0,
  unpaidLeaveDeduction: 0,
  netPay: 8000,
  kind: "regular",
  payoutProvider: "xendit",
  payoutChannelCode: "PH_GCASH",
  payoutStatus: "succeeded",
  failureReason: null,
  requestedAt: "2026-11-15T00:00:00Z",
  confirmedAt: null,
  paidOn: null,
  manualNote: null,
  helperAck: null,
  helperAckNote: null,
  ...over,
});

const show = (
  props: Partial<Parameters<typeof PayslipHistory>[0]> = {},
  payslips: Payslip[] = [],
) =>
  render(
    <PayslipHistory
      helper={helper}
      payslips={payslips}
      cutoff={cutoff}
      estimate={4321}
      onPayNow={vi.fn()}
      onReconcile={vi.fn(async () => ({ status: "x", changed: false }))}
      onRecordOffApp={vi.fn(async () => ({}))}
      onWithdrawOffApp={vi.fn(async () => {})}
      {...props}
    />,
  );

describe("PayslipHistory with live payments off", () => {
  it("still shows the labelled 'Pay by GCash or Maya' and 'Paid outside Linara' controls", () => {
    show();
    expect(screen.getByRole("button", { name: "Pay by GCash or Maya" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Paid outside Linara" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pay via GCash" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Pay via Maya" })).toBeNull();
  });

  it("states the amount about to be sent, rounded the way it always was", () => {
    show({ estimate: 4320.6 });
    expect(screen.getByText("₱4,321")).toBeTruthy();
  });

  it("offers no pay button at all until the cutoff is known", () => {
    show({ cutoff: null });
    expect(screen.queryByRole("button", { name: /Pay|Paid outside/ })).toBeNull();
    expect(screen.getByText("Loading cutoff…")).toBeTruthy();
  });

  it("hides the outside-Linara record button for a role that cannot pay", () => {
    show({ onRecordOffApp: undefined });
    expect(screen.queryByRole("button", { name: "Pay by GCash or Maya" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Paid outside Linara" })).toBeNull();
  });

  it("opens the confirm step instead of paying on the first tap", () => {
    const onRecordOffApp = vi.fn(async () => ({}));
    show({ onRecordOffApp });
    fireEvent.click(screen.getByRole("button", { name: "Pay by GCash or Maya" }));
    expect(onRecordOffApp).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("shows no pay buttons once this cutoff already has a payslip (no double pay)", () => {
    show({}, [slip({ cutoffStart: cutoff.cutoffStart, cutoffEnd: cutoff.cutoffEnd })]);
    expect(screen.queryByRole("button", { name: /Pay by|Pay via|Paid outside/ })).toBeNull();
  });
});

describe("PayslipHistory with live payments on", () => {
  it("shows GCash as the main button and Maya as the secondary, and confirms before sending", () => {
    mode.on = true;
    const onPayNow = vi.fn();
    show({ onPayNow });
    expect(screen.getByRole("button", { name: "Pay via GCash" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Pay via Maya" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pay by GCash or Maya" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Pay via GCash" }));
    expect(onPayNow).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("payslip history rows", () => {
  it("lists amounts exactly, with the status chip next to each", () => {
    show({}, [
      slip({ id: "a", netPay: 0 }),
      slip({
        id: "b",
        netPay: -150,
        payoutStatus: "failed",
        cutoffStart: "2026-10-01",
        cutoffEnd: "2026-10-15",
      }),
      slip({
        id: "c",
        netPay: 1234567.4,
        payoutStatus: "processing",
        cutoffStart: "2026-09-01",
        cutoffEnd: "2026-09-15",
      }),
    ]);
    expect(screen.getByText("₱0")).toBeTruthy();
    expect(screen.getByText("₱-150")).toBeTruthy();
    expect(screen.getByText("₱1,234,567")).toBeTruthy();
    expect(screen.getByText("Paid")).toBeTruthy();
  });

  it("an outside-Linara payment awaiting her answer can be withdrawn, once, with a visible note", async () => {
    const onWithdrawOffApp = vi.fn(async () => {});
    show({ onWithdrawOffApp }, [
      slip({
        payoutProvider: "manual",
        payoutChannelCode: "CASH",
        helperAck: "pending" as Payslip["helperAck"],
        manualNote: "Cash at the door",
        helperAckNote: "Counted it",
      }),
    ]);
    expect(screen.getByText(/Cash at the door/)).toBeTruthy();
    expect(screen.getByText(/Counted it/)).toBeTruthy();
    const withdraw = screen.getByRole("button", { name: /Withdraw/ });
    fireEvent.click(withdraw);
    fireEvent.click(withdraw);
    await waitFor(() => expect(onWithdrawOffApp).toHaveBeenCalledWith("p1"));
    expect(onWithdrawOffApp).toHaveBeenCalledTimes(1);
  });

  it("a confirmed outside payment has no withdraw button", () => {
    show({}, [
      slip({ payoutProvider: "manual", payoutChannelCode: "CASH", helperAck: "confirmed" }),
    ]);
    expect(screen.queryByRole("button", { name: /Withdraw/ })).toBeNull();
  });

  it("a failed withdraw leaves the button usable again", async () => {
    const onWithdrawOffApp = vi.fn(async () => {
      throw new Error("nope");
    });
    show({ onWithdrawOffApp }, [
      slip({ payoutProvider: "manual", payoutChannelCode: "CASH", helperAck: null }),
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Withdraw/ }));
    await waitFor(() => expect(onWithdrawOffApp).toHaveBeenCalled());
    await waitFor(() =>
      expect((screen.getByRole("button", { name: /Withdraw/ }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
  });

  it("a stuck payout says so and offers one safe action, asking Xendit", async () => {
    const onReconcile = vi.fn(async () => ({ status: "processing", changed: false }));
    show({ onReconcile }, [
      slip({
        cutoffStart: cutoff.cutoffStart,
        cutoffEnd: cutoff.cutoffEnd,
        payoutStatus: "pending_send",
        requestedAt: "2020-01-01T00:00:00Z",
      }),
    ]);
    expect(screen.getByText(/Stuck for/)).toBeTruthy();
    const check = screen.getByRole("button", { name: "Check with Xendit" });
    fireEvent.click(check);
    await waitFor(() => expect(onReconcile).toHaveBeenCalledWith("p1"));
  });

  it("a payout that needs review is flagged and keeps pay buttons away", () => {
    show({}, [
      slip({
        cutoffStart: cutoff.cutoffStart,
        cutoffEnd: cutoff.cutoffEnd,
        payoutStatus: "needs_review",
      }),
    ]);
    expect(screen.getAllByText("Needs review").length).toBeGreaterThan(0);
    expect(screen.getByRole("status").textContent).toMatch(/Xendit/);
    expect(screen.queryByRole("button", { name: /Pay by|Pay via/ })).toBeNull();
  });

  it("copes with a very long note and CJK text without dropping it", () => {
    const note = "支払い済み".repeat(60);
    show({}, [slip({ payoutProvider: "manual", payoutChannelCode: "CASH", manualNote: note })]);
    expect(screen.getByText((content) => content.includes(note))).toBeTruthy();
  });

  it("renders nothing for no member", () => {
    const { container } = show({ helper: null });
    expect(container.textContent).toBe("");
  });
});
