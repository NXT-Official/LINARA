// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  Link: ({
    to,
    search,
    children,
  }: {
    to: string;
    search?: Record<string, string>;
    children: ReactNode;
  }) => <a href={search ? `${to}?${new URLSearchParams(search)}` : to}>{children}</a>,
}));
vi.mock("@/features/pantry/pages/pantry-page", () => ({
  PantryPage: () => <p>Pantry screen</p>,
}));
vi.mock("@/components/shared/route-error", () => ({ RouteError: () => null }));
vi.mock("@/lib/mobile-app", () => ({ inMobileApp: () => false }));

import { changePlan, resetPlan } from "@/features/plan/plan.store";
import { Route } from "@/routes/_app/manager/pantry";

const Screen = (Route as unknown as { options: { component: () => ReactNode } }).options.component;

afterEach(() => {
  cleanup();
  act(() => resetPlan());
});

describe("the Pantry route on a plan without Pantry", () => {
  it("shows the lock, not the screen, and leads to the plan page", () => {
    act(() => {
      changePlan("free", "monthly", []);
    });
    render(<Screen />);
    expect(screen.queryByText("Pantry screen")).toBeNull();
    expect(screen.getByText("Pantry and groceries isn't on your plan")).toBeTruthy();
    const link = screen.getByRole("link", { name: /Upgrade to Pro|See your plan/ });
    expect(link.getAttribute("href")).toMatch(/^\/manager\/plan/);
  });

  it("shows the screen, with no h1 of its own, on a plan that includes it", () => {
    act(() => {
      changePlan("normal", "monthly", []);
    });
    render(<Screen />);
    expect(screen.getByText("Pantry screen")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.queryByText(/isn't on your plan/)).toBeNull();
  });
});
