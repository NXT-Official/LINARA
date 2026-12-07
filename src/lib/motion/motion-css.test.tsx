// @vitest-environment jsdom
import fs from "node:fs";
import path from "node:path";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CheckMark } from "@/components/shared/check-mark";
import { ListRow } from "@/components/shared/list-row";
import { Ticker } from "@/components/shared/ticker";

import { SPRINGS, linearEasing } from "../../../scripts/spring-curve.mjs";

const css = fs.readFileSync(path.resolve(__dirname, "../../styles.css"), "utf8");
const flat = css.replace(/\s+/g, " ");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The `linear(...)` value pasted for a token, whitespace removed. */
function pasted(token: string): string {
  const head = `--spring-${token}: `;
  const start = flat.indexOf(`${head}linear(`);
  if (start < 0) throw new Error(`no linear() for ${token}`);
  const end = flat.indexOf(")", start);
  return flat.slice(start + head.length, end + 1).replace(/\s+/g, "");
}

describe("spring curves", () => {
  it.each(Object.keys(SPRINGS))(
    "styles.css holds exactly what the generator makes for %s",
    (name) => {
      const spring = SPRINGS[name as keyof typeof SPRINGS];
      expect(pasted(name)).toBe(linearEasing(spring).replace(/\s+/g, ""));
    },
  );

  it("declares a cubic-bezier fallback first and swaps the springs in only with linear() support", () => {
    const supports = flat.indexOf("@supports (transition-timing-function: linear(0, 1))");
    expect(supports).toBeGreaterThan(-1);
    for (const name of ["snappy", "standard", "sheet"]) {
      const fallback = flat.indexOf(`--spring-${name}: cubic-bezier(`);
      expect(fallback).toBeGreaterThan(-1);
      expect(fallback).toBeLessThan(supports);
    }
    // Exposed to Tailwind as ease-spring*.
    expect(flat).toContain("--ease-spring: var(--spring-snappy)");
    expect(flat).toContain("--ease-spring-sheet: var(--spring-sheet)");
  });
});

describe("press feedback", () => {
  it("shrinks enabled buttons, links and .press on :active, never disabled ones, never the landing page", () => {
    expect(flat).toMatch(
      /:where\(button:not\(:disabled\), a\[href\], \.press\):not\( \.landing \*, \[aria-disabled="true"\], \[data-disabled\] \):active \{ transform: scale\(var\(--press-scale\)\);/,
    );
    expect(flat).toContain("--press-scale: 0.97;");
  });

  it("rows press less (press-row)", () => {
    expect(flat).toMatch(/@utility press-row \{ --press-scale: 0\.985; \}/);
    render(<ListRow title="Rice" onClick={() => {}} />);
    expect(screen.getByRole("button").className).toContain("press-row");
  });
});

describe("reduced motion", () => {
  const block = flat.slice(flat.lastIndexOf("@media (prefers-reduced-motion: reduce)"));

  it("has one block that stops presses, indicators, sheets and page slides", () => {
    expect(flat.match(/@media \(prefers-reduced-motion: reduce\)/g)).toHaveLength(1);
    expect(block).toContain("--press-scale: 1;");
    expect(block).toMatch(/\.slide-indicator,[^{]*\{ transition: none; \}/);
    expect(block).toMatch(/\.m-sheet\[data-motion\] \{ transform: none;/);
    expect(block).toMatch(/--vt-old-x: 0px; --vt-new-x: 0px;/);
  });

  it("never touches the click shield (it must last its full 0.5s)", () => {
    expect(block).not.toContain("pointer-shield");
    expect(block).not.toMatch(/\* \{[^}]*animation/);
  });
});

describe("Ticker", () => {
  it("always shows the latest value after rapid changes; old copies are hidden from screen readers", () => {
    const { rerender, container } = render(<Ticker value={3} />);
    for (const v of [4, 5, 6, 5, 4, 7]) rerender(<Ticker value={v} />);
    const shown = Array.from(container.querySelectorAll("span span")).filter(
      (s) => s.getAttribute("aria-hidden") !== "true",
    );
    expect(shown.map((s) => s.textContent)).toEqual(["7"]);
    // Without an animation engine the leaving copy is dropped at once.
    expect(container.textContent).toBe("7");
  });

  it("does not animate on first paint, and ticks on each change", () => {
    const { rerender, container } = render(<Ticker value={0} />);
    expect(container.querySelector(".ticker-in")).toBeNull();
    rerender(<Ticker value={1} />);
    expect(container.querySelector(".ticker-in")?.textContent).toBe("1");
    expect(
      (container.firstElementChild as HTMLElement).style.getPropertyValue("--ticker-dir"),
    ).toBe("1");
    rerender(<Ticker value={0} />);
    expect(
      (container.firstElementChild as HTMLElement).style.getPropertyValue("--ticker-dir"),
    ).toBe("-1");
  });
});

describe("CheckMark (task and routine tick)", () => {
  it("fills and draws the tick when done turns on, and reverses when it turns off", () => {
    const { rerender, container } = render(<CheckMark done={false} />);
    const fill = () => container.querySelector<HTMLElement>(".task-mark-fill")!;
    const tick = () => container.querySelector<SVGPathElement>(".task-mark-tick")!;
    expect(fill().style.opacity).toBe("0");
    expect(tick().style.strokeDashoffset).toBe("1");
    rerender(<CheckMark done />);
    expect(fill().style.opacity).toBe("1");
    expect(fill().style.transform).toBe("scale(1)");
    expect(tick().style.strokeDashoffset).toBe("0");
    rerender(<CheckMark done={false} />);
    expect(tick().style.strokeDashoffset).toBe("1");
    // The same elements throughout, so the CSS transitions run (and reverse) instead of remounting.
    expect(container.querySelectorAll(".task-mark-tick")).toHaveLength(1);
  });
});

describe("Ticker while its leaving copy animates", () => {
  it("keeps the old value only as a hidden copy, and drops it when its animation ends", () => {
    vi.spyOn(window, "getComputedStyle").mockReturnValue({
      animationName: "ticker-out",
      display: "inline",
    } as CSSStyleDeclaration);
    const { rerender, container } = render(<Ticker value={4} />);
    rerender(<Ticker value={5} />);
    rerender(<Ticker value={6} />);
    const leaving = container.querySelectorAll(".ticker-out");
    expect(leaving).toHaveLength(1);
    expect(leaving[0].textContent).toBe("5");
    expect(leaving[0].getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".ticker-in")?.textContent).toBe("6");
    fireEvent.animationEnd(leaving[0]);
    expect(container.querySelector(".ticker-out")).toBeNull();
    expect(container.textContent).toBe("6");
  });
});
