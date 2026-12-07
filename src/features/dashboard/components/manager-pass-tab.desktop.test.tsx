// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mockMatchMedia } from "@/test/match-media";

const navigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
  useNavigate: () => navigate,
}));
// Task cards show a grocery chip that needs the grocery provider; not under test here.
vi.mock("@/features/groceries/components/palengke-chip", () => ({ PalengkeChip: () => null }));
// The grocery provider reads the network; the Palengke card needs only its month figures.
const grocery = vi.hoisted(() => ({
  current: { spent: 4250, budget: 8000, remaining: 3750, runsAvailable: true },
}));
vi.mock("@/features/groceries/grocery-context", () => ({ useGrocery: () => grocery.current }));
// The Supabase client is the network boundary; nothing here reaches it.
vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));
vi.mock("@/features/dashboard/app-store-context", async (orig) => ({
  ...(await orig<typeof import("@/features/dashboard/app-store-context")>()),
  useAppStores: () => ({
    teams: { available: false, locked: false, teams: [], labels: [], labelIdsByHelper: new Map() },
    session: { adminType: "primary", households: [] },
  }),
}));

import { ScreenHeaderProvider, useScreenHeaderState } from "@/components/shared/screen-header";
import type { Helper } from "@/features/people/people.types";
import type { Task } from "@/features/tasks/task.types";

import { ManagerPassTab, type ManagerPassTabProps } from "./manager-pass-tab";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  navigate.mockClear();
});

const noop = () => {};
function props(change: Partial<ManagerPassTabProps> = {}): ManagerPassTabProps {
  return {
    active: [],
    upcoming: [],
    suggestions: [],
    blocked: [],
    pastDue: [],
    nowTs: Date.parse("2026-10-29T01:00:00Z"),
    pendingVales: [],
    flaggedInvites: [],
    owedPay: [],
    disputedPayments: [],
    notices: [],
    pendingLeave: [],
    helpers: [],
    activeHelpers: [],
    shownDate: new Date(2026, 9, 26),
    isToday: true,
    dayLoading: false,
    onShiftDay: noop,
    onToday: noop,
    boardClosed: false,
    rosaStatus: { kind: "off" } as unknown as ManagerPassTabProps["rosaStatus"],
    helperName: "your helper",
    authorName: "Test Aira",
    isRemote: false,
    canEndDay: true,
    onEndDay: noop,
    onReopenDay: noop,
    onReschedule: noop,
    onEditTask: noop,
    onCancelTask: noop,
    onDecideVale: noop,
    onResolveFlag: noop,
    onApproveSuggestion: noop,
    onDismissSuggestion: noop,
    onNewTask: noop,
    quickUtos: <div>Quick utos box</div>,
    view: "line",
    onViewChange: noop,
    ...change,
  };
}

/** The header slot the top bar provides; without it the header pieces draw nothing. */
function Slot({ children }: { children: ReactNode }) {
  const { setSlot } = useScreenHeaderState();
  return (
    <>
      <div ref={setSlot} data-testid="header-slot" />
      {children}
    </>
  );
}
const tab = (change: Partial<ManagerPassTabProps> = {}) => (
  <ScreenHeaderProvider>
    <Slot>
      <ManagerPassTab {...props(change)} />
    </Slot>
  </ScreenHeaderProvider>
);
const renderTab = (change: Partial<ManagerPassTabProps> = {}) => render(tab(change));

const rosa = {
  id: "h1",
  name: "Rosa Santos",
  short: "Rosa",
  initials: "RS",
  station: "Yaya",
  shift: "7:00-16:00",
  teamId: null,
} as Helper;
const lita = { ...rosa, id: "h2", name: "Lita Cruz", short: "Lita", initials: "LC" } as Helper;
const task = (id: string, title: string, over: Partial<Task> = {}): Task =>
  ({
    id,
    title,
    time: "9:00 AM",
    helperId: "h1",
    station: "Yaya",
    status: "todo",
    ...over,
  }) as Task;

const gridOf = (el: HTMLElement) => el.closest<HTMLElement>('[class*="lg:grid-cols-"]');

