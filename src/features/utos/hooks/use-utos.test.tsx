// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const actions = vi.hoisted(() => ({
  insertUtoFn: vi.fn(),
  listUtosFn: vi.fn(),
  ackUtoFn: vi.fn(),
}));
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));
vi.mock("../utos.actions", () => actions);

import { useUtos } from "./use-utos";

const mount = (over: Partial<Parameters<typeof useUtos>[0]> = {}) =>
  renderHook(() =>
    useUtos({
      toHelperId: "h1",
      toHelperName: "Rosa",
      token: "tok",
      ready: true,
      onDone: vi.fn(),
      ...over,
    }),
  );

beforeEach(() => {
  actions.insertUtoFn.mockResolvedValue({ id: "u1" });
  actions.listUtosFn.mockResolvedValue([]);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("useUtos.send", () => {
  it("saves once and resolves true", async () => {
    const h = mount();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await h.result.current.send("Water, please");
    });
    expect(ok).toBe(true);
    expect(actions.insertUtoFn).toHaveBeenCalledTimes(1);
    expect(actions.insertUtoFn.mock.calls[0]![0].data.content).toBe("Water, please");
    expect(toastError).not.toHaveBeenCalled();
  });

  it("resolves false and tells the manager when the save fails", async () => {
    actions.insertUtoFn.mockRejectedValue(new Error("db down"));
    const h = mount();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await h.result.current.send("Water, please");
    });
    expect(ok).toBe(false);
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it("is not sent without a recipient or a session", async () => {
    for (const over of [{ toHelperId: null }, { token: null }]) {
      const h = mount(over);
      let ok: boolean | undefined;
      await act(async () => {
        ok = await h.result.current.send("Water, please");
      });
      expect(ok).toBe(false);
    }
    expect(actions.insertUtoFn).not.toHaveBeenCalled();
  });

  it("a failing refresh afterwards does not turn a saved request into 'not sent'", async () => {
    const h = mount();
    await act(async () => {});
    actions.listUtosFn.mockRejectedValue(new Error("slow"));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await h.result.current.send("Water, please");
    });
    expect(ok).toBe(true);
    expect(toastError).not.toHaveBeenCalled();
  });
});
