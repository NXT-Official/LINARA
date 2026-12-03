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
  it("desktop: Leave rules is a heading above its card, and the plan card is in the right column once", async () => {
    mockMatchMedia(true);
    renderSection();
    const rules = await screen.findByRole("heading", { name: "Leave rules" });
    // Heading above the card, not a title inside it.
    expect(screen.getAllByText("Leave rules")).toHaveLength(1);
    expect(rules.closest("[class*='bg-card']")).toBeNull();
    // Both headings share grid row 1, so both columns' first cards start together.
    expect(rules.closest("div.lg\\:row-start-1")).not.toBeNull();
    expect(
      screen.getByRole("heading", { name: "Leave" }).closest("div.lg\\:row-start-1"),
    ).not.toBeNull();

    expect(screen.getAllByText("plan card block")).toHaveLength(1);
    const side = screen.getByTestId("leave-side-end");
    expect(within(side).getByText("plan card block")).toBeTruthy();
    expect(side.className).toContain("lg:col-start-8");
    // Under the rules card (row 3), after the list in the document (phone order).
    expect(side.className).toContain("lg:row-start-3");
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
    expect(screen.getByTestId("leave-side-end").className).toContain("lg:col-start-8");
  });
});
