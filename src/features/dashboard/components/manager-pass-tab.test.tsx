// @vitest-environment jsdom
import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
  useNavigate: () => vi.fn(),
}));
// Task cards show a grocery chip that needs the grocery provider; not under test here.
vi.mock("@/features/groceries/components/palengke-chip", () => ({ PalengkeChip: () => null }));
// The Supabase client is the network boundary; nothing here reaches it.
vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));
vi.mock("@/features/dashboard/app-store-context", async (orig) => ({
  ...(await orig<typeof import("@/features/dashboard/app-store-context")>()),
  useAppStores: () => ({
    teams: { available: false, locked: false, teams: [], labels: [], labelIdsByHelper: new Map() },
    session: { adminType: "primary", households: [] },
  }),
}));

import type { Helper } from "@/features/people/people.types";
import type { Task } from "@/features/tasks/task.types";

import { ManagerPassTab, type ManagerPassTabProps } from "./manager-pass-tab";

afterEach(() => {
  cleanup();
  window.localStorage.clear();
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
    shownDate: new Date(2026, 9, 29),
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

describe("a household with no members yet", () => {
  it("leads with one next step: invite a member", () => {
    render(<ManagerPassTab {...props()} />);
    expect(screen.getByText("No members yet")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Invite a member" }).getAttribute("href")).toBe(
      "/manager/people",
    );
  });

  it("shows no availability chip for a helper who doesn't exist", () => {
    render(<ManagerPassTab {...props()} />);
    expect(screen.queryByText(/your helper/)).toBeNull();
  });

  it("a remote admin isn't sent to invite (they can't)", () => {
    render(<ManagerPassTab {...props({ isRemote: true })} />);
    expect(screen.getByText("No members yet")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Invite a member" })).toBeNull();
  });

  it("never uses an em dash in what it says", () => {
    const { container } = render(<ManagerPassTab {...props()} />);
    expect(container.textContent).not.toMatch(/—/);
  });
});

describe("with a helper", () => {
  const rosa: Helper = {
    id: "h1",
    name: "Rosa Santos",
    short: "Rosa",
    initials: "RS",
    station: "Yaya",
    shift: "7:00-16:00",
    restDay: "Sun",
    monthlyRate: 8000,
    paydayInterval: "monthly",
    phone: "",
    defaultResolution: null,
    effectiveResolution: "rest",
    teamId: null,
  } as Helper;

  it("no invite prompt", () => {
    render(<ManagerPassTab {...props({ helpers: [rosa], activeHelpers: [rosa] })} />);
    expect(screen.queryByText("No members yet")).toBeNull();
  });
});

describe("the summary card", () => {
  const task = (id: string, status: Task["status"], title = `Task ${id}`): Task =>
    ({ id, title, time: "9:00 AM", helperId: null, station: "Yaya", status }) as Task;
  const bar = () => screen.getByRole("progressbar", { name: "Tasks done today" });

  it("says how many tasks are done, with the same numbers in the ring", () => {
    const active = [task("a", "done"), task("b", "done"), task("c", "todo"), task("d", "todo")];
    render(<ManagerPassTab {...props({ active })} />);
    expect(screen.getByText("2 of 4 tasks done")).toBeTruthy();
    expect(bar().getAttribute("aria-valuenow")).toBe("2");
    expect(bar().getAttribute("aria-valuemax")).toBe("4");
    expect(bar().textContent).toBe("2/4");
  });

  it("one task is singular", () => {
    render(<ManagerPassTab {...props({ active: [task("a", "done")] })} />);
    expect(screen.getByText("1 of 1 task done")).toBeTruthy();
  });

  it("an empty day says so and does not divide by zero", () => {
    render(<ManagerPassTab {...props()} />);
    expect(screen.getByText("No tasks today")).toBeTruthy();
    expect(bar().getAttribute("aria-valuenow")).toBe("0");
    expect(screen.getByText("Nothing is waiting on you")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("blocked tasks count as not done", () => {
    render(<ManagerPassTab {...props({ active: [task("a", "blocked"), task("b", "done")] })} />);
    expect(screen.getByText("1 of 2 tasks done")).toBeTruthy();
  });

  it("puts the most important thing in the one strip and keeps the rest one tap away", () => {
    const blocked = [task("a", "blocked", "Laundry")];
    blocked[0].blockReason = "Out of detergent";
    const pastDue = [task("b", "todo", "Water the plants")];
    render(<ManagerPassTab {...props({ active: blocked, blocked, pastDue })} />);
    expect(screen.getByText("2 waiting on you")).toBeTruthy();
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByRole("status").textContent).toContain(
      "Laundry is on hold: Out of detergent",
    );
    expect(screen.queryByText("Water the plants")).toBeNull();

    const more = screen.getByRole("button", { name: "+1 more" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(more);
    const hide = screen.getByRole("button", { name: "Hide details" });
    expect(hide.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Water the plants")).toBeTruthy();
    fireEvent.click(hide);
    expect(screen.queryByText("Water the plants")).toBeNull();
  });

  it("a single thing waiting still opens its actions", () => {
    const blocked = [task("a", "blocked", "Laundry")];
    render(<ManagerPassTab {...props({ active: blocked, blocked })} />);
    expect(screen.getByText("1 waiting on you")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Laundry is on hold.");
    fireEvent.click(screen.getByRole("button", { name: "See details" }));
    expect(screen.getByRole("button", { name: "Reschedule" })).toBeTruthy();
  });

  it("a very long CJK task name stays in the strip and the page does not throw", () => {
    const name = "洗衣服和打扫厨房".repeat(30);
    const blocked = [task("a", "blocked", name)];
    render(<ManagerPassTab {...props({ active: blocked, blocked })} />);
    expect(screen.getByRole("status").textContent).toContain(name);
  });
});

describe("the Routines card", () => {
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
  const card = () => screen.getByText("Routines").closest(".shadow-soft") as HTMLElement;

  it("opens on flat rows by default, in time order, and tapping a row opens that task", () => {
    const onEditTask = vi.fn();
    const a = task("a", "Laundry", { time: "9:00 AM" });
    const b = task("b", "Breakfast", { time: "7:00 AM", status: "done" });
    render(
      <ManagerPassTab
        {...props({
          view: undefined,
          active: [a, b],
          helpers: [rosa],
          activeHelpers: [rosa],
          onEditTask,
        })}
      />,
    );
    const rows = within(card()).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["7:00 AMBreakfastDone", "9:00 AMLaundryTo do"]);
    fireEvent.click(within(card()).getByRole("button", { name: /Laundry/ }));
    expect(onEditTask).toHaveBeenCalledTimes(1);
    expect(onEditTask).toHaveBeenCalledWith(a);
    // One member: no avatars or names on the rows.
    expect(within(card()).queryByText("Rosa")).toBeNull();
  });

  it("names whose task it is when the household has several members", () => {
    render(
      <ManagerPassTab
        {...props({
          view: undefined,
          active: [task("a", "Laundry"), task("b", "Mop", { helperId: "h2", time: "10:00 AM" })],
          helpers: [rosa, lita],
          activeHelpers: [rosa, lita],
        })}
      />,
    );
    expect(within(card()).getByText("Lita")).toBeTruthy();
    expect(within(card()).getByText("Rosa")).toBeTruthy();
  });

  it("an empty day with members draws no rows and does not throw", () => {
    render(
      <ManagerPassTab {...props({ view: undefined, helpers: [rosa], activeHelpers: [rosa] })} />,
    );
    expect(within(card()).queryAllByRole("listitem")).toHaveLength(0);
    expect(within(card()).getByText("No tasks today.")).toBeTruthy();
  });

  it("a remote manager sees the rows but cannot open them", () => {
    render(
      <ManagerPassTab
        {...props({
          view: undefined,
          isRemote: true,
          active: [task("a", "Laundry")],
          helpers: [rosa],
          activeHelpers: [rosa],
        })}
      />,
    );
    expect(within(card()).getAllByRole("listitem")).toHaveLength(1);
    expect(within(card()).queryByRole("button", { name: /Laundry/ })).toBeNull();
  });

  it("a household with no members yet still shows its tasks and the invite step", () => {
    render(
      <ManagerPassTab
        {...props({ view: undefined, active: [task("a", "Laundry", { helperId: null })] })}
      />,
    );
    expect(within(card()).getAllByRole("listitem")).toHaveLength(1);
    expect(screen.getByText("No members yet")).toBeTruthy();
  });

  it("flat rows stay one tap away from the other layouts, and back, even from a ?view= link", () => {
    const onViewChange = vi.fn();
    render(
      <ManagerPassTab
        {...props({
          view: "line",
          active: [task("a", "Laundry")],
          helpers: [rosa],
          activeHelpers: [rosa],
          onViewChange,
        })}
      />,
    );
    expect(within(card()).queryAllByRole("listitem")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(within(card()).getAllByRole("listitem")).toHaveLength(1);
    expect(onViewChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "The Board" }));
    expect(onViewChange).toHaveBeenCalledWith("board");
    expect(within(card()).queryAllByRole("listitem")).toHaveLength(0);
  });

  it.each(["line", "roll", "board"] as const)(
    "the %s layout draws no card inside the Routines card",
    (view) => {
      render(
        <ManagerPassTab
          {...props({
            view,
            active: [task("a", "Laundry"), task("b", "Mop", { helperId: "h2", time: "10:00 AM" })],
            upcoming: [task("c", "Later", { helperId: "h1", time: "1:00 PM" })],
            helpers: [rosa, lita],
            activeHelpers: [rosa, lita],
          })}
        />,
      );
      expect(card().querySelectorAll(".shadow-soft, .rounded-card")).toHaveLength(0);
    },
  );
});
