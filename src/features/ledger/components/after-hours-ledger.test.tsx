// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/hooks/use-mounted", () => ({ useMounted: () => true }));

import type { LedgerEntry } from "../ledger.types";
import { AfterHoursLedger } from "./after-hours-ledger";

afterEach(cleanup);

describe("rest owed, as a manager reads it", () => {
  const show = () =>
    render(
      <AfterHoursLedger
        entries={[]}
        ledgerDefault="rest"
        isExplicitDefault={false}
        onSetDefault={vi.fn()}
        onUpdateEntry={vi.fn()}
        audience="manager"
        helperName="Rosa"
      />,
    );

  it("names the helper, and says nothing meant for developers", () => {
    const { container } = show();
    expect(screen.getByText("Rest owed this month · Rosa")).toBeTruthy();
    expect(container.textContent).not.toMatch(/placeholder|configurable/i);
    expect(container.textContent).not.toMatch(/—/);
  });

  it("the default toggle is big enough to tap one-handed", () => {
    show();
    for (const name of ["Banked rest", "Rest-day premium"]) {
      expect(screen.getByRole("button", { name }).className).toMatch(/\bmin-h-11\b/);
    }
  });
});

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

const showWith = (entries: LedgerEntry[], extra: Record<string, unknown> = {}) => {
  const onUpdateEntry = vi.fn();
  const onSetDefault = vi.fn(async () => {});
  render(
    <AfterHoursLedger
      entries={entries}
      ledgerDefault="rest"
      isExplicitDefault={false}
      onSetDefault={onSetDefault}
      onUpdateEntry={onUpdateEntry}
      audience="manager"
      helperName="Rosa"
      {...extra}
    />,
  );
  return { onUpdateEntry, onSetDefault };
};

describe("rest owed amounts", () => {
  it("totals minutes as hours and minutes, splitting out rest-day premium", () => {
    showWith([
      entry({ id: "a", autoMinutes: 90 }),
      entry({ id: "b", autoMinutes: 45, resolution: "premium" }),
    ]);
    expect(screen.getByText("1h 30m")).toBeTruthy();
    expect(screen.getByText(/45m at rest-day premium/)).toBeTruthy();
  });

  it("an empty month reads 0m and says there is nothing to reconcile", () => {
    showWith([]);
    expect(screen.getByText("0m")).toBeTruthy();
    expect(screen.getByText(/No after-hours yet this month/)).toBeTruthy();
  });

  it("a negative adjustment never drives an entry below 0m", () => {
    showWith([entry({ autoMinutes: 30, adjustMinutes: -500 })]);
    fireEvent.click(screen.getByRole("button", { name: /Show/ }));
    expect(screen.getAllByText("0m").length).toBeGreaterThan(1);
    expect(document.body.textContent).not.toMatch(/-\d/);
  });

  it("a very large entry keeps its figure on one line", () => {
    showWith([entry({ autoMinutes: 6000 })]);
    expect(screen.getByText("100h")).toBeTruthy();
  });

  it("a CJK or very long entry title is kept whole in the row", () => {
    const title = "夜の片付け".repeat(40);
    showWith([entry({ title })]);
    fireEvent.click(screen.getByRole("button", { name: /Show/ }));
    expect(screen.getByText(title)).toBeTruthy();
  });

  it("only this month's entries count", () => {
    showWith([entry({ doneTs: Date.now() - 70 * 86_400_000, autoMinutes: 600 })]);
    expect(screen.getByText("0m")).toBeTruthy();
  });
});

describe("rest owed controls", () => {
  it("tapping the selected default clears the override, and a double tap sends once", async () => {
    const { onSetDefault } = showWith([], { isExplicitDefault: true });
    const rest = screen.getByRole("button", { name: "Banked rest" });
    fireEvent.click(rest);
    fireEvent.click(rest);
    await waitFor(() => expect(onSetDefault).toHaveBeenCalledWith(null));
    expect(onSetDefault).toHaveBeenCalledTimes(1);
  });

  it("choosing the other default sends that value", async () => {
    const { onSetDefault } = showWith([]);
    fireEvent.click(screen.getByRole("button", { name: "Rest-day premium" }));
    await waitFor(() => expect(onSetDefault).toHaveBeenCalledWith("premium"));
  });

  it("the helper's own view has no default toggle", () => {
    showWith([], { audience: "helper", onSetDefault: undefined });
    expect(screen.queryByRole("button", { name: "Banked rest" })).toBeNull();
  });

  it("an entry's resolution and adjustment reach the handler", () => {
    const { onUpdateEntry } = showWith([entry()]);
    fireEvent.click(screen.getByRole("button", { name: /Show/ }));
    const premium = screen.getAllByRole("button", { name: "Rest-day premium" }).at(-1)!;
    fireEvent.click(premium);
    expect(onUpdateEntry).toHaveBeenCalledWith("e1", { resolution: "premium" });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "15" } });
    expect(onUpdateEntry).toHaveBeenCalledWith("e1", { adjustMinutes: 15 });
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "" } });
    expect(onUpdateEntry).toHaveBeenLastCalledWith("e1", { adjustMinutes: 0 });
  });
});
