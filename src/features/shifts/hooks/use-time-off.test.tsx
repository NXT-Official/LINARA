// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const hr = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/hr-section", () => ({
  get HR_SECTION_ENABLED() {
    return hr.on;
  },
}));
const server = vi.hoisted(() => ({ listLeaveFn: vi.fn(), listRestOffRequestsFn: vi.fn() }));
vi.mock("@/features/leave/leave.actions", () => ({
  cancelLeaveFn: vi.fn(),
  decideLeaveFn: vi.fn(),
  listLeaveFn: server.listLeaveFn,
  recordLeaveFn: vi.fn(),
}));
vi.mock("@/features/ledger/rest-off.actions", () => ({
  listRestOffRequestsFn: server.listRestOffRequestsFn,
}));
vi.mock("@/features/sharing/sharing.actions", () => ({
  listSharedTimeOffFn: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/features/tasks/task.actions", () => ({
  unassignForLeaveFn: vi.fn(),
  unassignOpenTasksBetweenFn: vi.fn(),
}));

import { useTimeOff } from "./use-time-off";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("while HR is hidden: asks for no leave, but never leaves the task board waiting for it", () => {
  hr.on = false;
  const { result } = renderHook(() => useTimeOff({ token: "t", ready: true }));
  expect(server.listLeaveFn).not.toHaveBeenCalled();
  expect(result.current.list).toEqual([]);
  // Routine tasks for the day are only made once this is true (use-task-board).
  expect(result.current.loaded).toBe(true);
});

it("with HR on: loaded only once the time off has been read", async () => {
  hr.on = true;
  server.listLeaveFn.mockResolvedValue([]);
  server.listRestOffRequestsFn.mockResolvedValue([]);
  const { result } = renderHook(() => useTimeOff({ token: "t", ready: true }));
  expect(result.current.loaded).toBe(false);
  await waitFor(() => expect(result.current.loaded).toBe(true));
});
