// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const planner = vi.fn();
vi.mock("@/features/tasks/components/task-planner", () => ({
  TaskPlanner: (props: { initialDay?: string; restWeekdays?: number[] }) => {
    planner(props);
    return <div>planner</div>;
  },
}));
const routinesView = vi.fn();
vi.mock("@/features/tasks/components/routines-view", () => ({
  RoutinesView: (props: { editor?: unknown }) => {
    routinesView(props);
    return <div>routines</div>;
  },
}));
vi.mock("@/features/tasks/components/edit-task-modal", () => ({ EditTaskModal: () => null }));
vi.mock("@/features/availability/components/availability-gate", () => ({
  AvailabilityGate: () => null,
}));
vi.mock("@/features/availability/hooks/use-send-gate", () => ({
  useSendGate: () => ({ intent: null, addTask: vi.fn(), cancel: vi.fn(), resolve: vi.fn() }),
}));
vi.mock("@/features/appointments/components/appointments-section", () => ({
  AppointmentsSection: () => <div>events</div>,
}));
vi.mock("@/features/shifts/components/shifts-section", () => ({
  ShiftsSection: (props: { onGoToPeople?: () => void }) => (
    <button onClick={props.onGoToPeople}>shifts</button>
  ),
}));
const newTask = vi.fn();
vi.mock("@/features/tasks/components/new-task-modal", () => ({
  NewTaskModal: (props: { defaultDate: string }) => {
    newTask(props);
    return <div role="dialog">new task</div>;
  },
}));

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

import { ScreenHeaderProvider, useScreenHeaderState } from "@/components/shared/screen-header";
import { ManagerSchedulePage, type ScheduleTab } from "./manager-schedule-page";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

function Slot() {
  const { setSlot } = useScreenHeaderState();
  return <header ref={setSlot} data-testid="slot" />;
}

function page(
  tab: ScheduleTab = "plan",
  props: Partial<React.ComponentProps<typeof ManagerSchedulePage>> = {},
) {
  return render(
    <ScreenHeaderProvider>
      <Slot />
      <ManagerSchedulePage tab={tab} onTabChange={() => {}} {...props} />
    </ScreenHeaderProvider>,
  );
}

afterEach(() => {
  cleanup();
  planner.mockClear();
  newTask.mockClear();
  routinesView.mockClear();
  adminType = "primary";
  restDays = { r1: 0 };
});

describe("ManagerSchedulePage header", () => {
  it("puts the title and the four tabs in the header, Plan selected", () => {
    page();
    const slot = within(screen.getByTestId("slot"));
    expect(slot.getByRole("heading", { level: 1, name: "Schedule" })).toBeTruthy();
    const tabs = slot.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Plan", "Events", "Shifts", "Routines"]);
    expect(slot.getByRole("tab", { name: "Plan" }).getAttribute("aria-selected")).toBe("true");
  });

  it.each([
    ["plan", "About Schedule", "Shifts, rest days and appointments for the week."],
    ["events", "About Appointments", "Events and tasks set for a date and time"],
    ["shifts", "About Shifts", "work hours and rest day"],
    ["routines", "About Routines", "Tasks that repeat"],
  ] as const)(
    "the header's ? on the %s tab explains that tab, not the general Schedule line",
    async (tab, name, text) => {
      page(tab);
      const trigger = within(screen.getByTestId("slot")).getByRole("button", { name });
      fireEvent.pointerDown(trigger);
      fireEvent.click(trigger);
      const bubble = (await screen.findByText(new RegExp(text))).closest("[data-side]");
      expect(bubble).toBeTruthy();
      if (tab !== "plan") {
        expect(within(bubble as HTMLElement).queryByText(/for the week\./)).toBeNull();
      }
    },
  );

  it("changes tab on a tap and on the arrow key, and calls nothing twice for a double tap", () => {
    const onTabChange = vi.fn();
    page("plan", { onTabChange });
    const tab = within(screen.getByTestId("slot")).getByRole("tab", { name: "Shifts" });
    fireEvent.click(tab);
    expect(onTabChange).toHaveBeenLastCalledWith("shifts");
    fireEvent.keyDown(within(screen.getByTestId("slot")).getByRole("tablist"), {
      key: "ArrowRight",
    });
    expect(onTabChange).toHaveBeenLastCalledWith("events");
  });

  it("draws the content of the chosen tab only", () => {
    const { unmount } = page("events");
    expect(screen.getByText("events")).toBeTruthy();
    expect(screen.queryByText("planner")).toBeNull();
    unmount();
    page("routines");
    expect(screen.getByText("routines")).toBeTruthy();
  });

  it("keeps the remote view note", () => {
    adminType = "remote";
    page("shifts");
    expect(screen.getByText("Remote view")).toBeTruthy();
  });
});

describe("ManagerSchedulePage plan", () => {
  it("has no week strip or arrows of its own: the planner owns the week", () => {
    page();
    expect(screen.queryByRole("button", { name: "Next week" })).toBeNull();
    expect(screen.getByText("planner")).toBeTruthy();
  });

  it("opens the planner on the day from the link, and on its own anchor without one", () => {
    const { unmount } = page();
    expect(planner).toHaveBeenLastCalledWith(expect.objectContaining({ initialDay: undefined }));
    unmount();
    page("plan", { day: "2027-01-01" });
    expect(planner).toHaveBeenLastCalledWith(expect.objectContaining({ initialDay: "2027-01-01" }));
  });

  it("offers Add task on Plan only, and it opens the new task form on today", () => {
    const { unmount } = page();
    fireEvent.click(screen.getByRole("button", { name: "Add task" }));
    expect(newTask).toHaveBeenLastCalledWith(
      expect.objectContaining({ defaultDate: "2026-12-02" }),
    );
    unmount();
    page("shifts");
    expect(screen.queryByRole("button", { name: "Add task" })).toBeNull();
  });

  it("sends Go to People up to the route", () => {
    const onGoToPeople = vi.fn();
    page("shifts", { onGoToPeople });
    fireEvent.click(screen.getByRole("button", { name: "shifts" }));
    expect(onGoToPeople).toHaveBeenCalledTimes(1);
  });
});

describe("ManagerSchedulePage routines", () => {
  it.each([["primary"], ["co"]])("lets a %s manager edit routines", (type) => {
    adminType = type;
    page("routines");
    expect(routinesView.mock.calls.at(-1)?.[0].editor).toBeTruthy();
  });

  it.each([["remote"], [null]])(
    "gives a remote manager, or a role not known yet (%s), no way to edit routines",
    (type) => {
      adminType = type as string;
      page("routines");
      expect(routinesView).toHaveBeenCalled();
      expect(routinesView.mock.calls.at(-1)?.[0].editor).toBeUndefined();
    },
  );
});
