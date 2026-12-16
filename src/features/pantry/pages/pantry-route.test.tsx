// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({
  navigate: vi.fn(),
  search: {} as Record<string, unknown>,
  inApp: false,
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    fullPath: "/_app/manager/pantry",
    useSearch: () => nav.search,
  }),
  useNavigate: () => nav.navigate,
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
vi.mock("@/features/pantry/pages/pantry-page", () => {
  return {
    PANTRY_TABS: ["pantry", "grocery"],
    PantryPage: (p: {
      tab: string;
      view: string;
      onTabChange: (t: string) => void;
      onViewChange: (v: string) => void;
    }) => (
      <div>
        <p>
          Pantry screen {p.tab} {p.view}
        </p>
        <button onClick={() => p.onTabChange("grocery")}>to grocery</button>
        <button onClick={() => p.onTabChange("pantry")}>to pantry</button>
        <button onClick={() => p.onViewChange("history")}>to history</button>
        <button onClick={() => p.onViewChange("needed")}>to needed</button>
      </div>
    ),
  };
});
vi.mock("@/components/shared/route-error", () => ({ RouteError: () => null }));
vi.mock("@/lib/mobile-app", () => ({ inMobileApp: () => nav.inApp }));

import { changePlan, resetPlan } from "@/features/plan/plan.store";
import { Route } from "@/routes/_app/manager/pantry";

const options = (
  Route as unknown as {
    options: {
      component: () => ReactNode;
      validateSearch: (s: Record<string, unknown>) => { tab?: string; view?: string };
    };
  }
).options;
const Screen = options.component;

afterEach(() => {
  cleanup();
  nav.navigate.mockReset();
  nav.search = {};
  nav.inApp = false;
  act(() => resetPlan());
});

describe("the Pantry route on a plan without Pantry", () => {
  it("shows the lock (hm-31), not the screen, with the three lines and a button to the plan page", () => {
    act(() => {
      changePlan("free", "monthly", []);
    });
    render(<Screen />);
    expect(screen.queryByText(/Pantry screen/)).toBeNull();
    expect(screen.getByRole("heading", { name: "Pantry and groceries" })).toBeTruthy();
    expect(screen.getByText("Track household inventory")).toBeTruthy();
    expect(screen.getByText("Grocery list is updated automatically")).toBeTruthy();
    expect(screen.getByText("Market runs, receipts and budget")).toBeTruthy();
    expect(screen.getByText(/Available on the/).textContent).toBe(
      "Available on the Pro and Premium plans.",
    );
    const link = screen.getByRole("link", { name: /See upgrade plans|See your plan/ });
    expect(link.getAttribute("href")).toMatch(/^\/manager\/plan/);
  });

  it("offers no upgrade inside the mobile app, only the plan page", () => {
    nav.inApp = true;
    act(() => {
      changePlan("free", "monthly", []);
    });
    render(<Screen />);
    expect(screen.queryByRole("link", { name: "See upgrade plans" })).toBeNull();
    expect(screen.getByRole("link", { name: "See your plan" }).getAttribute("href")).toBe(
      "/manager/plan",
    );
  });
});

describe("the Pantry route on a plan that includes it", () => {
  it("shows the screen, with no h1 of its own", () => {
    act(() => {
      changePlan("normal", "monthly", []);
    });
    render(<Screen />);
    expect(screen.getByText("Pantry screen pantry needed")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.queryByText(/isn't on your plan/)).toBeNull();
  });

  it("reads the tab and the grocery part from the search params", () => {
    act(() => {
      changePlan("normal", "monthly", []);
    });
    nav.search = { tab: "grocery", view: "runs" };
    render(<Screen />);
    expect(screen.getByText("Pantry screen grocery runs")).toBeTruthy();
  });

  it("switching tabs, and opening History, go through the URL (so Back works)", () => {
    act(() => {
      changePlan("normal", "monthly", []);
    });
    render(<Screen />);
    fireEvent.click(screen.getByText("to grocery"));
    expect(nav.navigate).toHaveBeenLastCalledWith({ search: { tab: "grocery" } });
    fireEvent.click(screen.getByText("to pantry"));
    expect(nav.navigate).toHaveBeenLastCalledWith({ search: { tab: undefined } });
    fireEvent.click(screen.getByText("to history"));
    expect(nav.navigate).toHaveBeenLastCalledWith({
      search: { tab: "grocery", view: "history" },
    });
    fireEvent.click(screen.getByText("to needed"));
    expect(nav.navigate).toHaveBeenLastCalledWith({ search: { tab: "grocery", view: undefined } });
    // Navigation is not "replace": each change is a history entry.
    for (const [arg] of nav.navigate.mock.calls) expect(arg).not.toHaveProperty("replace");
  });
});

describe("the Pantry route's search params", () => {
  it("keeps the two tabs and four grocery parts, and drops anything else", () => {
    expect(options.validateSearch({ tab: "grocery", view: "history" })).toEqual({
      tab: "grocery",
      view: "history",
    });
    expect(options.validateSearch({ tab: "grocery", view: "needed" })).toEqual({
      tab: "grocery",
      view: undefined,
    });
    expect(options.validateSearch({ tab: "pantry" })).toEqual({
      tab: undefined,
      view: undefined,
    });
    expect(options.validateSearch({ tab: "<script>", view: 7 })).toEqual({
      tab: undefined,
      view: undefined,
    });
    expect(options.validateSearch({ tab: ["grocery"], view: "runs" })).toEqual({
      tab: undefined,
      view: undefined,
    });
  });

  it("a part of the grocery list means nothing on the Pantry tab", () => {
    expect(options.validateSearch({ view: "runs" })).toEqual({
      tab: undefined,
      view: undefined,
    });
  });
});
