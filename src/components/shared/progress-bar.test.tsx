// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ProgressBar } from "./progress-bar";

afterEach(cleanup);

const fill = () => document.querySelector("[data-fill]") as HTMLElement;

describe("ProgressBar", () => {
  const cases: [number, number, string][] = [
    [-5, 100, "scaleX(0)"],
    [0, 100, "scaleX(0)"],
    [50, 100, "scaleX(0.5)"],
    [100, 100, "scaleX(1)"],
    [150, 100, "scaleX(1)"],
    [NaN, 100, "scaleX(0)"],
    [5, 0, "scaleX(0)"],
    [5, -3, "scaleX(0)"],
    [5, NaN, "scaleX(0)"],
    [Infinity, 100, "scaleX(0)"],
  ];
  for (const [value, max, expected] of cases) {
    it(`value ${value} of max ${max} fills ${expected}`, () => {
      render(<ProgressBar value={value} max={max} label="Spent" />);
      expect(fill().style.transform).toBe(expected);
    });
  }

  it("exposes ARIA values, clamped", () => {
    render(<ProgressBar value={150} max={100} label="Spent" />);
    const p = screen.getByRole("progressbar", { name: "Spent" });
    expect(p.getAttribute("aria-valuemin")).toBe("0");
    expect(p.getAttribute("aria-valuemax")).toBe("100");
    expect(p.getAttribute("aria-valuenow")).toBe("100");
  });

  it("never emits NaN into the DOM for a bad max", () => {
    render(<ProgressBar value={NaN} max={NaN} label="x" />);
    const p = screen.getByRole("progressbar");
    expect(p.outerHTML).not.toContain("NaN");
  });

  it("animates with transform, not width", () => {
    render(<ProgressBar value={3} max={8} label="x" tone="green" />);
    expect(fill().style.width).toBe("");
    expect(fill().className).toContain("origin-left");
    expect(fill().className).toContain("motion-reduce:transition-none");
  });
});
