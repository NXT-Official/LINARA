// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));

import { PlansComparison } from "./components/plans-comparison";
import { CATALOG, setCatalog } from "./plan.sample";

afterEach(() => {
  cleanup();
  setCatalog(null);
});

const table = () => within(screen.getByRole("table", { name: "What each plan includes" }));
const row = (name: RegExp | string) => table().getByRole("row", { name });

describe("PlansComparison (landing page)", () => {
  it("lists Free, Pro and Premium side by side", () => {
    render(<PlansComparison />);
    const names = table()
      .getAllByRole("columnheader")
      .slice(1)
      .map((h) => h.querySelector("span")?.textContent);
    expect(names).toEqual(["Free", "Pro", "Premium"]);
  });

  it("shows marketing's prices", () => {
    render(<PlansComparison />);
    expect(screen.getByText("₱199")).toBeTruthy();
    expect(screen.getByText("₱349")).toBeTruthy();
    expect(screen.queryByText("coming soon")).toBeNull();
  });

  it("never publishes placeholder prices", () => {
    setCatalog({
      plans: CATALOG.map((p) => ({ ...p, pricePlaceholder: p.id !== "free" })),
      addons: [],
    });
    render(<PlansComparison />);
    expect(screen.queryByText(/₱[1-9]/)).toBeNull();
    expect(screen.getAllByText("coming soon")).toHaveLength(2);
    expect(screen.getByText("₱0")).toBeTruthy();
  });

  it("compares limits and features from the same catalog the app uses", () => {
    render(<PlansComparison />);
    expect(
      within(row(/^Members/))
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["1", "3", "12"]);
    expect(
      within(row(/^Photos on each task/))
        .getAllByRole("cell")
        .map((c) => c.textContent),
    ).toEqual(["", "5kept 7 days", "15kept 30 days"]);
    const pantry = within(row(/Pantry and groceries/));
    expect(
      pantry.getAllByLabelText(/Included|Not included/).map((i) => i.getAttribute("aria-label")),
    ).toEqual(["Not included", "Included", "Included"]);
  });

  it("says a member's rest, leave and record are on every plan, not a column", () => {
    render(<PlansComparison />);
    expect(table().getByText("On every plan")).toBeTruthy();
    expect(
      table().getByText(/Leave and rest days, After-hours ledger, Work record export/),
    ).toBeTruthy();
    expect(table().queryByRole("row", { name: /^Leave and rest days/ })).toBeNull();
    expect(table().queryByRole("row", { name: /^Staff pay/ })).toBeNull();
  });
});
