// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Logo, LogoMark } from "./logo";

afterEach(cleanup);

const fills = (svg: Element) => ({
  tile: svg.querySelector("rect")?.getAttribute("fill"),
  roof: svg.querySelector("polyline")?.getAttribute("stroke"),
  bar: svg.querySelectorAll("rect")[1]?.getAttribute("fill"),
});

describe("LogoMark", () => {
  it("draws the roof in apricot and the bar in cream", () => {
    render(<LogoMark />);
    const f = fills(screen.getByRole("img", { name: "Linara" }));
    expect(f.roof).toBe("var(--apricot)");
    expect(f.bar).toBe("var(--cream)");
    expect(f.tile).toContain("--header-green");
  });

  it("draws the tile in header-green-deep on the header", () => {
    render(<LogoMark onHeader />);
    expect(fills(screen.getByRole("img")).tile).toBe("var(--header-green-deep)");
  });

  it("keeps the earlier palette for the landing look", () => {
    render(<LogoMark look="landing" />);
    expect(fills(screen.getByRole("img"))).toEqual({
      tile: "var(--pine)",
      roof: "var(--terracotta)",
      bar: "var(--card)",
    });
  });
});

describe("Logo", () => {
  it("writes Linara with a capital L in the app", () => {
    const { container } = render(<Logo />);
    expect(container.textContent).toBe("Linara");
  });

  it("keeps the lowercase wordmark for the landing look", () => {
    const { container } = render(<Logo look="landing" />);
    expect(container.textContent).toBe("linara");
  });
});
