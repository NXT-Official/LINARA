// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AlertStrip } from "./alert-strip";

afterEach(cleanup);

describe("AlertStrip", () => {
  it("exposes role status with its text", () => {
    render(<AlertStrip>Lorna is out of detergent.</AlertStrip>);
    expect(screen.getByRole("status").textContent).toContain("Lorna is out of detergent.");
  });

  it("hides the dot from assistive tech", () => {
    render(<AlertStrip>msg</AlertStrip>);
    expect(screen.getByText("!").getAttribute("aria-hidden")).toBe("true");
  });

  it("renders very long unbroken text", () => {
    const long = "a".repeat(5000);
    render(<AlertStrip>{long}</AlertStrip>);
    expect(screen.getByText(long)).toBeTruthy();
  });

  it("renders unicode content", () => {
    render(<AlertStrip>洗剤がありません 🧴 مرحبا</AlertStrip>);
    expect(screen.getByRole("status").textContent).toContain("洗剤がありません 🧴 مرحبا");
  });

  it("renders empty without crashing, still a status", () => {
    render(<AlertStrip />);
    expect(screen.getByRole("status")).toBeTruthy();
  });

  it("uses rose colours for the rose tone", () => {
    render(<AlertStrip tone="rose">err</AlertStrip>);
    expect(screen.getByRole("status").className).toContain("bg-rose-chip");
    expect(screen.getByText("!").className).toContain("bg-rose-ink");
  });
});
