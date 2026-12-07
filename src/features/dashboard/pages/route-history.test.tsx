// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({
  navigate: vi.fn(),
  search: {} as Record<string, unknown>,
  onTab: null as null | ((tab: string) => void),
  onUnknown: null as null | (() => void),
}));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({
    options,
    fullPath: "/x",
    useSearch: () => nav.search,
    useNavigate: () => nav.navigate,
  }),
  useNavigate: () => nav.navigate,
}));
vi.mock("@/components/shared/route-error", () => ({ RouteError: () => null }));
vi.mock("@/features/people/pages/people-page", () => ({
  PeoplePage: (p: { onTabChange: (t: string) => void }) => {
    nav.onTab = p.onTabChange;
    return null;
  },
}));
vi.mock("@/features/dashboard/pages/manager-schedule-page", () => ({
  SCHEDULE_TABS: [{ key: "plan" }, { key: "events" }, { key: "shifts" }, { key: "routines" }],
  ManagerSchedulePage: (p: { onTabChange: (t: string) => void }) => {
    nav.onTab = p.onTabChange;
    return null;
  },
}));
vi.mock("@/features/dashboard/pages/manager-money-page", () => ({
  ManagerMoneyPage: (p: { onUnknownMember?: () => void }) => {
    nav.onUnknown = p.onUnknownMember ?? null;
    return null;
  },
}));

import { Route as Money } from "@/routes/_app/manager/money";
import { Route as People } from "@/routes/_app/manager/people";
import { Route as Schedule } from "@/routes/_app/manager/schedule";

type WithComponent = { options: { component: () => ReactNode } };
const mount = (route: unknown) => {
  const Screen = (route as WithComponent).options.component;
  render(<Screen />);
};

afterEach(() => {
  cleanup();
  nav.navigate.mockReset();
  nav.search = {};
  nav.onTab = null;
  nav.onUnknown = null;
});

describe.each([
  ["People", People, "stations", "members"],
  ["Schedule", Schedule, "events", "plan"],
])("%s sub-tabs", (_name, route, tab, home) => {
  it("push a history entry on each change, so Back returns to the previous tab", () => {
    mount(route);
    nav.onTab!(tab);
    nav.onTab!(home);
    expect(nav.navigate).toHaveBeenCalledTimes(2);
    for (const call of nav.navigate.mock.calls) {
      expect(call[0].replace).toBeUndefined();
    }
    expect(nav.navigate.mock.calls[0]![0].search).toEqual({ tab });
    expect(nav.navigate.mock.calls[1]![0].search).toEqual({ tab: undefined });
  });
});

describe("Money deep link with an unknown member id", () => {
  it("replaces the URL with the list, not a new history entry", () => {
    nav.search = { helper: "made-up" };
    mount(Money);
    nav.onUnknown!();
    expect(nav.navigate).toHaveBeenCalledTimes(1);
    expect(nav.navigate).toHaveBeenCalledWith({ search: {}, replace: true });
  });
});
