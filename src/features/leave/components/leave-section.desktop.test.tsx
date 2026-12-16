// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";
import { UNKNOWN_HELPER } from "@/features/people/people.utils";
import { mockMatchMedia } from "@/test/match-media";

import { LeaveSection } from "./leave-section";

vi.mock("../leave.actions", () => ({
  getLeaveBalancesFn: vi.fn(async () => []),
  getLeavePolicyFn: vi.fn(async () => ({ silWaitsFirstYear: true, silDaysPerYear: 5 })),
  setLeavePolicyFn: vi.fn(async ({ data }: { data: { policy: unknown } }) => data.policy),
}));
vi.mock("@/features/tasks/task.actions", () => ({ countOpenTasksBetweenFn: vi.fn(async () => 0) }));

const original = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = original;
});

const rosa: Helper = { ...UNKNOWN_HELPER, id: "h1", name: "Rosa Dela Cruz", short: "Rosa" };

const renderSection = (over: Partial<Parameters<typeof LeaveSection>[0]> = {}) =>
  render(
    <LeaveSection
      helpers={[rosa]}
      leave={[]}
      token="token"
      todayIso="2026-10-02"
      canManage
      payDaysFor={() => 365}
      onSetPayDays={() => {}}
      onRecord={async () => true}
      onCancel={() => {}}
      sideEnd={<p>plan card block</p>}
      {...over}
    />,
  );

describe("Leave tab: right column", () => {
  it("desktop: two equal columns; Leave card left, Leave rules card then the plan card right, once", async () => {
    mockMatchMedia(true);
    renderSection();
    const rules = await screen.findByRole("heading", { name: "Leave rules" });
    expect(screen.getAllByText("Leave rules")).toHaveLength(1);
    // The heading is inside its own card now (hm-47 card style), not on the page background.
    const rulesCard = rules.closest("[class*='bg-card']");
    expect(rulesCard).not.toBeNull();
    const leaveHeading = screen.getByRole("heading", { name: "Leave" });
    const leaveCard = leaveHeading.closest("[class*='bg-card']");
    expect(leaveCard).not.toBeNull();
    expect(leaveCard).not.toBe(rulesCard);
    // Its description moved into the "?" bubble.
    expect(screen.getByRole("button", { name: "About Leave" })).toBeTruthy();
    // The member sits inside the Leave card, with no card of its own inside it.
    const name = screen.getByText("Rosa Dela Cruz");
    expect(leaveCard?.contains(name)).toBe(true);
    expect(name.closest("[class*='bg-card']")).toBe(leaveCard);

    expect(screen.getAllByText("plan card block")).toHaveLength(1);
    const side = screen.getByTestId("leave-side-end");
    expect(within(side).getByText("plan card block")).toBeTruthy();
    // Right column: rules card first, then the side block; the grid is two equal columns.
    const column = side.parentElement;
    expect(column?.contains(rulesCard)).toBe(true);
    expect(
      (rulesCard as HTMLElement).compareDocumentPosition(side) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(column?.parentElement?.className).toContain("grid-cols-2");
    expect(column?.parentElement?.className).toContain("gap-x-[22px]");
    expect(column?.contains(leaveCard)).toBe(false);
  });

  it("phone: no heading above the card; the title stays inside it, and the plan card comes last", async () => {
    mockMatchMedia(false);
    renderSection();
    await screen.findByText("Leave rules");
    expect(screen.queryByRole("heading", { name: "Leave rules" })).toBeNull();
    expect(screen.getAllByText("Leave rules")).toHaveLength(1);
    const plan = screen.getByText("plan card block");
    const name = screen.getByText("Rosa Dela Cruz");
    expect(name.compareDocumentPosition(plan) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("with no members it still shows the plan card, beside the empty message on desktop", async () => {
    mockMatchMedia(true);
    renderSection({ helpers: [] });
    await waitFor(() => expect(screen.getByText("plan card block")).toBeTruthy());
    // The empty message sits in the Leave card, the plan card is the right column.
    const side = screen.getByTestId("leave-side-end");
    const empty = document.querySelector(".border-dashed");
    expect(empty?.closest("[class*='bg-card']")?.contains(side)).toBe(false);
    expect(empty).not.toBeNull();
    expect(side.parentElement?.className).toContain("grid-cols-2");
  });
});