describe("Today at desktop width", () => {
  const withDay = (over: Partial<ManagerPassTabProps> = {}) => ({
    activeHelpers: [rosa, lita],
    helpers: [rosa, lita],
    active: [task("a", "Laundry"), task("b", "Dishes", { status: "done" })],
    ...over,
  });
  const progress = () => screen.getByText("1 of 2 done");
  const overview = () => screen.getByRole("radio", { name: "Overview" });
  const quick = () => screen.getByText("Quick utos box");
  const palengke = () => screen.getByRole("link", { name: "Palengke" });

  it("puts progress and the day in the wide column, quick request and Palengke in the 320px one", () => {
    mockMatchMedia(true);
    renderTab(withDay());
    // The two columns share one grid whose second track is 20rem (320px).
    const grid = gridOf(quick().parentElement!)!;
    expect(grid.className).toContain("lg:grid-cols-[minmax(0,1fr)_20rem]");
    expect(grid.className).not.toContain("lg:grid-cols-12");
    expect(grid.children).toHaveLength(2);
    const [main, side] = Array.from(grid.children) as HTMLElement[];
    expect(side.contains(quick())).toBe(true);
    // Main: the summary, End day, the view switch and the member cards.
    expect(main.contains(screen.getByRole("button", { name: "End day" }))).toBe(true);
    expect(main.contains(overview())).toBe(true);
    expect(main.contains(screen.getAllByText(/Rosa/)[0])).toBe(true);
    expect(main.contains(quick())).toBe(false);
    expect(main.contains(palengke())).toBe(false);
    // Side: Quick request, then Palengke, and nothing of the day.
    expect(side.contains(palengke())).toBe(true);
    expect(
      quick().compareDocumentPosition(palengke()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(side.contains(overview())).toBe(false);
    expect(side.contains(progress())).toBe(false);
  });

  it("keeps the alert and its opened list under the progress card, in the wide column", () => {
    mockMatchMedia(true);
    renderTab(withDay({ blocked: [task("b", "Laundry", { status: "blocked" })] }));
    const main = gridOf(quick().parentElement!)!.children[0] as HTMLElement;
    const alert = screen.getByRole("button", { name: /see details/i });
    expect(main.contains(alert)).toBe(true);
    expect(alert.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(alert);
    expect(alert.getAttribute("aria-expanded")).toBe("true");
    const list = document.getElementById(alert.getAttribute("aria-controls")!)!;
    expect(main.contains(list)).toBe(true);
    expect(
      list.compareDocumentPosition(overview()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(quick().parentElement!.contains(list)).toBe(false);
  });

  it("reads left column then right column for the keyboard", () => {
    mockMatchMedia(true);
    renderTab(withDay());
    const follows = (a: HTMLElement, b: HTMLElement) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByRole("button", { name: "End day" }), overview())).toBe(true);
    expect(follows(overview(), quick())).toBe(true);
  });

  it("still switches Overview, People and Tasks in the wide column", () => {
    mockMatchMedia(true);
    const onViewChange = vi.fn();
    renderTab(withDay({ onViewChange }));
    fireEvent.click(screen.getByRole("radio", { name: "People" }));
    expect(onViewChange).toHaveBeenCalledWith("roll");
  });

  it("shows the full-width empty state above both columns when there is nothing to show", () => {
    mockMatchMedia(true);
    renderTab({ quickUtos: undefined });
    const heading = screen.getByRole("heading", { name: "No members yet" });
    expect(screen.queryByRole("radio", { name: "Overview" })).toBeNull();
    const grid = gridOf(screen.getByRole("button", { name: "New task" }))!;
    expect(grid.contains(heading)).toBe(false);
  });

  it("follows the window: phone order below lg, the two columns from lg, nothing lost either way", () => {
    const media = mockMatchMedia(false);
    renderTab(withDay({ view: "roll" }));
    // Phone: the one stack, Quick request before the view switch (as drawn).
    expect(
      quick().compareDocumentPosition(overview()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(gridOf(quick().parentElement!)!.className).not.toContain("20rem");
    media.set(true);
    expect(
      overview().compareDocumentPosition(quick()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(gridOf(quick().parentElement!)!.className).toContain("20rem");
    expect(overview().getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("radio", { name: "People" }).getAttribute("aria-checked")).toBe("true");
    media.set(false);
    expect(
      quick().compareDocumentPosition(overview()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByRole("radio", { name: "People" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getAllByText("Quick utos box")).toHaveLength(1);
    expect(screen.getAllByRole("link", { name: "Palengke" })).toHaveLength(1);
  });

  it("renders every action once at desktop width (no doubled cards)", () => {
    mockMatchMedia(true);
    renderTab(withDay());
    expect(screen.getAllByRole("button", { name: "End day" })).toHaveLength(1);
    expect(screen.getAllByText("Quick utos box")).toHaveLength(1);
    expect(screen.getAllByRole("radiogroup")).toHaveLength(1);
  });
});
