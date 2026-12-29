// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const board = vi.hoisted(() => ({
  cancelTask: vi.fn(),
  restoreTask: vi.fn(),
  editTask: vi.fn(),
  stopRepeating: vi.fn(),
}));
let adminType = "primary";
let dayRolloverPending = false;

vi.mock("@/features/tasks/components/edit-task-modal", () => ({
  EditTaskModal: (props: {
    onCancelTask?: () => void;
    onRestore?: () => void;
    onClose: () => void;
  }) => (
    <div role="dialog">
      {props.onCancelTask && <button onClick={props.onCancelTask}>Cancel task</button>}
      {props.onRestore && <button onClick={props.onRestore}>Restore task</button>}
      <button onClick={props.onClose}>Close</button>
    </div>
  ),
}));
vi.mock("@/features/tasks/components/new-task-modal", () => ({ NewTaskModal: () => null }));
vi.mock("@/features/availability/components/availability-gate", () => ({
  AvailabilityGate: () => null,
}));
vi.mock("@/features/availability/hooks/use-send-gate", () => ({
  useSendGate: () => ({ intent: null, addTask: vi.fn(), cancel: vi.fn(), resolve: vi.fn() }),
}));
vi.mock("@/features/availability/availability.utils", () => ({
  manualFromRow: () => undefined,
  statusFor: () => ({ status: "on_shift" }),
}));
vi.mock("@/features/leave/hooks/use-open-task-counts", () => ({ useOpenTaskCounts: () => ({}) }));
vi.mock("@/features/tasks/hooks/use-planner-tasks", () => ({
  usePlannerTasks: () => ({ tasks: [] }),
}));
vi.mock("@/features/plan/components/over-limit-banner", () => ({ OverLimitBanner: () => null }));
vi.mock("@/features/utos/components/quick-utos-launcher", () => ({
  QuickUtosLauncher: () => null,
}));
vi.mock("../components/end-day-modal", () => ({ EndDayModal: () => null }));
vi.mock("../components/stale-day", () => ({ StaleDayNotice: () => null }));
vi.mock("../components/manager-pass-tab", () => ({
  NewTaskButton: () => null,
  ManagerPassTab: (props: {
    onEditTask: (t: unknown) => void;
    dayLoading?: boolean;
    openInvites?: number;
    expiredInvites?: number;
  }) => (
    <>
      <output data-testid="invites">{`${props.openInvites} open, ${props.expiredInvites} expired`}</output>
      <output data-testid="day-loading">{String(props.dayLoading)}</output>
      <button
        onClick={() =>
          props.onEditTask({
            id: "task-1",
            title: "Mop",
            status: "todo",
            helperId: "h1",
            routineId: null,
          })
        }
      >
        open task
      </button>
    </>
  ),
}));

const NOW = new Date(2026, 11, 2, 10, 0, 0).getTime();
let invites: { id: string; status: string; expiresAt?: string | null; flags: [] }[] = [];
vi.mock("../app-store-context", () => ({
  useAppStores: () => ({
    session: { token: "t", adminType, currentAdmin: { name: "Aira" }, userId: "u" },
    board: { tasks: [], simDate: new Date(NOW), boardClosed: false, setClosed: vi.fn(), ...board },
    schedules: { scheduleFor: () => undefined },
    vales: { vales: [] },
    payslips: { payslips: [] },
    payPeriods: { byHelper: {}, missed: () => [] },
    invites: { invites },
    availability: { status: "on_shift" },
    helper: null,
    helpers: [],
    activeHelpers: [],
    staffProfiles: [],
    utos: { send: vi.fn() },
    utosRecipientId: null,
    timeOff: { list: [], leave: [] },
    setUtosRecipientId: vi.fn(),
    clock: { nowTs: NOW },
    staleBoardToday: null,
    catchUpToToday: vi.fn(),
    dayRolloverPending,
  }),
}));

import { ManagerPassPage } from "./manager-pass-page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  delete (board as Record<string, unknown>).loaded;
  delete (board as Record<string, unknown>).boardDateKnown;
  adminType = "primary";
  dayRolloverPending = false;
  invites = [];
});

describe("Today > the day while the board date is unknown", () => {
  const loading = () => screen.getByTestId("day-loading").textContent;

  it("is loading until the stored board date is read, even with the tasks in", () => {
    Object.assign(board, { loaded: true, boardDateKnown: false });
    render(<ManagerPassPage view={undefined} onViewChange={() => {}} />);
    expect(loading()).toBe("true");
  });

  it("is settled once tasks and board date are both in", () => {
    Object.assign(board, { loaded: true, boardDateKnown: true });
    render(<ManagerPassPage view={undefined} onViewChange={() => {}} />);
    expect(loading()).toBe("false");
  });

  // Found on the dev link, 3 December: the first load of the day printed
  // yesterday ("Wed, Dec 2") for about 1.5 s, then jumped to today.
  it("stays loading while the board is about to move from the stored day to today", () => {
    Object.assign(board, { loaded: true, boardDateKnown: true });
    dayRolloverPending = true;
    render(<ManagerPassPage view={undefined} onViewChange={() => {}} />);
    expect(loading()).toBe("true");
  });
});

describe("Today > members invited but not in yet", () => {
  it("counts open and expired invites by the clock, and only ones nobody has accepted", () => {
    const at = (ms: number) => new Date(NOW + ms).toISOString();
    invites = [
      { id: "1", status: "pending", expiresAt: at(1), flags: [] },
      { id: "2", status: "pending", expiresAt: null, flags: [] },
      { id: "3", status: "pending", expiresAt: "not a date", flags: [] },
      { id: "4", status: "pending", expiresAt: at(0), flags: [] },
      { id: "5", status: "active", expiresAt: at(-9e8), flags: [] },
      { id: "6", status: "ended", expiresAt: at(-9e8), flags: [] },
    ];
    render(<ManagerPassPage view={undefined} onViewChange={() => {}} />);
    expect(screen.getByTestId("invites").textContent).toBe("3 open, 1 expired");
  });
});

describe("Today > edit task dialog", () => {
  it("offers Cancel task, as Schedule's dialog does, and cancels that task once", () => {
    render(<ManagerPassPage view={undefined} onViewChange={() => {}} />);
    fireEvent.click(screen.getByText("open task"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel task" }));
    expect(board.cancelTask).toHaveBeenCalledTimes(1);
    expect(board.cancelTask).toHaveBeenCalledWith("task-1");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers Restore for a cancelled task the same way", () => {
    render(<ManagerPassPage view={undefined} onViewChange={() => {}} />);
    fireEvent.click(screen.getByText("open task"));
    fireEvent.click(screen.getByRole("button", { name: "Restore task" }));
    expect(board.restoreTask).toHaveBeenCalledWith("task-1");
  });

  it("is offered to a remote manager too, as on Schedule", () => {
    adminType = "remote";
    render(<ManagerPassPage view={undefined} onViewChange={() => {}} />);
    fireEvent.click(screen.getByText("open task"));
    expect(screen.getByRole("button", { name: "Cancel task" })).toBeTruthy();
  });
});
