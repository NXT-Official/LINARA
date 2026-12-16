// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";

const grocery = vi.hoisted(() => ({
  current: { spent: 0, budget: 0, remaining: 0, runsAvailable: true },
}));
const payroll = vi.hoisted(() => ({
  current: {
    rows: [] as unknown[],
    dueTotal: 0,
    inFlightTotal: 0,
    paidTotal: 0,
    needsReviewCount: 0,
    restOwedMinutesTotal: 0,
    loading: false,
  },
}));
const missedFor = vi.hoisted(() => ({ fn: (_id: string): unknown[] => [] }));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/features/groceries/grocery-context", () => ({ useGrocery: () => grocery.current }));
vi.mock("../app-store-context", () => ({
  useAppStores: () => ({
    vales: { vales: [] },
    payslips: { payslips: [] },
    payPeriods: { byHelper: {}, missed: (id: string) => missedFor.fn(id) },
    employedHelpers: [],
    session: { token: "t", status: "authed" },
    timeOff: { leave: [] },
  }),
}));
vi.mock("@/features/pay/hooks/use-household-payroll", () => ({
  useHouseholdPayroll: () => payroll.current,
}));

import { PaydayCard, SpendCard } from "./spend-and-payday";

afterEach(() => {
  cleanup();
  grocery.current = { spent: 0, budget: 0, remaining: 0, runsAvailable: true };
  missedFor.fn = () => [];
});

const spend = (g: Partial<typeof grocery.current>) => {
  grocery.current = { ...grocery.current, ...g };
  return render(<SpendCard />);
};
const bar = () => screen.queryByRole("progressbar");
const fill = () => (bar()?.querySelector("[data-fill]") as HTMLElement | null)?.style.transform;

