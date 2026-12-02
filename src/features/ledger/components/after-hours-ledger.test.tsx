// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { LedgerEntry } from "../ledger.types";
import { monthSummary } from "../ledger.utils";
import { OffShiftWork, RestDefaultCard } from "./after-hours-ledger";

// Radix popper (the Learn More bubbles) needs ResizeObserver, which jsdom lacks.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(cleanup);

const entry = (over: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id: "e1",
  helperId: "h1",
  sourceId: "t1",
  kind: "task",
  title: "Wash the car",
  startTs: Date.now() - 3_600_000,
  doneTs: Date.now(),
  autoMinutes: 90,
  adjustMinutes: 0,
  resolution: "rest",
  reason: "available",
  ...over,
});

describe("monthSummary", () => {
  it("totals this month's minutes, splitting out rest-day premium", () => {
    const s = monthSummary([
      entry({ id: "a", autoMinutes: 90 }),
      entry({ id: "b", autoMinutes: 45, resolution: "premium" }),
    ]);
    expect(s).toMatchObject({ totalMin: 135, premiumMin: 45, restMin: 90 });
  });
  it("an empty month is zero", () => {
    expect(monthSummary([])).toMatchObject({ totalMin: 0, premiumMin: 0, restMin: 0 });
  });
  it("only this month's entries count, newest first", () => {
    const old = entry({ id: "old", doneTs: Date.now() - 70 * 86_400_000, autoMinutes: 600 });
    const s = monthSummary([
      old,
      entry({ id: "a", doneTs: Date.now() - 1000 }),
      entry({ id: "b" }),
    ]);
    expect(s.monthEntries.map((e) => e.id)).toEqual(["b", "a"]);
    expect(s.totalMin).toBe(180);
  });
  it("a negative adjustment never drives an entry below 0", () => {
    expect(monthSummary([entry({ autoMinutes: 30, adjustMinutes: -500 })]).totalMin).toBe(0);
  });
});

describe("OffShiftWork", () => {
  const show = (entries: LedgerEntry[], now = new Date()) => {
    const onUpdateEntry = vi.fn();
    render(<OffShiftWork entries={entries} onUpdateEntry={onUpdateEntry} now={now} />);
    return { onUpdateEntry };
  };

  it("names the month, and an empty month says there is nothing to check", () => {
    show([], new Date(2026, 10, 15));
    expect(screen.getByRole("heading", { name: "Off-shift work - November" })).toBeTruthy();
    expect(screen.getByText("No off-shift work this month. Nothing to check.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Learn More" })).toBeTruthy();
  });

  it("a row shows date block, title, time line and +duration, no Learn More", () => {
    const done = new Date(2026, 10, 14, 20, 0).getTime();
    show([
      entry({
        title: "Helped at the party",
        startTs: done - 7_200_000,
        doneTs: done,
        autoMinutes: 120,
      }),
    ]);
    expect(screen.getByText("Nov")).toBeTruthy();
    expect(screen.getByText("14")).toBeTruthy();
    expect(screen.getByText("Helped at the party")).toBeTruthy();
    expect(screen.getByText("+2h")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Learn More" })).toBeNull();
  });

  it("a rest-day entry puts 'Rest day' before its time", () => {
    show([entry({ reason: "rest_day" })]);
    expect(screen.getByText(/^Rest day \d{1,2}:\d{2} (AM|PM) – /)).toBeTruthy();
  });

  it("a zero-minute or large entry keeps a sane figure", () => {
    show([
      entry({ id: "a", autoMinutes: 6000 }),
      entry({ id: "b", autoMinutes: 30, adjustMinutes: -500 }),
    ]);
    expect(screen.getByText("+100h")).toBeTruthy();
    expect(screen.getByText("+0m")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/-\d/);
  });

  it("a CJK or very long title is kept whole in the row", () => {
    const title = "夜の片付け".repeat(40);
    show([entry({ title })]);
    expect(screen.getByText(title)).toBeTruthy();
  });

  it("a row opens to adjust the minutes and how it is repaid, and the handler gets them", () => {
    const { onUpdateEntry } = show([entry()]);
    const row = screen.getByRole("button", { name: /Wash the car/ });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("spinbutton")).toBeNull();
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Rest-day premium" }));
    expect(onUpdateEntry).toHaveBeenCalledWith("e1", { resolution: "premium" });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "15" } });
    expect(onUpdateEntry).toHaveBeenCalledWith("e1", { adjustMinutes: 15 });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "" } });
    expect(onUpdateEntry).toHaveBeenLastCalledWith("e1", { adjustMinutes: 0 });
    fireEvent.click(row);
    expect(screen.queryByRole("spinbutton")).toBeNull();
  });
});

describe("RestDefaultCard", () => {
  const show = (over: Record<string, unknown> = {}) => {
    const onSetDefault = vi.fn(async () => {});
    render(
      <RestDefaultCard
        helperName="Rosa"
        ledgerDefault="rest"
        isExplicitDefault={false}
        onSetDefault={onSetDefault}
        {...over}
      />,
    );
    return { onSetDefault };
  };

  it("names the member and says the default is not set, with neither option chosen", () => {
    show();
    expect(screen.getByText("Rosa's default")).toBeTruthy();
    expect(screen.getByText(/defaults to banked rest/).textContent).toBe(
      "Not set defaults to banked rest",
    );
    for (const name of ["Banked rest", "Rest-day premium"]) {
      expect(screen.getByRole("button", { name }).getAttribute("aria-pressed")).toBe("false");
    }
  });

  it("the default toggle is a labelled two-option group", () => {
    show();
    expect(screen.getByRole("group", { name: "How off-shift work is repaid." })).toBeTruthy();
  });

  it("an explicit default shows chosen, and says tapping again clears it", () => {
    show({ isExplicitDefault: true, ledgerDefault: "premium" });
    expect(
      screen.getByRole("button", { name: "Rest-day premium" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.getByText(/tap again to clear/)).toBeTruthy();
  });

  it("tapping the selected default clears the override, and a double tap sends once", async () => {
    let release: () => void = () => {};
    const onSetDefault = vi.fn(() => new Promise<void>((r) => (release = r)));
    show({ isExplicitDefault: true, onSetDefault });
    const rest = screen.getByRole("button", { name: "Banked rest" });
    fireEvent.click(rest);
    fireEvent.click(rest);
    fireEvent.click(screen.getByRole("button", { name: "Rest-day premium" }));
    release();
    await waitFor(() => expect(onSetDefault).toHaveBeenCalledWith(null));
    expect(onSetDefault).toHaveBeenCalledTimes(1);
  });

  it("choosing the other default sends that value, and a failed save lets the next tap through", async () => {
    const onSetDefault = vi
      .fn<(r: string | null) => Promise<void>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(undefined);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    show({ onSetDefault });
    fireEvent.click(screen.getByRole("button", { name: "Rest-day premium" }));
    await waitFor(() => expect(onSetDefault).toHaveBeenCalledWith("premium"));
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.click(screen.getByRole("button", { name: "Rest-day premium" }));
    await waitFor(() => expect(onSetDefault).toHaveBeenCalledTimes(2));
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("the bubble explains that available time still adds rest owed", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Learn More" }));
    expect(
      screen.getByText("Work done off shift still adds rest owed, even when marked Available."),
    ).toBeTruthy();
  });

  it("a long or CJK member name stays whole", () => {
    show({ helperName: "田中花子".repeat(20) });
    expect(screen.getByText(`${"田中花子".repeat(20)}'s default`)).toBeTruthy();
  });
});
