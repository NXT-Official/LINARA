// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockMatchMedia } from "@/test/match-media";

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

const original = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = original;
});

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
  it("desktop: render once, in the left column under the managers and codes, not in the members column", () => {
    mockMatchMedia(true);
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
    // Two equal columns: managers and your account on the left, members and past members right.
    const left = screen.getByText("managers block").parentElement?.parentElement;
    expect(left?.contains(side)).toBe(true);
    const right = left?.nextElementSibling;
    expect(right?.contains(screen.getByRole("heading", { name: "Members" }))).toBe(true);
    expect(right?.contains(side)).toBe(false);
    expect(right?.contains(screen.getByText("past members block"))).toBe(true);
    expect(left?.parentElement?.className).toContain("grid-cols-2");
    expect(left?.parentElement?.className).toContain("gap-x-[22px]");
  });

  it("stay last in the document, so the phone reads them after the past members", () => {
    mockMatchMedia(false);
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
