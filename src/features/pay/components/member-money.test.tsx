// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LedgerEntry } from "@/features/ledger/ledger.types";
import type { Helper } from "@/features/people/people.types";
import { UNKNOWN_HELPER } from "@/features/people/people.utils";
import { fromHouseholdClock, setHouseholdTimeZone } from "@/lib/time";

import { MemberMoney } from "./member-money";

// Radix popper (the Learn More bubbles) needs ResizeObserver, which jsdom lacks.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const stores = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("@/features/dashboard/app-store-context", () => ({ useAppStores: () => stores.current }));
vi.mock("@/lib/pay-hr", () => ({ PAY_HR_ENABLED: false }));
vi.mock("@/features/dashboard/components/spend-and-payday", () => ({ PaydayCard: () => null }));
vi.mock("../hooks/use-household-cutoff", () => ({ useHouseholdCutoff: () => undefined }));
vi.mock("../hooks/use-unpaid-leave-due", () => ({
  useUnpaidLeaveDue: () => () => ({ deduction: 0 }),
}));
// The wallet and the time-off requests read the database; not what is tested here.
vi.mock("./helper-wallet-card", () => ({ HelperWalletCard: () => null }));
// Shown only while pay and HR is on (mocked off above); they pull in the pay server functions.
vi.mock("./payslip-history", () => ({ PayslipHistory: () => null }));
vi.mock("./missed-periods-card", () => ({ MissedPeriodsCard: () => null }));
// The card around the off-shift block: it hands over what MemberMoney gives it.
vi.mock("@/features/ledger/components/rest-off-requests", () => ({
  RestOffRequests: ({
    addedThisMonthMin,
    offShift,
  }: {
    addedThisMonthMin: number | null;
    offShift?: ReactNode;
  }) => (
    <div>
      <p data-testid="chip">{addedThisMonthMin === null ? "unread" : `+${addedThisMonthMin}m`}</p>
      {offShift}
    </div>
  ),
}));

const helper = (over: Partial<Helper> = {}): Helper => ({
  ...UNKNOWN_HELPER,
  id: "h1",
  name: "Rosa Reyes",
  short: "Rosa",
  initials: "R",
  ...over,
});

let seq = 0;
/** An entry that finished at `doneTs`, worth `minutes`. */
const at = (doneTs: number, title: string, minutes = 60, helperId = "h1"): LedgerEntry => ({
  id: `e${++seq}`,
  helperId,
  sourceId: `t${seq}`,
  kind: "task",
  title,
  startTs: doneTs - minutes * 60_000,
  doneTs,
  autoMinutes: minutes,
  adjustMinutes: 0,
  resolution: "rest",
  reason: "available",
});

/** When the household's clock reads y-mo-d h:mi (mo 1-12). */
const clock = (y: number, mo: number, d: number, h = 12, mi = 0) =>
  fromHouseholdClock(y, mo, d, h, mi).getTime();

const show = (entries: LedgerEntry[], h: Helper = helper()) => {
  stores.current = {
    ledger: { entries, updateEntry: vi.fn(), setHelperDefault: vi.fn() },
    invites: { refresh: vi.fn() },
    payslips: { payslips: [] },
    payPeriods: { byHelper: {}, missed: () => [] },
    vales: { vales: [] },
    session: { token: "tok", status: "authed", adminType: "primary", userId: "u1" },
    timeOff: { leave: [], reload: vi.fn() },
  };
  const ui = (who: Helper) => <MemberMoney helper={who} onBack={vi.fn()} scrollToOwed={false} />;
  const view = render(ui(h));
  return { ...view, again: (who: Helper) => view.rerender(ui(who)) };
};

const prev = () => screen.getByRole("button", { name: "Previous month" }) as HTMLButtonElement;
const next = () => screen.getByRole("button", { name: "Next month" }) as HTMLButtonElement;
const title = () => screen.getByRole("heading", { level: 3 }).textContent;
const rows = () =>
  screen
    .queryAllByRole("button", { expanded: false })
    .filter((b) => b.getAttribute("aria-controls")?.startsWith("off-shift-"))
    .map((b) => b.textContent ?? "");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setHouseholdTimeZone("Asia/Manila");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setHouseholdTimeZone(null);
});

