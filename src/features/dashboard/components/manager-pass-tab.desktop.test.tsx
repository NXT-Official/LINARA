// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

// The page's own grid: 12 columns on the phone layout, 1 then two tracks on desktop.
const gridOf = (el: HTMLElement) => el.closest<HTMLElement>('[class*="lg:grid-cols-1"]');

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
    expect(grid.className).toContain("xl:grid-cols-[minmax(0,1fr)_20rem]");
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

  it("an empty day is one full-width column: summary, the empty card, the spend", () => {
    mockMatchMedia(true);
    const onNewTask = vi.fn();
    renderTab({ quickUtos: undefined, onNewTask });
    const heading = screen.getByRole("heading", { name: "No members yet" });
    expect(screen.queryByRole("radio", { name: "Overview" })).toBeNull();
    expect(document.querySelector('[class*="20rem"]')).toBeNull();
    const after = (a: HTMLElement, b: HTMLElement) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(screen.getByText("No tasks yet"), heading)).toBe(true);
    expect(after(heading, palengke())).toBe(true);
    // A task can still be planned before anyone has joined.
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    expect(onNewTask).toHaveBeenCalledTimes(1);
  });

  it("a member's row says what they are on and next, and opens the whole day", () => {
    mockMatchMedia(true);
    const onEditTask = vi.fn();
    const tasks = [
      task("a", "Laundry", { status: "in_progress" }),
      task("b", "Dishes", { status: "done" }),
      task("c", "Water the plants", { time: "11:00 AM" }),
      task("d", "Fold clothes", { time: "2:00 PM" }),
      task("e", "Sweep", { time: "3:00 PM" }),
    ];
    renderTab(withDay({ active: tasks, onEditTask }));
    const row = screen.getByRole("button", { name: /Rosa.*Now:.*Laundry.*Next: Water the plants/ });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Sweep")).toBeNull();
    fireEvent.click(row);
    // All of it, with no "+N more" step, and each task still opens.
    fireEvent.click(screen.getByRole("button", { name: /Sweep/ }));
    expect(onEditTask).toHaveBeenCalledWith(expect.objectContaining({ id: "e" }));
    fireEvent.click(row);
    expect(screen.queryByText("Sweep")).toBeNull();
  });

  it("a closed row still warns about a late task", () => {
    mockMatchMedia(true);
    const late = task("a", "Laundry", { scheduledStart: "2026-10-28T01:00:00Z" });
    renderTab(withDay({ active: [late] }));
    expect(
      within(screen.getByRole("button", { name: /Rosa.*Laundry/ })).getByText("Late"),
    ).toBeTruthy();
  });

  it("a member with nothing to open is not a button; a day off says so", () => {
    mockMatchMedia(true);
    renderTab(withDay({ active: [], memberDays: { h2: { hours: null, off: "rest" } } }));
    expect(screen.queryByRole("button", { name: /Rosa|Lita/ })).toBeNull();
    expect(screen.getByText("No tasks today.")).toBeTruthy();
    expect(screen.getByText("Day off")).toBeTruthy();
  });

  it("People is a card per member; one opens at a time, in a panel of its own", () => {
    mockMatchMedia(true);
    renderTab(
      withDay({
        view: "roll",
        active: [task("a", "Laundry"), task("b", "Car wash", { helperId: "h2" })],
      }),
    );
    expect(screen.getByRole("heading", { name: "Members today" })).toBeTruthy();
    const rosaCard = screen.getByRole("button", { name: /Rosa/ });
    const litaCard = screen.getByRole("button", { name: /Lita/ });
    fireEvent.click(rosaCard);
    expect(
      within(screen.getByRole("listitem", { name: "Rosa" })).getByText("Laundry"),
    ).toBeTruthy();
    fireEvent.click(litaCard);
    expect(screen.queryByRole("listitem", { name: "Rosa" })).toBeNull();
    expect(
      within(screen.getByRole("listitem", { name: "Lita" })).getByText("Car wash"),
    ).toBeTruthy();
    expect(rosaCard.getAttribute("aria-expanded")).toBe("false");
  });

  it("Tasks counts each status, says each task's state once, and is not 'today' on another day", () => {
    mockMatchMedia(true);
    const { rerender } = renderTab(withDay({ view: "board" }));
    expect(screen.getByRole("heading", { name: "Today's tasks" })).toBeTruthy();
    expect(screen.getByText("2 tasks")).toBeTruthy();
    expect(screen.getByRole("radio", { name: /To do\s*1/ }).getAttribute("aria-checked")).toBe(
      "true",
    );
    fireEvent.click(screen.getByRole("radio", { name: /Done\s*1/ }));
    const card = screen.getByRole("button", { name: "Dishes" }).closest("article")!;
    expect(card.querySelectorAll('[data-status="done"]')).toHaveLength(1);
    rerender(tab(withDay({ view: "board", isToday: false })));
    expect(screen.queryByRole("heading", { name: "Today's tasks" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeTruthy();
  });

  it("This month: over budget is said in words; no budget offers to set one, with no bar", () => {
    mockMatchMedia(true);
    const before = grocery.current;
    try {
      grocery.current = { spent: 9000, budget: 8000, remaining: -1000, runsAvailable: true };
      const { unmount } = renderTab(withDay());
      expect(screen.getByText(/Over by/i).textContent).toContain("1,000");
      unmount();
      grocery.current = { spent: 0, budget: 0, remaining: 0, runsAvailable: true };
      renderTab(withDay());
      expect(screen.getByRole("link", { name: "Set one" })).toBeTruthy();
      expect(screen.queryByRole("progressbar", { name: "This month" })).toBeNull();
    } finally {
      grocery.current = before;
    }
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
