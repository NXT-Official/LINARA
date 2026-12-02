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
  ManagerPassTab: (props: { onEditTask: (t: unknown) => void }) => (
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
  ),
}));

const NOW = new Date(2026, 11, 2, 10, 0, 0).getTime();
vi.mock("../app-store-context", () => ({
  useAppStores: () => ({
    session: { token: "t", adminType, currentAdmin: { name: "Aira" }, userId: "u" },
    board: { tasks: [], simDate: new Date(NOW), boardClosed: false, setClosed: vi.fn(), ...board },
    schedules: { scheduleFor: () => undefined },
    vales: { vales: [] },
    payslips: { payslips: [] },
    payPeriods: { byHelper: {}, missed: () => [] },
    invites: { invites: [] },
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
  }),
}));

import { ManagerPassPage } from "./manager-pass-page";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  adminType = "primary";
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
