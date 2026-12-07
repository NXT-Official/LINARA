// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { BudgetBar } from "./budget-bar";

afterEach(cleanup);

describe("BudgetBar", () => {
  it("shows what is left under budget", () => {
    render(<BudgetBar spent={300} budget={1000} />);
    expect(screen.getByText("₱700 left")).toBeTruthy();
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("300");
    expect(bar.getAttribute("aria-valuemax")).toBe("1000");
  });

  it("says over by, in words, and keeps the bar at full, when over budget", () => {
    render(<BudgetBar spent={1250} budget={1000} />);
    const over = screen.getByText("over by ₱250");
    expect(over.className).toContain("text-status-late-ink");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("1000");
  });

  it("zero spent is an empty bar and the whole budget left", () => {
    render(<BudgetBar spent={0} budget={500} />);
    expect(screen.getByText("₱500 left")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
  });

  it("a zero budget does not divide by zero or crash", () => {
    render(<BudgetBar spent={0} budget={0} />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
    cleanup();
    render(<BudgetBar spent={40} budget={0} />);
    expect(screen.getByText("over by ₱40")).toBeTruthy();
  });

  it("names the bar for screen readers", () => {
    render(<BudgetBar spent={1} budget={2} label="October so far" />);
    expect(screen.getByRole("progressbar", { name: "October so far" })).toBeTruthy();
  });
});
