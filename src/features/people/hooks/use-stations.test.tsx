// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ list: vi.fn(), remove: vi.fn() }));
vi.mock("../stations.actions", () => ({
  listStationsFn: api.list,
  deleteStationFn: api.remove,
  createStationFn: vi.fn(),
  renameStationFn: vi.fn(),
  setHelperEmploymentFn: vi.fn(),
  setHelperExtraStationsFn: vi.fn(),
  setHelperStationFn: vi.fn(),
}));

import { useStations } from "./use-stations";

afterEach(cleanup);

// QA 2026-12-14 (B6): the database takes a deleted station off everyone's
// extra tags, but the Members list kept showing it until a full reload.
describe("removing a station", () => {
  const mount = async () => {
    api.list.mockResolvedValue({ available: true, stations: [] });
    const onRosterChange = vi.fn(async () => {});
    const view = renderHook(() => useStations({ token: "t", ready: true, onRosterChange }));
    await act(async () => {});
    return { ...view, onRosterChange };
  };

  it("reads the members again, after the delete", async () => {
    const { result, onRosterChange } = await mount();
    api.remove.mockImplementation(async () => {
      expect(onRosterChange).not.toHaveBeenCalled();
    });
    await act(() => result.current.remove("s1"));
    expect(onRosterChange).toHaveBeenCalledTimes(1);
  });

  it("a refused delete is passed on and reads nothing", async () => {
    const { result, onRosterChange } = await mount();
    api.remove.mockRejectedValue(new Error("in use"));
    await expect(result.current.remove("s1")).rejects.toThrow("in use");
    expect(onRosterChange).not.toHaveBeenCalled();
  });
});
