// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WeekStrip, type WeekDay } from "./week-strip";

afterEach(cleanup);

const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const week = (): WeekDay[] =>
  names.map((w, i) => ({
    key: `d${i + 1}`,
    weekday: w,
    day: i + 1,
    isToday: i === 0,
    isRest: i === 6,
  }));

describe("WeekStrip", () => {
  it("renders nothing and does not crash with 0 days", () => {
    const { container } = render(<WeekStrip days={[]} onSelect={() => {}} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(container.firstElementChild?.children).toHaveLength(0);
  });

  it("renders seven cells and marks only today", () => {
    render(<WeekStrip days={week()} onSelect={() => {}} />);
    expect(screen.getAllByRole("button")).toHaveLength(7);
    const current = document.querySelectorAll('[aria-current="date"]');
    expect(current).toHaveLength(1);
    expect(current[0].textContent).toContain("Mon");
  });

  it("selects by click, is keyboard reachable, and exposes pressed", () => {
    const onSelect = vi.fn();
    render(<WeekStrip days={week()} selectedKey="d3" onSelect={onSelect} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons[2].getAttribute("aria-pressed")).toBe("true");
    expect(buttons[1].getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(buttons[1]);
    expect(onSelect).toHaveBeenLastCalledWith("d2");
    buttons[4].focus();
    expect(document.activeElement).toBe(buttons[4]);
    expect(buttons.every((b) => b.tagName === "BUTTON" && b.tabIndex >= 0)).toBe(true);
    fireEvent.click(buttons[4]);
    expect(onSelect).toHaveBeenLastCalledWith("d5");
  });

  it("is not interactive without onSelect but still shows today", () => {
    render(<WeekStrip days={week()} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(document.querySelectorAll('[aria-current="date"]')).toHaveLength(1);
  });

  it("keeps long weekday strings inside the cell (truncates, no overflow)", () => {
    const days = week();
    days[1].weekday = "Wednesdaylongestweekdayname".repeat(3);
    render(<WeekStrip days={days} onSelect={() => {}} />);
    const el = screen.getByText(/^Wednesdaylongest/);
    expect(el.className).toContain("truncate");
    expect(el.closest("button")!.className).toContain("min-w-0");
  });

  it("handles string day labels and CJK weekdays", () => {
    render(<WeekStrip days={[{ key: "a", weekday: "月", day: "٣" }]} onSelect={() => {}} />);
    expect(screen.getByRole("button").textContent).toBe("月٣");
  });
});
