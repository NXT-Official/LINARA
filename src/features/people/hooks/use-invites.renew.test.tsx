// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetMissing } from "@/lib/optional-rpc";

const api = vi.hoisted(() => ({
  list: vi.fn(),
  flags: vi.fn(),
  renew: vi.fn(),
  invite: vi.fn(),
}));
vi.mock("../people.actions", () => ({
  listHelperProfilesFn: api.list,
  listInviteFlagsFn: api.flags,
  renewHelperInviteFn: api.renew,
  inviteHelperFn: api.invite,
  cancelInviteFn: vi.fn(),
  endEmploymentFn: vi.fn(),
  resolveInviteFlagFn: vi.fn(),
  updateHelperPantryRoleFn: vi.fn(),
  updateHelperWageFn: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/i18n/current-t", () => ({ currentT: () => (k: string) => k }));

import { useInvites } from "./use-invites";

const row = (over: Record<string, unknown> = {}) => ({
  id: "h1",
  name: "Lorna",
  station: "Cook",
  employment: "live-in",
  shift_start: "06:00",
  shift_end: "19:00",
  weekly_rest_day: 0,
  daily_break_duration: 60,
  break_start: null,
  break_end: null,
  monthly_rate: 12000,
  payday_interval: "monthly",
  phone: null,
  default_resolution: null,
  effective_resolution: "rest_owed",
  invite_code: "OLDOLD",
  invite_expires_at: "2026-12-01T00:00:00Z",
  status: "PENDING_CLAIM",
  manual_status: null,
  manual_available_until: null,
  created_at: "2026-11-24T00:00:00Z",
  ...over,
});

const mount = () => renderHook(() => useInvites({ token: "t", ready: true }));

beforeEach(() => {
  resetMissing();
  vi.spyOn(console, "error").mockImplementation(() => {});
  api.list.mockReset().mockResolvedValue([row()]);
  api.flags.mockReset().mockResolvedValue([]);
  api.renew.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the roster's expiry", () => {
  it("carries the expiry of an open invite, null for no expiry, and ignores a claimed member's", async () => {
    api.list.mockResolvedValue([
      row({ id: "a" }),
      row({ id: "b", invite_expires_at: null }),
      row({ id: "c", status: "ACTIVE", invite_expires_at: "2026-12-01T00:00:00Z" }),
      row({ id: "d", status: "INACTIVE", invite_expires_at: "2026-12-01T00:00:00Z" }),
    ]);
    const { result } = mount();
    await waitFor(() => expect(result.current.invites).toHaveLength(4));
    const by = Object.fromEntries(result.current.invites.map((i) => [i.id, i.expiresAt]));
    expect(by).toEqual({ a: "2026-12-01T00:00:00Z", b: null, c: null, d: null });
  });

  it("leaves it undefined when the database has no such column (the key is absent)", async () => {
    const old: Record<string, unknown> = row();
    delete old.invite_expires_at;
    api.list.mockResolvedValue([old]);
    const { result } = mount();
    await waitFor(() => expect(result.current.invites).toHaveLength(1));
    expect(result.current.invites[0].expiresAt).toBeUndefined();
  });

  it("a freshly made invite carries the expiry the database gave it, or none without the column", async () => {
    api.invite.mockResolvedValue({
      helperId: "n1",
      inviteCode: "ZZZZZZ",
      status: "PENDING_CLAIM",
      expiresAt: "2026-12-09T00:00:00Z",
    });
    const { result } = mount();
    await waitFor(() => expect(result.current.loaded).toBe(true));
    let made: { expiresAt?: string | null } | undefined;
    await act(async () => {
      made = await result.current.create(
        {
          name: "New",
          station: "Cook",
          employment: "live-in",
          shiftStart: "06:00",
          shiftEnd: "19:00",
          restDay: "Sunday",
          wagePHP: 12000,
          phone: "",
          paydayInterval: "monthly",
        },
        "Ben",
      );
    });
    expect(made?.expiresAt).toBe("2026-12-09T00:00:00Z");
    api.invite.mockResolvedValue({ helperId: "n2", inviteCode: "YYYYYY", status: "PENDING_CLAIM" });
    await act(async () => {
      made = await result.current.create(
        {
          name: "Newer",
          station: "Cook",
          employment: "live-in",
          shiftStart: "06:00",
          shiftEnd: "19:00",
          restDay: "Sunday",
          wagePHP: 12000,
          phone: "",
          paydayInterval: "monthly",
        },
        "Ben",
      );
    });
    expect(made?.expiresAt).toBeUndefined();
  });
});

describe("renew", () => {
  it("puts the new code and expiry on that member and nobody else", async () => {
    // The reload after a renew is still out, so only the patch from the answer can be what shows.
    api.list
      .mockResolvedValueOnce([row({ id: "a" }), row({ id: "b", invite_code: "BBBBBB" })])
      .mockReturnValue(new Promise(() => {}));
    api.renew.mockResolvedValue({
      status: "renewed",
      helperId: "a",
      code: "NEWCDE",
      expiresAt: "2026-12-09T00:00:00Z",
    });
    const { result } = mount();
    await waitFor(() => expect(result.current.invites).toHaveLength(2));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.renew("a");
    });
    expect(ok).toBe(true);
    expect(api.renew.mock.calls[0][0].data).toEqual({ token: "t", helperId: "a" });
    const a = result.current.invites.find((i) => i.id === "a");
    const b = result.current.invites.find((i) => i.id === "b");
    expect(a?.code).toBe("NEWCDE");
    expect(a?.expiresAt).toBe("2026-12-09T00:00:00Z");
    expect(b?.code).toBe("BBBBBB");
    expect(b?.expiresAt).toBe("2026-12-01T00:00:00Z");
  });

  it("rejects with the database's message and changes nothing", async () => {
    api.renew.mockRejectedValue(new Error("Only an invite nobody has claimed yet can be renewed"));
    const { result } = mount();
    await waitFor(() => expect(result.current.invites).toHaveLength(1));
    await expect(act(() => result.current.renew("h1"))).rejects.toThrow(
      "Only an invite nobody has claimed yet can be renewed",
    );
    expect(result.current.invites[0].code).toBe("OLDOLD");
    expect(result.current.renewAvailable).toBe(true);
  });

  it("when the function does not exist: resolves false, changes nothing, and stops offering Renew for the session", async () => {
    api.renew.mockResolvedValue({ status: "unsupported" });
    const { result } = mount();
    await waitFor(() => expect(result.current.invites).toHaveLength(1));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.renew("h1");
    });
    expect(ok).toBe(false);
    expect(result.current.invites[0].code).toBe("OLDOLD");
    expect(result.current.renewAvailable).toBe(false);
    // A later mount in the same browser session does not offer it either.
    expect(mount().result.current.renewAvailable).toBe(false);
  });

  it("with no session it refuses rather than calling", async () => {
    const { result } = renderHook(() => useInvites({ token: null, ready: false }));
    await expect(result.current.renew("h1")).rejects.toThrow();
    expect(api.renew).not.toHaveBeenCalled();
  });
});
