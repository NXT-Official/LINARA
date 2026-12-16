// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The plan's member count comes from the database with the plan, so it has to
 * be read again once a place is taken or freed. It wasn't: after a member was
 * removed, "Invite a helper" stayed off until the page was reloaded (manual
 * test E1, 2026-12-13).
 */
const api = vi.hoisted(() => ({
  list: vi.fn(),
  flags: vi.fn(),
  invite: vi.fn(),
  cancel: vi.fn(),
  end: vi.fn(),
  refreshPlan: vi.fn(),
}));
vi.mock("../people.actions", () => ({
  listHelperProfilesFn: api.list,
  listInviteFlagsFn: api.flags,
  renewHelperInviteFn: vi.fn(),
  inviteHelperFn: api.invite,
  cancelInviteFn: api.cancel,
  endEmploymentFn: api.end,
  resolveInviteFlagFn: vi.fn(),
  updateHelperPantryRoleFn: vi.fn(),
  updateHelperWageFn: vi.fn(),
}));
vi.mock("@/features/plan/plan.store", () => ({ refreshPlan: api.refreshPlan }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/i18n/current-t", () => ({ currentT: () => (k: string) => k }));

import { useInvites } from "./use-invites";

const mount = async () => {
  const { result } = renderHook(() => useInvites({ token: "t", ready: true }));
  await waitFor(() => expect(result.current.loaded).toBe(true));
  return result;
};

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const f of Object.values(api)) f.mockReset();
  api.list.mockResolvedValue([]);
  api.flags.mockResolvedValue([]);
  api.refreshPlan.mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const newHelper = {
  name: "Lorna",
  station: "Cook",
  employment: "live-in",
  restDay: "Sunday",
  wagePHP: 8000,
  shiftStart: "06:00",
  shiftEnd: "19:00",
  paydayInterval: "monthly",
} as never;

describe("the plan's count of members", () => {
  it("is read again only once the removal is saved", async () => {
    let saved: (v: unknown) => void = () => {};
    api.end.mockReturnValue(new Promise((r) => (saved = r)));
    const result = await mount();
    let ending!: Promise<unknown>;
    act(() => {
      ending = result.current.endEmployment("h1", "2026-12-14", null);
    });
    // Too early, it would read the old count and leave the button off.
    expect(api.refreshPlan).not.toHaveBeenCalled();
    await act(async () => {
      saved({});
      await ending;
    });
    expect(api.refreshPlan).toHaveBeenCalledTimes(1);
  });

  it("is read again even if the roster's own reload fails", async () => {
    api.end.mockResolvedValue({});
    const result = await mount();
    api.list.mockRejectedValue(new Error("offline"));
    await act(async () => {
      await result.current.endEmployment("h1", "2026-12-14", null).catch(() => {});
    });
    expect(api.refreshPlan).toHaveBeenCalledTimes(1);
  });

  it("is read again after an invite is cancelled, and only once that is saved", async () => {
    let saved: (v: unknown) => void = () => {};
    api.cancel.mockReturnValue(new Promise((r) => (saved = r)));
    const result = await mount();
    let cancelling!: Promise<unknown>;
    act(() => {
      cancelling = result.current.cancel("h1");
    });
    expect(api.refreshPlan).not.toHaveBeenCalled();
    await act(async () => {
      saved({});
      await cancelling;
    });
    expect(api.refreshPlan).toHaveBeenCalledTimes(1);
  });

  it("is read again after an invite takes a place", async () => {
    api.invite.mockResolvedValue({ helperId: "h2", inviteCode: "ABC123", expiresAt: null });
    const result = await mount();
    await act(async () => {
      await result.current.create(newHelper, "Ana");
    });
    expect(api.refreshPlan).toHaveBeenCalledTimes(1);
  });

  it("is left alone when the removal, the cancel or the invite is refused", async () => {
    for (const f of [api.end, api.cancel, api.invite]) f.mockRejectedValue(new Error("refused"));
    const result = await mount();
    await act(async () => {
      await expect(result.current.endEmployment("h1", "2026-12-14", null)).rejects.toThrow();
      await result.current.cancel("h1");
      await expect(result.current.create(newHelper, "Ana")).rejects.toThrow();
    });
    expect(api.refreshPlan).not.toHaveBeenCalled();
  });
});
