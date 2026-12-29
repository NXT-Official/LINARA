// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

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
/** The rows inside one member's Overview card. */
const rowsOf = (name: string) =>
  within(screen.getByText(name).closest("section") as HTMLElement).queryAllByRole("listitem");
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

describe("a household with no members yet", () => {
  it("leads with one next step: invite a member", () => {
    renderTab({ quickUtos: undefined });
    expect(screen.getByRole("heading", { name: "No members yet" })).toBeTruthy();
    expect(screen.getByText("Invite your first member.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Invite a member" }).getAttribute("href")).toBe(
      "/manager/people",
    );
  });

  it("says who was invited instead of asking for a first member again", () => {
    renderTab({ openInvites: 2 });
    expect(screen.getByRole("heading", { name: "No one has joined yet" })).toBeTruthy();
    expect(screen.getByText("2 invites are waiting to be accepted.")).toBeTruthy();
    expect(screen.queryByText("Invite your first member.")).toBeNull();
    expect(screen.getByRole("link", { name: "See invites" }).getAttribute("href")).toBe(
      "/manager/people",
    );
  });

  it("says so when every invite has expired, and counts only open ones otherwise", () => {
    const { unmount } = renderTab({ openInvites: 0, expiredInvites: 1 });
    expect(screen.getByText("The invite you sent has expired.")).toBeTruthy();
    unmount();
    renderTab({ openInvites: 1, expiredInvites: 3 });
    expect(screen.getByText("1 invite is waiting to be accepted.")).toBeTruthy();
    expect(screen.queryByText(/expired/)).toBeNull();
  });

  it("the small prompt under the tasks says the same, and a remote admin gets no link", () => {
    renderTab({
      isRemote: true,
      expiredInvites: 2,
      active: [task("a", "Laundry", { helperId: null })],
    });
    expect(screen.getByText("No one has joined yet")).toBeTruthy();
    expect(screen.getByText("The invites you sent have expired.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "See invites" })).toBeNull();
  });

  it("shows no availability chip for a helper who doesn't exist", () => {
    renderTab();
    expect(screen.queryByText(/your helper/)).toBeNull();
  });

  it("a remote admin isn't sent to invite (they can't)", () => {
    renderTab({ isRemote: true });
    expect(screen.getByRole("heading", { name: "No members yet" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Invite a member" })).toBeNull();
  });

  it("never uses an em dash in what it says", () => {
    const { container } = renderTab();
    expect(container.textContent).not.toMatch(/—/);
  });

  it("with nobody to send to, New task stands alone and still opens the modal", () => {
    const onNewTask = vi.fn();
    renderTab({ quickUtos: undefined, onNewTask });
    expect(screen.queryByText("Quick utos box")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New task" }));
    expect(onNewTask).toHaveBeenCalledTimes(1);
  });

  it("with no tasks either, the full empty state shows in every view", () => {
    for (const view of ["line", "roll", "board"] as const) {
      const { unmount } = renderTab({ view });
      expect(screen.getByRole("heading", { name: "No members yet" })).toBeTruthy();
      unmount();
    }
  });

  it("with tasks but nobody accepted, the tasks come first and a small invite prompt follows", () => {
    for (const view of ["line", "roll", "board"] as const) {
      const { unmount } = renderTab({
        view,
        active: [task("a", "Laundry", { helperId: null })],
      });
      // No full empty state (a heading); a small prompt after the tasks instead.
      expect(screen.queryByRole("heading", { name: "No members yet" })).toBeNull();
      const laundry = screen.getByText("Laundry");
      const prompt = screen.getByText("Invite your first member.");
      expect(
        laundry.compareDocumentPosition(prompt) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(screen.getByRole("link", { name: "Invite a member" }).getAttribute("href")).toBe(
        "/manager/people",
      );
      unmount();
    }
  });

  it("Tasks view: the filter pills come before the invite prompt", () => {
    renderTab({ view: "board", active: [task("a", "Laundry", { helperId: null })] });
    const pills = screen.getByRole("group", { name: "Task status" });
    const prompt = screen.getByText("Invite your first member.");
    expect(pills.compareDocumentPosition(prompt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a remote admin gets the prompt text without an invite link", () => {
    renderTab({ isRemote: true, active: [task("a", "Laundry", { helperId: null })] });
    expect(screen.getByText("Invite your first member.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Invite a member" })).toBeNull();
  });

  it("an unassigned task in Tasks view shows a dashed Unassigned pill, not text in the meta line", () => {
    renderTab({ view: "board", active: [task("a", "Laundry", { helperId: null })] });
    expect(screen.getAllByText("Unassigned")).toHaveLength(1);
    expect(screen.getByText("Unassigned").className).toMatch(/border-dashed/);
  });
});

describe("Palengke and Payroll due", () => {
  it("shows Palengke with the real month figures, full width, linking to the Grocery list tab", () => {
    renderTab({ activeHelpers: [rosa], helpers: [rosa] });
    expect(screen.getByText("₱4,250")).toBeTruthy();
    expect(screen.getByText("of ₱8,000 budget")).toBeTruthy();
    expect(screen.queryByText("Payroll due")).toBeNull();
    expect(screen.getByRole("link", { name: "Palengke" }).getAttribute("href")).toBe(
      "/manager/pantry",
    );
  });
});

describe("the header", () => {
  it("puts the date, the day arrows and Plan ahead in the header slot", () => {
    const onShiftDay = vi.fn();
    renderTab({ onShiftDay });
    const slot = within(screen.getByTestId("header-slot"));
    expect(slot.getByText("Today")).toBeTruthy();
    expect(slot.getByRole("heading", { name: "Mon, Oct 26" })).toBeTruthy();
    fireEvent.click(slot.getByRole("button", { name: "Next day" }));
    fireEvent.click(slot.getByRole("button", { name: "Previous day" }));
    expect(onShiftDay).toHaveBeenNthCalledWith(1, 1);
    expect(onShiftDay).toHaveBeenNthCalledWith(2, -1);
    fireEvent.click(slot.getByRole("button", { name: "Plan ahead" }));
    expect(navigate).toHaveBeenCalledWith({ to: "/manager/schedule" });
  });

  it("has no Day card of its own any more", () => {
    renderTab();
    expect(within(document.body).getAllByRole("button", { name: "Next day" })).toHaveLength(1);
  });

  it("on another day the label names it and Back to today stays", () => {
    const onToday = vi.fn();
    renderTab({ isToday: false, onToday, shownDate: new Date(2026, 9, 29) });
    const slot = within(screen.getByTestId("header-slot"));
    expect(slot.queryByText("Today")).toBeNull();
    expect(slot.getByText("Thursday, October 29")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to today" }));
    expect(onToday).toHaveBeenCalledTimes(1);
  });

  it("draws nothing in the header when there is no slot, and does not throw", () => {
    render(<ManagerPassTab {...props()} />);
    expect(screen.queryByRole("heading", { name: "Mon, Oct 26" })).toBeNull();
  });
});

describe("the summary card", () => {
  const t = (id: string, status: Task["status"], title = `Task ${id}`): Task =>
    task(id, title, { helperId: null, status });
  const bar = () => screen.getByRole("progressbar", { name: "Tasks done today" });

  it("says how many tasks are done, with the same numbers in the ring and the two counts", () => {
    const active = [
      t("a", "done"),
      t("b", "done"),
      t("c", "todo"),
      t("d", "todo"),
      t("e", "in_progress"),
    ];
    renderTab({ active });
    expect(screen.getByText("2 of 5 done")).toBeTruthy();
    expect(bar().getAttribute("aria-valuenow")).toBe("2");
    expect(bar().getAttribute("aria-valuemax")).toBe("5");
    expect(bar().textContent).toBe("2/5");
    expect(screen.getByText("1 in progress")).toBeTruthy();
    expect(screen.getByText("2 to do")).toBeTruthy();
    expect(screen.queryByText(/on hold/)).toBeNull();
  });

  it("an empty day says so and does not divide by zero", () => {
    renderTab();
    expect(screen.getByText("No tasks yet")).toBeTruthy();
    expect(screen.getByText("0 in progress")).toBeTruthy();
    expect(screen.getByText("0 to do")).toBeTruthy();
    expect(bar().getAttribute("aria-valuenow")).toBe("0");
    expect(bar().textContent).toBe("0/0");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("blocked tasks are not done and are counted on hold, not to do", () => {
    renderTab({ active: [t("a", "blocked"), t("b", "done")] });
    expect(screen.getByText("1 of 2 done")).toBeTruthy();
    expect(screen.getByText("1 on hold")).toBeTruthy();
    expect(screen.getByText("0 to do")).toBeTruthy();
  });

  it("End day asks first, and Reopen shows once the day is ended", () => {
    const onEndDay = vi.fn();
    const onReopenDay = vi.fn();
    const a = renderTab({ onEndDay, onReopenDay });
    fireEvent.click(screen.getByRole("button", { name: "End day" }));
    expect(onEndDay).toHaveBeenCalledTimes(1);
    expect(onReopenDay).not.toHaveBeenCalled();
    a.unmount();
    renderTab({ onEndDay, onReopenDay, boardClosed: true });
    expect(screen.queryByRole("button", { name: "End day" })).toBeNull();
    expect(screen.getByText("Day ended")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Reopen today" }));
    expect(onReopenDay).toHaveBeenCalledTimes(1);
  });

  it("End day is for managers who can end it, and only on today", () => {
    const a = renderTab({ canEndDay: false });
    expect(screen.queryByRole("button", { name: "End day" })).toBeNull();
    a.unmount();
    renderTab({ isToday: false });
    expect(screen.queryByRole("button", { name: "End day" })).toBeNull();
  });

  it("the alert row names the member, the reason and what is on hold, and opens the list", () => {
    const blocked = [t("a", "blocked", "Laundry")];
    blocked[0].helperId = "h1";
    blocked[0].blockReason = "Out of detergent";
    const pastDue = [task("b", "Water the plants")];
    renderTab({
      active: blocked,
      blocked,
      pastDue,
      helpers: [rosa],
      activeHelpers: [rosa],
    });
    expect(screen.getAllByRole("status")).toHaveLength(1);
    const alert = screen.getByRole("status");
    expect(alert.textContent).toContain("Rosa needs you:");
    expect(alert.textContent).toContain("Out of detergent");
    expect(alert.textContent).toContain("Laundry is on hold");
    expect(within(alert).getByText("+1 more")).toBeTruthy();
    expect(screen.queryByText("Water the plants", { selector: "p, h4, button" })).toBeNull();

    const row = within(alert).getByRole("button");
    expect(row.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByText("Water the plants").length).toBeGreaterThan(0);
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("false");
  });

  it("a stuck task nobody owns reads as one plain sentence", () => {
    const blocked = [t("a", "blocked", "Laundry")];
    renderTab({ active: blocked, blocked });
    const alert = screen.getByRole("status");
    expect(alert.textContent).toContain("Laundry is on hold.");
    expect(alert.textContent).not.toContain("needs you:");
    fireEvent.click(within(alert).getByRole("button"));
    expect(screen.getByRole("button", { name: "Reschedule" })).toBeTruthy();
  });

  it("a very long CJK task name stays in the alert and the page does not throw", () => {
    const name = "洗衣服和打扫厨房".repeat(30);
    const blocked = [t("a", "blocked", name)];
    renderTab({ active: blocked, blocked });
    expect(screen.getByRole("status").textContent).toContain(name);
  });
});

describe("quick request", () => {
  it("sits under the summary with New task, and Today has no Routines card or List option", () => {
    renderTab({ helpers: [rosa], activeHelpers: [rosa] });
    expect(screen.getByText("Quick utos box")).toBeTruthy();
    expect(screen.queryByText("Routines")).toBeNull();
    expect(screen.queryByRole("button", { name: "List" })).toBeNull();
  });
});

describe("the view switch", () => {
  const group = () => screen.getByRole("radiogroup", { name: "Today layout" });
  const two = {
    active: [task("a", "Laundry"), task("b", "Mop", { helperId: "h2", time: "10:00 AM" })],
    helpers: [rosa, lita],
    activeHelpers: [rosa, lita],
  };

  it("offers Overview, People and Tasks, and nothing else", () => {
    renderTab(two);
    expect(
      within(group())
        .getAllByRole("radio")
        .map((b) => b.textContent),
    ).toEqual(["Overview", "People", "Tasks"]);
  });

  it("opens on Overview for everyone, with no ?view= and nothing saved", () => {
    renderTab({ ...two, view: undefined });
    expect(
      within(group()).getByRole("radio", { name: "Overview" }).getAttribute("aria-checked"),
    ).toBe("true");
    expect(screen.getByText("Rosa:")).toBeTruthy();
  });

  it.each([
    ["line", "Overview"],
    ["roll", "People"],
    ["board", "Tasks"],
  ] as const)("?view=%s selects %s", (view, name) => {
    renderTab({ ...two, view });
    expect(within(group()).getByRole("radio", { name }).getAttribute("aria-checked")).toBe("true");
  });

  it("a choice is saved on the device, reported, and used when the URL says nothing", () => {
    const onViewChange = vi.fn();
    const a = renderTab({ ...two, view: undefined, onViewChange });
    fireEvent.click(within(group()).getByRole("radio", { name: "Tasks" }));
    expect(onViewChange).toHaveBeenCalledWith("board");
    expect(window.localStorage.getItem("linara.passLayout")).toBe("board");
    a.unmount();
    renderTab({ ...two, view: undefined });
    expect(within(group()).getByRole("radio", { name: "Tasks" }).getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("an old saved flat-list choice, or junk, falls back to Overview", () => {
    for (const saved of ["flat", "nonsense", ""]) {
      window.localStorage.setItem("linara.passLayout", saved);
      const { unmount } = renderTab({ ...two, view: undefined });
      expect(
        within(group()).getByRole("radio", { name: "Overview" }).getAttribute("aria-checked"),
      ).toBe("true");
      unmount();
    }
  });

  it("the URL beats the saved choice", () => {
    window.localStorage.setItem("linara.passLayout", "board");
    renderTab({ ...two, view: "roll" });
    expect(
      within(group()).getByRole("radio", { name: "People" }).getAttribute("aria-checked"),
    ).toBe("true");
  });
});

describe("Overview", () => {
  it("is a card per member with their shift, progress and tasks; tapping a task opens it", () => {
    const onEditTask = vi.fn();
    const a = task("a", "Laundry", { time: "9:00 AM" });
    const b = task("b", "Breakfast", { time: "7:00 AM", status: "done" });
    renderTab({
      active: [a, b],
      helpers: [rosa],
      activeHelpers: [rosa],
      memberDays: { h1: { hours: "7 AM – 3 PM", off: null } },
      onEditTask,
    });
    expect(screen.getByText("Rosa:")).toBeTruthy();
    expect(screen.getByText("Yaya")).toBeTruthy();
    expect(screen.getByText("7 AM – 3 PM")).toBeTruthy();
    expect(screen.getAllByText("1/2")).toHaveLength(2);
    const items = rowsOf("Rosa:");
    expect(items.map((li) => li.textContent)).toEqual([
      "7:00 AMDoneBreakfast",
      "9:00 AMTo doLaundry",
    ]);
    fireEvent.click(screen.getByRole("button", { name: /Laundry/ }));
    expect(onEditTask).toHaveBeenCalledWith(a);
  });

  it("shows three tasks and a +N more that opens the rest, then Show less", () => {
    const tasks = [1, 2, 3, 4, 5].map((n) => task(`t${n}`, `Task ${n}`, { time: `${n}:00 PM` }));
    renderTab({ active: tasks, helpers: [rosa], activeHelpers: [rosa] });
    expect(rowsOf("Rosa:")).toHaveLength(3);
    const more = screen.getByRole("button", { name: "+2 more" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    expect(rowsOf("Rosa:")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Show less" }));
    expect(rowsOf("Rosa:")).toHaveLength(3);
  });

  it("exactly three tasks has no +N more", () => {
    const tasks = [1, 2, 3].map((n) => task(`t${n}`, `Task ${n}`, { time: `${n}:00 PM` }));
    renderTab({ active: tasks, helpers: [rosa], activeHelpers: [rosa] });
    expect(screen.queryByRole("button", { name: /more/ })).toBeNull();
  });

  it("an in-progress task carries the In progress chip", () => {
    renderTab({
      active: [task("a", "Laundry", { status: "in_progress" })],
      helpers: [rosa],
      activeHelpers: [rosa],
    });
    expect(screen.getByRole("button", { name: /Laundry/ }).textContent).toContain("In progress");
  });

  it("a member on a rest day with nothing planned is one Resting row with a Day off chip", () => {
    renderTab({
      helpers: [rosa],
      activeHelpers: [rosa],
      memberDays: { h1: { hours: "7 AM – 3 PM", off: "rest" } },
    });
    expect(screen.getByText("Resting")).toBeTruthy();
    expect(screen.getByText("Day off")).toBeTruthy();
    expect(screen.queryByText("7 AM – 3 PM")).toBeNull();
    expect(screen.queryByText("No tasks today.")).toBeNull();
  });

  it("a member on leave who still has a task keeps the full card, so nothing is hidden", () => {
    renderTab({
      active: [task("a", "Laundry")],
      helpers: [rosa],
      activeHelpers: [rosa],
      memberDays: { h1: { hours: null, off: "leave" } },
    });
    expect(screen.queryByText("Resting")).toBeNull();
    expect(screen.getByRole("button", { name: /Laundry/ })).toBeTruthy();
  });

  it("a member with an empty day says so and does not throw", () => {
    renderTab({ helpers: [rosa], activeHelpers: [rosa] });
    expect(screen.getByText("No tasks today.")).toBeTruthy();
    expect(rowsOf("Rosa:")).toHaveLength(0);
  });

  it("a remote manager sees the rows but cannot open them", () => {
    renderTab({
      isRemote: true,
      active: [task("a", "Laundry")],
      helpers: [rosa],
      activeHelpers: [rosa],
    });
    expect(rowsOf("Rosa:")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Laundry/ })).toBeNull();
  });

  it("names every member, with long and CJK names kept whole", () => {
    const long = { ...lita, short: "李小龙".repeat(20) } as Helper;
    renderTab({ helpers: [rosa, long], activeHelpers: [rosa, long] });
    expect(screen.getByText("Rosa:")).toBeTruthy();
    expect(screen.getByText(`${long.short}:`)).toBeTruthy();
  });
});

describe("People", () => {
  const base = { view: "roll" as const, helpers: [rosa, lita], activeHelpers: [rosa, lita] };

  it("says what each member is on: In progress, Next, or Rest day", () => {
    renderTab({
      ...base,
      active: [
        task("a", "Laundry", { status: "in_progress", time: "9:00 AM" }),
        task("b", "Pick-up", { helperId: "h2", time: "3:30 PM" }),
      ],
      memberDays: { h1: { hours: null, off: null }, h2: { hours: null, off: null } },
    });
    expect(screen.getByText("In progress:")).toBeTruthy();
    expect(screen.getByText("Laundry")).toBeTruthy();
    expect(screen.getByText("Next:")).toBeTruthy();
    expect(screen.getByText(/Pick-up, 3:30 PM/)).toBeTruthy();
  });

  it("a rest day with no tasks reads Rest day, leave reads On leave", () => {
    renderTab({
      ...base,
      memberDays: {
        h1: { hours: null, off: "rest" },
        h2: { hours: null, off: "leave" },
      },
    });
    expect(screen.getByText("Rest day")).toBeTruthy();
    expect(screen.getByText("On leave")).toBeTruthy();
  });

  it("everything done reads All done; a late task reads Needs you first", () => {
    const a = renderTab({
      ...base,
      active: [task("a", "Laundry", { status: "done" })],
    });
    expect(screen.getByText("All done")).toBeTruthy();
    a.unmount();
    renderTab({ ...base, active: [task("b", "Mop", { helperId: "h2", status: "blocked" })] });
    expect(screen.getByText("Needs you:")).toBeTruthy();
    expect(screen.getByText("Mop")).toBeTruthy();
  });

  it("a row opens that member's tasks, a second tap closes them", () => {
    const onEditTask = vi.fn();
    const a = task("a", "Laundry");
    renderTab({ ...base, active: [a], onEditTask });
    const row = screen.getByRole("button", { name: /Rosa:/ });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: /Laundry\s*$|9:00 AM.*Laundry/ }));
    expect(onEditTask).toHaveBeenCalledWith(a);
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("Tasks", () => {
  const base = { view: "board" as const, helpers: [rosa, lita], activeHelpers: [rosa, lita] };
  const pills = () => screen.getByRole("group", { name: "Task status" });

  it("filters by To do, In progress and Done with their counts", () => {
    renderTab({
      ...base,
      active: [
        task("a", "Water the plants", { time: "11:00 AM" }),
        task("b", "Fold clothes", { time: "2:00 PM" }),
        task("c", "Laundry", { status: "in_progress", time: "9:00 AM" }),
        task("d", "Breakfast", { status: "done", time: "7:00 AM" }),
      ],
    });
    const names = within(pills())
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toEqual(["To do 2", "In progress 1", "Done 1"]);
    expect(screen.getByText("Water the plants")).toBeTruthy();
    expect(screen.queryByText("Laundry")).toBeNull();
    fireEvent.click(within(pills()).getByRole("button", { name: /In progress/ }));
    expect(screen.getByText("Laundry")).toBeTruthy();
    expect(screen.queryByText("Water the plants")).toBeNull();
  });

  it("an On hold pill appears only when something is on hold, and lists it", () => {
    const a = renderTab({ ...base, active: [task("a", "Laundry")] });
    expect(within(pills()).queryByRole("button", { name: /On hold/ })).toBeNull();
    a.unmount();
    renderTab({ ...base, active: [task("a", "Laundry", { status: "blocked" })] });
    fireEvent.click(within(pills()).getByRole("button", { name: /On hold/ }));
    expect(screen.getByText("Laundry")).toBeTruthy();
  });

  it("each task is a card with its time and member, and tapping it opens the task", () => {
    const onEditTask = vi.fn();
    const a = task("a", "Water the plants", { time: "11:00 AM" });
    renderTab({ ...base, active: [a], onEditTask });
    expect(screen.getByText(/11:00 AM\s+Rosa/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Water the plants" }));
    expect(onEditTask).toHaveBeenCalledWith(a);
  });

  it("a remote manager cannot open a task card", () => {
    renderTab({ ...base, isRemote: true, active: [task("a", "Water the plants")] });
    expect(screen.queryByRole("button", { name: "Water the plants" })).toBeNull();
  });

  it("an empty day says nothing is left", () => {
    renderTab({ ...base });
    expect(screen.getByText("Nothing left for today.")).toBeTruthy();
  });
});

describe("one level of card in each view", () => {
  it.each(["line", "roll", "board"] as const)("the %s view has no card inside a card", (view) => {
    const { container } = renderTab({
      view,
      active: [task("a", "Laundry"), task("b", "Mop", { helperId: "h2", time: "10:00 AM" })],
      upcoming: [task("c", "Later", { time: "1:00 PM" })],
      helpers: [rosa, lita],
      activeHelpers: [rosa, lita],
    });
    const nested = Array.from(container.querySelectorAll(".shadow-soft")).filter((el) =>
      el.parentElement?.closest(".shadow-soft"),
    );
    expect(nested).toHaveLength(0);
  });
});

describe("Today while loading, and its entrance (owner's review 2026-12-02)", () => {
  const summaryCard = () =>
    screen.getByRole("button", { name: /End day/ }).closest(".rounded-card") as HTMLElement;
  const at = (id: string, status: Task["status"]) => task(id, `Task ${id}`, { status });

  it("a cold load is a skeleton: no spinner, no 'Loading…' on screen, no 0-then-N counts", () => {
    const { container } = renderTab({ dayLoading: true });
    expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
    expect(container.querySelector(".animate-spin")).toBeNull();
    expect(screen.queryByText(/in progress/)).toBeNull();
    expect(screen.queryByText(/to do/)).toBeNull();
    expect(screen.queryByText(/0\/0/)).toBeNull();
    // The real blocks (and their controls) are not drawn under the skeleton.
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("button", { name: /End day/ })).toBeNull();
  });

  it("with the day already read, the summary rises on the first frame, once", () => {
    renderTab({ dayLoading: false });
    const card = summaryCard();
    expect(card.getAttribute("data-rise")).toBe("a");
    expect(card.hasAttribute("data-fade")).toBe(false);
  });

  it("a background re-read landing (new tasks, same day) replays nothing", () => {
    const { rerender } = renderTab({ dayLoading: false });
    const before = summaryCard().getAttribute("data-rise");
    rerender(tab({ dayLoading: false, active: [at("1", "todo"), at("2", "done")] }));
    rerender(tab({ dayLoading: false, active: [at("1", "done"), at("2", "done")] }));
    expect(summaryCard().getAttribute("data-rise")).toBe(before);
    expect(summaryCard().hasAttribute("data-fade")).toBe(false);
  });

  it("after a skeleton the content fades in where it stood, with no rise (no second movement)", () => {
    const { rerender } = renderTab({ dayLoading: true });
    rerender(tab({ dayLoading: false }));
    const card = summaryCard();
    expect(card.getAttribute("data-fade")).toBe("a");
    expect(card.hasAttribute("data-rise")).toBe(false);
    expect(card.style.getPropertyValue("--motion-shift")).toBe("0px");
    // And it does not play again when the same day is re-read.
    rerender(tab({ dayLoading: false, active: [at("1", "todo")] }));
    expect(summaryCard().getAttribute("data-fade")).toBe("a");
  });

  it("moving to another day already read rises again; to one not read, waits, then fades", () => {
    const { rerender } = renderTab({ dayLoading: false });
    rerender(tab({ dayLoading: false, isToday: false, shownDate: new Date(2026, 9, 27) }));
    expect(
      (
        screen
          .getByRole("button", { name: /Back to today/i })
          .closest(".rounded-card") as HTMLElement
      ).getAttribute("data-rise"),
    ).toBe("b");
    rerender(tab({ dayLoading: true, isToday: false, shownDate: new Date(2026, 9, 28) }));
    rerender(tab({ dayLoading: false, isToday: false, shownDate: new Date(2026, 9, 28) }));
    const card = screen
      .getByRole("button", { name: /Back to today/i })
      .closest(".rounded-card") as HTMLElement;
    expect(card.hasAttribute("data-rise")).toBe(false);
    expect(card.getAttribute("data-fade")).toBe("a");
  });

  it("another day still loading shows bars for its numbers, never zeros", () => {
    const { container } = renderTab({
      dayLoading: true,
      isToday: false,
      shownDate: new Date(2026, 9, 28),
    });
    expect(screen.queryByText(/in progress/)).toBeNull();
    expect(screen.queryByText(/0\/0/)).toBeNull();
    expect(container.querySelectorAll("[data-skeleton-bar]").length).toBeGreaterThan(0);
    expect(container.querySelector(".animate-spin")).toBeNull();
  });
});
