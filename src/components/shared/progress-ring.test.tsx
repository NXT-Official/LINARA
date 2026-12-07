// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ProgressRing } from "./progress-ring";

afterEach(cleanup);

/** Fraction of the circle drawn, read from the DOM. */
function drawn() {
  const arc = document.querySelector("[data-arc]")!;
  const c = Number(arc.getAttribute("stroke-dasharray"));
  const off = Number(arc.getAttribute("stroke-dashoffset"));
  return (c - off) / c;
}

describe("ProgressRing", () => {
  const cases: [number, number, number][] = [
    [-5, 8, 0],
    [0, 8, 0],
    [3, 8, 0.375],
    [8, 8, 1],
    [20, 8, 1],
    [NaN, 8, 0],
    [3, 0, 0],
    [3, NaN, 0],
  ];
  for (const [v, m, expected] of cases) {
    it(`value ${v} of max ${m} draws ${expected}`, () => {
      render(<ProgressRing value={v} max={m} label="Tasks" />);
      expect(drawn()).toBeCloseTo(expected, 5);
      expect(document.body.innerHTML).not.toContain("NaN");
    });
  }

  it("shows children and exposes ARIA", () => {
    render(
      <ProgressRing value={3} max={8} label="Tasks done">
        3/8
      </ProgressRing>,
    );
    const p = screen.getByRole("progressbar", { name: "Tasks done" });
    expect(p.textContent).toBe("3/8");
    expect(p.getAttribute("aria-valuenow")).toBe("3");
    expect(p.getAttribute("aria-valuemax")).toBe("8");
  });

  it("starts at 12 o'clock", () => {
    render(<ProgressRing value={1} max={2} label="x" />);
    expect(document.querySelector("[data-arc]")!.getAttribute("transform")).toMatch(
      /^rotate\(-90 /,
    );
  });

  it("scales stroke with size", () => {
    render(<ProgressRing value={1} max={2} label="x" size={112} />);
    const arc = document.querySelector("[data-arc]")!;
    expect(Number(arc.getAttribute("stroke-width"))).toBeCloseTo(12, 5);
    expect(screen.getByRole("progressbar").style.width).toBe("112px");
  });

  it("defaults to 56px with a 6px stroke", () => {
    render(<ProgressRing value={1} max={2} label="x" />);
    expect(Number(document.querySelector("[data-arc]")!.getAttribute("stroke-width"))).toBe(6);
    expect(screen.getByRole("progressbar").style.width).toBe("56px");
  });
});
