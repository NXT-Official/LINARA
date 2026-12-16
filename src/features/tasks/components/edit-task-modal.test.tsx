// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppStoreContext, type AppStores } from "@/features/dashboard/app-store-context";
import type { Helper } from "@/features/people/people.types";
import { UNKNOWN_HELPER } from "@/features/people/people.utils";

import type { Task } from "../task.types";
import { EditTaskModal } from "./edit-task-modal";

// The updates thread talks to the database; not what's tested here.
vi.mock("./task-updates", () => ({ TaskUpdates: () => null }));
// The photos talk to the database too (task-photos.test.tsx covers them).
vi.mock("./task-photos", () => ({
  TaskPhotos: (p: {
    ticketId: string;
    online: boolean;
    canDeleteAny: boolean;
    myUserId: string;
  }) => (
    <div
      data-testid="task-photos"
      data-ticket={p.ticketId}
      data-online={String(p.online)}
      data-delete-any={String(p.canDeleteAny)}
      data-me={p.myUserId}
    />
  ),
}));

afterEach(cleanup);

const marito: Helper = { ...UNKNOWN_HELPER, id: "h1", name: "Marito Cruz", short: "Marito" };

const task = (over: Partial<Task>): Task => ({
  id: "t1",
  title: "test one more",
  time: "7:00 PM",
  scheduledStart: "2026-10-02T11:00:00.000Z",
  helperId: "h1",
  station: "House",
  status: "todo",
  ...over,
});

const open = (t: Task) =>
  render(
    <EditTaskModal
      task={t}
      helpers={[marito]}
      scheduleFor={() => undefined}
      onClose={vi.fn()}
      onSave={vi.fn()}
    />,
  );

const openWithSession = (t: Task, over: { isOnline?: boolean; adminType?: string | null } = {}) =>
  render(
    <AppStoreContext.Provider
      value={
        {
          isOnline: over.isOnline ?? true,
          session: { adminType: over.adminType === undefined ? "primary" : over.adminType },
          sharing: {
            coversByHelper: new Map(),
            busyOn: () => [],
            busyOverlap: () => undefined,
          },
        } as unknown as AppStores
      }
    >
      <EditTaskModal
        task={t}
        helpers={[marito]}
        scheduleFor={() => undefined}
        token="tok"
        myUserId="me"
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    </AppStoreContext.Provider>,
  );

describe("EditTaskModal", () => {
  it("edits a task that isn't finished", () => {
    open(task({}));
    expect(screen.getByRole("heading", { name: "Edit task" })).toBeTruthy();
    expect(screen.getByDisplayValue("test one more")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("shows a finished task as a record: no fields, no Save, who and when", () => {
    open(task({ status: "done", photo: "https://example.test/p.jpg", finishedAt: Date.now() }));
    expect(screen.getByRole("heading", { name: "Done task" })).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.getByText("test one more")).toBeTruthy();
    expect(screen.getByText(/Marito · House/)).toBeTruthy();
    expect(screen.getByText(/Done by Marito/)).toBeTruthy();
  });

  it("no longer draws the completion photo in the done record: it is in the task's photos", () => {
    open(task({ status: "done", photo: "https://example.test/p.jpg", finishedAt: Date.now() }));
    expect(screen.queryByAltText("Photo from finishing this task")).toBeNull();
    expect(screen.queryByText(/No photo/)).toBeNull();
    expect(screen.queryByText(/Photos are kept/)).toBeNull();
  });
});

describe("EditTaskModal, task photos", () => {
  it.each(["todo", "in_progress", "blocked", "done", "cancelled"] as const)(
    "shows the task's photos for a %s task",
    (status) => {
      openWithSession(task({ status }));
      expect(screen.getByTestId("task-photos").dataset.ticket).toBe("t1");
    },
  );

  it("shows none without a session token (nothing to ask the server with)", () => {
    open(task({}));
    expect(screen.queryByTestId("task-photos")).toBeNull();
  });

  it("passes the user and that she is online by default", () => {
    openWithSession(task({}));
    const el = screen.getByTestId("task-photos");
    expect(el.dataset.online).toBe("true");
    expect(el.dataset.me).toBe("me");
  });

  it("tells the photos when the app is offline", () => {
    openWithSession(task({}), { isOnline: false });
    expect(screen.getByTestId("task-photos").dataset.online).toBe("false");
  });

  it.each([
    ["primary", "true"],
    ["co", "true"],
    ["remote", "false"],
    [null, "false"],
  ])("a %s manager may delete any photo: %s", (adminType, expected) => {
    openWithSession(task({}), { adminType });
    expect(screen.getByTestId("task-photos").dataset.deleteAny).toBe(expected);
  });
});

describe("EditTaskModal, for a repeating task", () => {
  it("says it repeats, and stops it only once confirmed", () => {
    const onStopRepeating = vi.fn();
    render(
      <EditTaskModal
        task={task({ recurrence: ["Mon", "Thu"], routineId: "t0" })}
        helpers={[marito]}
        scheduleFor={() => undefined}
        onClose={vi.fn()}
        onSave={vi.fn()}
        onStopRepeating={onStopRepeating}
      />,
    );
    expect(screen.getByText(/Repeats on Mon, Thu\./)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop repeating" }));
    expect(onStopRepeating).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Stop repeating" }));
    expect(onStopRepeating).toHaveBeenCalledTimes(1);
  });

  it("says nothing about repeating for a one-off task", () => {
    open(task({}));
    expect(screen.queryByText(/Repeats/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Stop repeating" })).toBeNull();
  });
});
