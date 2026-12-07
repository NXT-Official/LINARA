// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PeopleSection } from "./people-section";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({
    teams: { available: false, teamById: new Map(), labelsOf: () => [] },
    sharing: { householdsOf: () => [], family: [] },
    stations: { names: ["Cook"], available: false },
  }),
}));
vi.mock("@/features/teams/hooks/use-staff-scope", () => ({
  useStaffScope: () => ({ show: false, apply: <T,>(x: T) => x }),
}));
vi.mock("@/features/plan/hooks/use-can-add", () => ({ useCanAdd: () => ({ ok: true }) }));
vi.mock("@/features/plan/components/plan-gate", () => ({ LimitNotice: () => null }));

afterEach(cleanup);

const base = {
  canInvite: true,
  onInvite: vi.fn(),
  onCancelInvite: vi.fn(),
  onUpdateWage: vi.fn(),
  payPeriods: { byHelper: {} } as never,
  onSetPantryRole: vi.fn(),
  helpers: [],
  activeHelpers: [],
  token: "t",
  onEndEmployment: vi.fn(),
  invites: [],
};

const follows = (a: Node, b: Node) =>
  !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("Members: the plan card and your account", () => {
  it("render once, in the right column container (grid column 8, under the managers), not under the list", () => {
    render(
      <PeopleSection
        {...base}
        aside={<p>managers block</p>}
        footer={<p>past members block</p>}
        sideEnd={<p>plan card block</p>}
      />,
    );
    expect(screen.getAllByText("plan card block")).toHaveLength(1);
    const side = screen.getByTestId("people-side-end");
    expect(side.contains(screen.getByText("plan card block"))).toBe(true);
    // Same right-hand column as the managers, and not inside the members (left) column.
    expect(side.className).toContain("lg:col-start-8");
    expect(screen.getByText("managers block").parentElement?.className).toContain("lg:col-start-8");
    const leftColumn = screen
      .getByRole("heading", { name: "Members" })
      .closest("div.lg\\:col-start-1");
    expect(leftColumn?.contains(side)).toBe(false);
  });

  it("stay last in the document, so the phone reads them after the past members", () => {
    render(
      <PeopleSection
        {...base}
        aside={<p>managers block</p>}
        footer={<p>past members block</p>}
        sideEnd={<p>plan card block</p>}
      />,
    );
    const plan = screen.getByText("plan card block");
    expect(follows(screen.getByText("managers block"), plan)).toBe(true);
    expect(follows(screen.getByText("past members block"), plan)).toBe(true);
  });

  it("leave no empty cell when there is nothing to place", () => {
    render(<PeopleSection {...base} aside={<p>managers block</p>} />);
    expect(screen.queryByTestId("people-side-end")).toBeNull();
  });
});
