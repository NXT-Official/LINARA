// @vitest-environment jsdom
// A page load starts with no token in the session for a moment (use-session.ts
// reads it in an effect, after this hook's own). That moment is not a sign-out:
// it must not forget the remembered plan, nor show the sample's Premium.
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ getMyBillingFn: vi.fn() }));
vi.mock("../plan.actions", () => server);

type Session = { status: string; token: string | null; userId: string | null };
const h = vi.hoisted(() => ({ session: {} as Session }));
vi.mock("@/features/dashboard/app-store-context", () => ({
  useAppStores: () => ({ session: h.session }),
}));

const LAST = "linara_plan_last:u1";
const PRO = {
  planId: "normal",
  planVersion: 1,
  cycle: "monthly",
  addons: [],
  status: "active",
  cancelAtPeriodEnd: false,
  periodStart: null,
  periodEnd: null,
};

/** The store and the hook as a fresh page load has them. */
async function pageLoad() {
  vi.resetModules();
  const store = await import("../plan.store");
  const { usePlanAccount } = await import("./use-plan-account");
  return { store, usePlanAccount };
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("linara_manager_token", "tok");
  window.localStorage.setItem("linara_manager_user_id", "u1");
  // Never answers: what shows meanwhile is the point.
  server.getMyBillingFn.mockReturnValue(new Promise(() => {}));
});
afterEach(() => {
  cleanup();
  server.getMyBillingFn.mockReset();
});

it("a page load on Pro keeps Pro while the session is still being read", async () => {
  window.localStorage.setItem(LAST, JSON.stringify(PRO));
  const { store, usePlanAccount } = await pageLoad();
  h.session = { status: "loading", token: null, userId: null };
  renderHook(() => usePlanAccount());
  expect(store.getPlanState()).toMatchObject({ known: true, remembered: true });
  expect(store.getPlanState().subscription.planId).toBe("normal");
  expect(window.localStorage.getItem(LAST)).not.toBeNull();
});

it("a page load with nothing remembered shows no plan, never Premium", async () => {
  const { store, usePlanAccount } = await pageLoad();
  h.session = { status: "loading", token: null, userId: null };
  renderHook(() => usePlanAccount());
  expect(store.getPlanState().known).toBe(false);
  expect(store.getPlanState().subscription.planId).not.toBe("premium");
});

it("a real sign-out still forgets the remembered plan", async () => {
  window.localStorage.setItem(LAST, JSON.stringify(PRO));
  const { usePlanAccount } = await pageLoad();
  h.session = { status: "loading", token: "tok", userId: "u1" };
  const { rerender } = renderHook(() => usePlanAccount());
  h.session = { status: "anon", token: null, userId: null };
  rerender();
  expect(window.localStorage.getItem(LAST)).toBeNull();
});