describe("SpendCard amounts", () => {
  it("shows spent in bold with 'of budget' beside it and a half-full bar", () => {
    spend({ spent: 3890, budget: 8000, remaining: 4110 });
    expect(screen.getByText("₱3,890")).toBeTruthy();
    expect(screen.getByText("of ₱8,000")).toBeTruthy();
    expect(screen.getByText("₱4,110 available")).toBeTruthy();
    expect(bar()?.getAttribute("aria-valuenow")).toBe("3890");
    expect(fill()).toBe(`scaleX(${3890 / 8000})`);
  });

  it("zero spent against a budget: ₱0, empty bar, all of it available", () => {
    spend({ spent: 0, budget: 8000, remaining: 8000 });
    expect(screen.getByText("₱0")).toBeTruthy();
    expect(fill()).toBe("scaleX(0)");
    expect(screen.getByText("₱8,000 available")).toBeTruthy();
  });

  it("over budget: keeps the 'Over by' figure, caps the bar at full, no 'available'", () => {
    spend({ spent: 9500, budget: 8000, remaining: -1500 });
    expect(screen.getByText("Over by ₱1,500")).toBeTruthy();
    expect(screen.queryByText(/available/)).toBeNull();
    expect(fill()).toBe("scaleX(1)");
    expect(screen.getByText("₱9,500").className).toMatch(/text-rose-ink/);
  });

  it("exactly on budget is not over", () => {
    spend({ spent: 8000, budget: 8000, remaining: 0 });
    expect(screen.queryByText(/Over by/)).toBeNull();
    expect(screen.getByText("₱0 available")).toBeTruthy();
    expect(fill()).toBe("scaleX(1)");
  });

  it("no budget set: no bar, no 'of ₱0', no NaN or Infinity, a way to set one", () => {
    const { container } = spend({ spent: 1200, budget: 0, remaining: 0 });
    expect(bar()).toBeNull();
    expect(screen.getByText("₱1,200")).toBeTruthy();
    expect(screen.queryByText(/of ₱0/)).toBeNull();
    expect(screen.getByText("No monthly budget set")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Set a budget on the Pantry page" })).toBeTruthy();
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
  });

  it("weekly petty cash with a zero target still renders without dividing by zero", () => {
    const { container } = spend({ spent: 300, budget: 0, remaining: 0, runsAvailable: false });
    expect(bar()).toBeNull();
    expect(screen.getByText("of ₱0")).toBeTruthy();
    expect(screen.getByText("Over by ₱300")).toBeTruthy();
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
  });

  it("negative spent (a refund) cannot push the bar below empty", () => {
    spend({ spent: -250, budget: 8000, remaining: 8250 });
    expect(fill()).toBe("scaleX(0)");
    expect(screen.queryByText(/Over by/)).toBeNull();
  });

  it("very large figures keep their grouping and do not break the bar", () => {
    const { container } = spend({ spent: 1e12, budget: 5e11, remaining: -5e11 });
    expect(screen.getByText("₱1,000,000,000,000")).toBeTruthy();
    expect(screen.getByText("Over by ₱500,000,000,000")).toBeTruthy();
    expect(fill()).toBe("scaleX(1)");
    expect(container.textContent).not.toMatch(/NaN|e\+/);
  });

  it("NaN spent never reaches the bar as a width", () => {
    spend({ spent: Number.NaN, budget: 8000, remaining: 8000 });
    expect(fill()).toBe("scaleX(0)");
  });

  it("every figure is set in tabular numerals", () => {
    spend({ spent: 3890, budget: 8000, remaining: 4110 });
    expect(screen.getByText("₱3,890").className).toMatch(/tabular-nums/);
    expect(screen.getByText("of ₱8,000").className).toMatch(/tabular-nums/);
  });

  it("uses the weekly wording when palengke runs are not available", () => {
    spend({ spent: 100, budget: 500, remaining: 400, runsAvailable: false });
    expect(screen.getByText("Petty cash spend")).toBeTruthy();
    expect(screen.getByText("This week")).toBeTruthy();
  });
});

const helper = { id: "h1", name: "Rosa Reyes", short: "Rosa", initials: "RR" } as Helper;
const setPayroll = (p: Partial<typeof payroll.current>) => {
  payroll.current = { ...payroll.current, ...p };
};

describe("PaydayCard amounts", () => {
  it("shows the still-to-pay total exactly as the payroll hook gives it", () => {
    setPayroll({
      dueTotal: 12345.5,
      paidTotal: 2000,
      loading: false,
      rows: [{ helper, cutoff: null, valeDeductions: 0, unpaidLeaveDeduction: 0, state: "due" }],
    });
    render(<PaydayCard helper={helper} />);
    // fmtPeso rounds to whole pesos: that rounding is unchanged by the redesign.
    expect(screen.getByText("₱12,346")).toBeTruthy();
    expect(screen.getByText("₱2,000")).toBeTruthy();
  });

  it("shows a dash, never a number, while the cutoff is unknown", () => {
    setPayroll({ dueTotal: 999, loading: true, rows: [] });
    const { container } = render(<PaydayCard helper={helper} />);
    expect(screen.getByText("—")).toBeTruthy();
    expect(container.textContent).not.toMatch(/₱999/);
  });

  it("zero due and everything paid reads as settled", () => {
    setPayroll({
      dueTotal: 0,
      paidTotal: 5000,
      loading: false,
      rows: [{ helper, cutoff: null, valeDeductions: 0, unpaidLeaveDeduction: 0, state: "paid" }],
    });
    render(<PaydayCard helper={helper} />);
    expect(screen.getByText("₱0")).toBeTruthy();
    expect(screen.getByText("Paid this cutoff")).toBeTruthy();
  });

  it("surfaces needs-review, sending, vale and unpaid leave in rose or muted text", () => {
    setPayroll({
      dueTotal: 100,
      inFlightTotal: 700,
      needsReviewCount: 1,
      loading: false,
      rows: [
        {
          helper,
          cutoff: null,
          valeDeductions: 300,
          unpaidLeaveDeduction: 150,
          state: "needs_review",
        },
      ],
    });
    render(<PaydayCard helper={helper} />);
    expect(screen.getByText(/₱700/)).toBeTruthy();
    expect(screen.getByText(/−₱300|₱300/)).toBeTruthy();
    expect(screen.getByText(/₱150/)).toBeTruthy();
    expect(screen.queryByText("A normal cutoff cycle")).toBeNull();
  });
});

describe("the compact cards on Today", () => {
  it("Palengke: month, amount, apricot bar and 'of budget'", () => {
    grocery.current = { spent: 4250, budget: 8000, remaining: 3750, runsAvailable: true };
    render(<SpendCard compact />);
    expect(screen.getByText("Palengke")).toBeTruthy();
    expect(screen.getByText("₱4,250")).toBeTruthy();
    expect(screen.getByText("of ₱8,000 budget")).toBeTruthy();
    expect(fill()).toBe(`scaleX(${4250 / 8000})`);
  });

  it("no budget: 'No budget yet' with a Set one link to Pantry, no bar, no NaN", () => {
    grocery.current = { spent: 0, budget: 0, remaining: 0, runsAvailable: true };
    const { container } = render(<SpendCard compact />);
    expect(screen.getByText(/No budget yet/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Set one" }).getAttribute("href")).toBe(
      "/manager/pantry",
    );
    expect(bar()).toBeNull();
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
  });

  it("over budget still says so and caps the bar", () => {
    grocery.current = { spent: 9500, budget: 8000, remaining: -1500, runsAvailable: true };
    render(<SpendCard compact />);
    expect(screen.getByText("Over by ₱1,500")).toBeTruthy();
    expect(fill()).toBe("scaleX(1)");
  });

  it("Payroll due with no members: ₱0, 'No members yet', 'Regular cutoff', no bar", () => {
    payroll.current = {
      rows: [],
      dueTotal: 0,
      inFlightTotal: 0,
      paidTotal: 0,
      needsReviewCount: 0,
      restOwedMinutesTotal: 0,
      loading: false,
    };
    render(<PaydayCard compact />);
    expect(screen.getByText("Payroll due")).toBeTruthy();
    expect(screen.getByText("₱0")).toBeTruthy();
    expect(screen.getByText("No members yet")).toBeTruthy();
    expect(screen.getByText("Regular cutoff")).toBeTruthy();
    expect(bar()).toBeNull();
  });

  it("the full cards used by Money are unchanged by the compact option", () => {
    grocery.current = { spent: 0, budget: 8000, remaining: 8000, runsAvailable: true };
    render(<SpendCard />);
    expect(screen.getByText("₱8,000 available")).toBeTruthy();
    expect(screen.queryByText("Palengke")).toBeNull();
  });
});