const now = (iso: string) => vi.setSystemTime(new Date(iso));

describe("MemberMoney off-shift month navigation", () => {
  it("opens on the current month, with Next disabled and no year", () => {
    now("2026-11-15T04:00:00Z");
    show([at(clock(2026, 11, 3), "Wash the car"), at(clock(2026, 10, 20), "Old job")]);
    expect(title()).toBe("Off-shift work - November");
    expect(rows().join("|")).toContain("Wash the car");
    expect(rows().join("|")).not.toContain("Old job");
    expect(next().disabled).toBe(true);
    expect(prev().disabled).toBe(false);
  });

  it("steps back and forward, and each month shows only its own entries", () => {
    now("2026-11-15T04:00:00Z");
    show([
      at(clock(2026, 11, 3), "Nov job"),
      at(clock(2026, 10, 20), "Oct job"),
      at(clock(2026, 9, 2), "Sep job"),
    ]);
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - October");
    expect(rows().join("|")).toContain("Oct job");
    expect(rows().join("|")).not.toContain("Nov job");
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - September");
    expect(rows().join("|")).toContain("Sep job");
    expect(prev().disabled).toBe(true);
    fireEvent.click(next());
    fireEvent.click(next());
    expect(title()).toBe("Off-shift work - November");
    expect(rows().join("|")).toContain("Nov job");
    expect(next().disabled).toBe(true);
  });

  it("Previous stops at the month of the earliest entry, and Next never goes past this month", () => {
    now("2026-11-15T04:00:00Z");
    show([at(clock(2026, 10, 9), "Oct job")]);
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - October");
    expect(prev().disabled).toBe(true);
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - October");
    fireEvent.click(next());
    fireEvent.click(next());
    expect(title()).toBe("Off-shift work - November");
    expect(next().disabled).toBe(true);
  });

  it("with no entries at all both arrows are disabled and the month stays this one", () => {
    now("2026-11-15T04:00:00Z");
    show([]);
    expect(prev().disabled).toBe(true);
    expect(next().disabled).toBe(true);
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - November");
    expect(screen.getByText("No off-shift work this month. Nothing to check.")).toBeTruthy();
  });

  it("another member's entries do not widen this member's range", () => {
    now("2026-11-15T04:00:00Z");
    show([at(clock(2025, 1, 5), "Someone else", 60, "h2"), at(clock(2026, 11, 2), "Mine")]);
    expect(prev().disabled).toBe(true);
  });

  it("an empty past month says so as a past month, and carries the year when it is not this year", () => {
    now("2027-01-15T04:00:00Z");
    show([at(clock(2026, 10, 9), "Oct job"), at(clock(2027, 1, 4), "Jan job")]);
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - December 2026");
    expect(screen.getByText("No off-shift work in December 2026. Nothing to check.")).toBeTruthy();
    expect(screen.queryByText("No off-shift work this month. Nothing to check.")).toBeNull();
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - November 2026");
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - October 2026");
    expect(rows().join("|")).toContain("Oct job");
  });

  it("crosses a year boundary: January back to December of the year before, and forward again", () => {
    now("2027-01-15T04:00:00Z");
    show([at(clock(2026, 12, 31, 23, 30), "New Year's Eve"), at(clock(2027, 1, 2), "Jan job")]);
    expect(title()).toBe("Off-shift work - January");
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - December 2026");
    expect(rows().join("|")).toContain("New Year's Eve");
    expect(rows().join("|")).not.toContain("Jan job");
    fireEvent.click(next());
    expect(title()).toBe("Off-shift work - January");
    expect(rows().join("|")).toContain("Jan job");
  });

  it("reads the month on the household's clock, not UTC's", () => {
    // 20:00 UTC on 30 November is 04:00 on 1 December in Manila.
    now("2026-11-30T20:00:00Z");
    show([
      at(clock(2026, 12, 1, 1, 0), "Just after midnight"),
      at(clock(2026, 11, 30, 22, 0), "Late on the 30th"),
    ]);
    expect(title()).toBe("Off-shift work - December");
    expect(rows().join("|")).toContain("Just after midnight");
    expect(rows().join("|")).not.toContain("Late on the 30th");
    expect(screen.getByTestId("chip").textContent).toBe("+60m");
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - November");
    expect(rows().join("|")).toContain("Late on the 30th");
  });

  it("reads it on the household's clock when that is behind UTC too", () => {
    setHouseholdTimeZone("Pacific/Honolulu");
    // 03:00 UTC on 1 December is 17:00 on 30 November in Honolulu.
    now("2026-12-01T03:00:00Z");
    show([at(clock(2026, 11, 30, 9, 0), "Morning of the 30th"), at(clock(2026, 10, 5), "Oct job")]);
    expect(title()).toBe("Off-shift work - November");
    expect(rows().join("|")).toContain("Morning of the 30th");
  });

  it("counts an entry at the very first instant of a month, and one at the very last", () => {
    now("2026-12-15T04:00:00Z");
    const first = clock(2026, 11, 1, 0, 0);
    const lastMs = clock(2026, 12, 1, 0, 0) - 1;
    show([
      at(first - 1, "Just before November"),
      at(first, "First instant"),
      at(lastMs, "Last instant"),
      at(lastMs + 1, "First instant of December"),
    ]);
    expect(rows().join("|")).toContain("First instant of December");
    expect(rows().join("|")).not.toContain("Last instant");
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - November");
    const text = rows().join("|");
    expect(text).toContain("First instant");
    expect(text).toContain("Last instant");
    expect(text).not.toContain("Just before November");
    expect(text).not.toContain("First instant of December");
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - October");
    expect(rows().join("|")).toContain("Just before November");
  });

  it("the Rest owed chip stays about the current month while another is browsed", () => {
    now("2026-11-15T04:00:00Z");
    show([at(clock(2026, 11, 3), "Nov job", 90), at(clock(2026, 10, 20), "Oct job", 600)]);
    expect(screen.getByTestId("chip").textContent).toBe("+90m");
    fireEvent.click(prev());
    expect(rows().join("|")).toContain("Oct job");
    expect(screen.getByTestId("chip").textContent).toBe("+90m");
  });

  it("a double tap steps twice, but never past either end", () => {
    now("2026-11-15T04:00:00Z");
    show([
      at(clock(2026, 9, 2), "Sep job"),
      at(clock(2026, 10, 20), "Oct job"),
      at(clock(2026, 11, 3), "Nov job"),
    ]);
    const back = prev();
    fireEvent.click(back);
    fireEvent.click(back);
    fireEvent.click(back);
    fireEvent.click(back);
    expect(title()).toBe("Off-shift work - September");
    const forward = next();
    fireEvent.click(forward);
    fireEvent.click(forward);
    fireEvent.click(forward);
    fireEvent.click(forward);
    expect(title()).toBe("Off-shift work - November");
  });

  it("two taps in one batch clamp at the earliest month", () => {
    now("2026-11-15T04:00:00Z");
    show([at(clock(2026, 10, 20), "Oct job")]);
    const back = prev();
    act(() => {
      back.click();
      back.click();
      back.click();
    });
    expect(title()).toBe("Off-shift work - October");
    expect(prev().disabled).toBe(true);
  });

  it("another member starts on the current month again", () => {
    now("2026-11-15T04:00:00Z");
    const mine = at(clock(2026, 9, 2), "Rosa's Sep job");
    const theirs = at(clock(2026, 9, 3), "Lito's Sep job", 60, "h2");
    const { again } = show([mine, theirs, at(clock(2026, 11, 1), "Rosa Nov")]);
    fireEvent.click(prev());
    fireEvent.click(prev());
    expect(title()).toBe("Off-shift work - September");
    again(helper({ id: "h2", short: "Lito", initials: "L" }));
    expect(title()).toBe("Off-shift work - November");
    expect(rows().join("|")).not.toContain("Rosa");
  });

  it("the arrows are named buttons, and the title announces the change", () => {
    now("2026-11-15T04:00:00Z");
    show([at(clock(2026, 10, 9), "Oct job")]);
    const heading = screen.getByRole("heading", { level: 3 });
    expect(heading.getAttribute("aria-live")).toBe("polite");
    const section = heading.closest("section") as HTMLElement;
    expect(within(section).getAllByRole("button", { name: /month$/ })).toHaveLength(2);
  });
});
