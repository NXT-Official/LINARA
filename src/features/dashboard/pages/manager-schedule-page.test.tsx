// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const planner = vi.fn();
vi.mock("@/features/tasks/components/task-planner", () => ({
  TaskPlanner: (props: { initialDay?: string; restWeekdays?: number[] }) => {
    planner(props);
    return <div>planner</div>;
  },
}));
vi.mock("@/features/tasks/components/routines-view", () => ({ RoutinesView: () => null }));
vi.mock("@/features/tasks/components/new-task-modal", () => ({ NewTaskModal: () => null }));
vi.mock("@/features/tasks/components/edit-task-modal", () => ({ EditTaskModal: () => null }));
vi.mock("@/features/availability/components/availability-gate", () => ({
  AvailabilityGate: () => null,
}));
vi.mock("@/features/availability/hooks/use-send-gate", () => ({
  useSendGate: () => ({ intent: null, addTask: vi.fn(), cancel: vi.fn(), resolve: vi.fn() }),
}));
vi.mock("@/features/appointments/components/appointments-section", () => ({
  AppointmentsSection: () => null,
}));
vi.mock("@/features/shifts/components/shifts-section", () => ({ ShiftsSection: () => null }));

// 2026-12-02 is a Wednesday. Rosa rests on Sundays (0).
const NOW = new Date(2026, 11, 2, 10, 0, 0).getTime();
let adminType = "primary";
let restDays: Record<string, number> = { r1: 0 };
vi.mock("../app-store-context", () => ({
  useAppStores: () => ({
    session: { token: "t", adminType, currentAdmin: { name: "Aira" }, userId: "u" },
    board: { tasks: [], routines: [], simDate: new Date(NOW) },
    schedules: {
      scheduleFor: () => undefined,
      byHelper: Object.fromEntries(
        Object.entries(restDays).map(([id, weeklyRestDay]) => [
          id,
          { shiftStart: "06:00", shiftEnd: "18:00", weeklyRestDay },
        ]),
      ),
    },
    invites: { invites: Object.keys(restDays).map((id) => ({ id, status: "active" })) },
    appointments: { appointments: [] },
    helpers: [],
    activeHelpers: [],
    staffProfiles: [],
    utos: { send: vi.fn() },
    utosRecipientId: null,
    timeOff: { list: [] },
    clock: { nowTs: NOW },
  }),
}));

import { ManagerSchedulePage } from "./manager-schedule-page";

afterEach(() => {
  cleanup();
  planner.mockClear();
  adminType = "primary";
  restDays = { r1: 0 };
});

describe("ManagerSchedulePage week control", () => {
  it("draws no week strip or arrows of its own: the planner owns the week", () => {
    render(<ManagerSchedulePage tab="plan" onTabChange={() => {}} />);
    expect(screen.queryByRole("button", { name: "Next week" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Previous week" })).toBeNull();
    expect(screen.queryAllByRole("button")).toHaveLength(
      screen.queryAllByRole("button", { name: /Plan|Appointments|Shifts|Routines/ }).length,
    );
  });

  it("hands the planner the household rest day", () => {
    render(<ManagerSchedulePage tab="plan" onTabChange={() => {}} />);
    expect(planner).toHaveBeenLastCalledWith(expect.objectContaining({ restWeekdays: [0] }));
  });

  it("passes no rest day when nobody has a schedule or members rest on different days", () => {
    restDays = {};
    const { unmount } = render(<ManagerSchedulePage tab="plan" onTabChange={() => {}} />);
    expect(planner).toHaveBeenLastCalledWith(expect.objectContaining({ restWeekdays: [] }));
    unmount();
    restDays = { r1: 0, r2: 6 };
    render(<ManagerSchedulePage tab="plan" onTabChange={() => {}} />);
    expect(planner).toHaveBeenLastCalledWith(expect.objectContaining({ restWeekdays: [] }));
  });

  it("opens the planner on the day from the link, and on its own anchor without one", () => {
    const { unmount } = render(<ManagerSchedulePage tab="plan" onTabChange={() => {}} />);
    expect(planner).toHaveBeenLastCalledWith(expect.objectContaining({ initialDay: undefined }));
    unmount();
    render(<ManagerSchedulePage tab="plan" day="2027-01-01" onTabChange={() => {}} />);
    expect(planner).toHaveBeenLastCalledWith(expect.objectContaining({ initialDay: "2027-01-01" }));
  });

  it("keeps the remote view note and drops the page heading", () => {
    adminType = "remote";
    render(<ManagerSchedulePage tab="shifts" onTabChange={() => {}} />);
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.getByRole("group", { name: "Schedule section" })).toBeTruthy();
    expect(within(document.body).getByText("Remote view")).toBeTruthy();
  });
});
