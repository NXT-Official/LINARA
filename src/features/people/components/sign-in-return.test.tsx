// @vitest-environment jsdom
/**
 * F6: a signed-out deep link comes back to the page asked for after signing
 * in, and nothing else does. Real router, real /manager gate, real /login
 * route (validateSearch, beforeLoad, page), real sign-in form and real Log out
 * button. Mocked: the session (the network boundary) and the page bodies.
 */
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Session = Record<string, unknown> & { status: string };
const sess = vi.hoisted(() => {
  let state = { status: "anon" } as Record<string, unknown> & { status: string };
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set: (patch: Record<string, unknown>) => {
      state = { ...state, ...patch };
      subs.forEach((f) => f());
    },
    reset: (next: Record<string, unknown> & { status: string }) => {
      state = next;
    },
    subscribe: (f: () => void) => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
  };
});

vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));
vi.mock("@/features/people/hooks/use-session", async () => {
  const { useSyncExternalStore } = await import("react");
  return { useSession: () => useSyncExternalStore(sess.subscribe, sess.get, sess.get) };
});
vi.mock("@/features/dashboard/app-store-context", async (orig) => {
  const { useSyncExternalStore } = await import("react");
  return {
    ...(await orig<typeof import("@/features/dashboard/app-store-context")>()),
    useAppStores: () => ({ session: useSyncExternalStore(sess.subscribe, sess.get, sess.get) }),
  };
});
vi.mock("@/features/dashboard/components/manager-shell", () => ({
  ManagerShell: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/features/people/people.auth", () => ({
  ExistingAccountError: class ExistingAccountError extends Error {},
}));
vi.mock("@/features/people/components/household-switcher", () => ({
  JoinHouseholdForm: () => <div>join form</div>,
}));
vi.mock("@/features/plan/plan.store", async (orig) => {
  const real = await orig<typeof import("@/features/plan/plan.store")>();
  return {
    ...real,
    usePlan: () => ({
      ...real.getPlanState(),
      owner: true,
      live: true,
      subscription: { ...real.getPlanState().subscription, planId: "free" },
    }),
  };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

import { AccountButton } from "@/features/dashboard/components/account-sheet";
import { Route as ManagerRoute } from "@/routes/_app/manager";
import { Route as LoginRoute } from "@/routes/login";

window.scrollTo = () => {};

const logIn = vi.fn(async () => {
  sess.set({ status: "authed" });
  return "authed";
});
const finishBootstrap = vi.fn(async () => {
  sess.set({ status: "authed" });
});
const logOut = vi.fn(() => sess.set({ status: "anon" }));

function signedOut(status: "anon" | "needs_bootstrap" = "anon"): Session {
  return {
    status,
    logIn,
    signUp: vi.fn(),
    logOut,
    joinHousehold: vi.fn(),
    finishBootstrap,
    token: null,
    currentAdmin: { name: "Hal Rosa" },
    adminType: "primary",
  };
}

let router: ReturnType<typeof createRouter>;
function mount(url: string) {
  const root = createRootRoute();
  const login = createRoute({
    getParentRoute: () => root,
    path: "/login",
    validateSearch: LoginRoute.options.validateSearch,
    beforeLoad: LoginRoute.options.beforeLoad,
    component: LoginRoute.options.component,
  } as unknown as Parameters<typeof createRoute>[0]);
  const manager = createRoute({
    getParentRoute: () => root,
    path: "/manager",
    component: ManagerRoute.options.component,
  });
  const page = (path: string, body?: () => ReactNode) =>
    createRoute({
      getParentRoute: () => manager,
      path,
      component: () => (
        <main>
          <h1>page {path}</h1>
          {body?.()}
        </main>
      ),
    });
  router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/", component: () => <h1>home</h1> }),
      createRoute({
        getParentRoute: () => root,
        path: "/signup",
        component: () => <h1>signup</h1>,
      }),
      createRoute({ getParentRoute: () => root, path: "/privacy" }),
      createRoute({ getParentRoute: () => root, path: "/terms" }),
      login,
      manager.addChildren([
        page("pass"),
        page("people", () => <AccountButton />),
        page("money"),
        page("schedule"),
        page("plan"),
      ]),
    ]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  render(<RouterProvider router={router} />);
}

const loc = () => router.state.location;
const where = () => `${loc().pathname}${loc().searchStr}${loc().hash ? `#${loc().hash}` : ""}`;

async function signInThroughTheForm() {
  const email = await screen.findByLabelText("Email");
  fireEvent.change(email, { target: { value: "hal@example.com" } });
  fireEvent.change(screen.getByLabelText("Password", { exact: true }), {
    target: { value: "secret1" },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Sign in$/ }));
  await waitFor(() => expect(logIn).toHaveBeenCalledTimes(1));
}

beforeEach(() => {
  localStorage.clear();
  sess.reset(signedOut());
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("the /manager gate, signed out", () => {
  it("sends a deep link to /login carrying it as ?next, query and hash included", async () => {
    mount("/manager/money?helper=abc-123#pay");
    await waitFor(() => expect(loc().pathname).toBe("/login"));
    expect(loc().search).toEqual({ next: "/manager/money?helper=abc-123#pay" });
    // Replaced, not pushed: Back must not bounce through the gate again.
    expect(router.history.canGoBack()).toBe(false);
  });

  it("sends Today to a bare /login (no ?next for the default landing)", async () => {
    mount("/manager/pass");
    await waitFor(() => expect(loc().pathname).toBe("/login"));
    expect(loc().search).toEqual({});
    expect(loc().searchStr).toBe("");
  });

  it("sends Today with a query to a bare /login too", async () => {
    mount("/manager/pass?view=board");
    await waitFor(() => expect(loc().pathname).toBe("/login"));
    expect(loc().search).toEqual({});
  });

  it("carries the deep link when the session ends on its own (token expired)", async () => {
    sess.reset({ ...signedOut(), status: "authed" });
    mount("/manager/schedule?tab=events&day=2026-12-03");
    expect(await screen.findByRole("heading", { name: "page schedule" })).toBeTruthy();
    act(() => sess.set({ status: "anon" }));
    await waitFor(() => expect(loc().pathname).toBe("/login"));
    expect(loc().search).toEqual({ next: "/manager/schedule?tab=events&day=2026-12-03" });
  });

  it("carries the deep link through the needs-setup screen as well", async () => {
    sess.reset(signedOut("needs_bootstrap"));
    mount("/manager/people");
    await waitFor(() => expect(loc().pathname).toBe("/login"));
    expect(loc().search).toEqual({ next: "/manager/people" });
  });
});

describe("signing in", () => {
  it("lands on the deep link it was sent from, and replaces /login", async () => {
    mount("/manager/money?helper=abc-123#pay");
    await waitFor(() => expect(loc().pathname).toBe("/login"));
    await signInThroughTheForm();
    await waitFor(() => expect(loc().pathname).toBe("/manager/money"));
    expect(where()).toBe("/manager/money?helper=abc-123#pay");
    expect(await screen.findByRole("heading", { name: "page money" })).toBeTruthy();
    expect(router.history.canGoBack()).toBe(false);
  });

  it("lands on Today with no ?next", async () => {
    mount("/login");
    await signInThroughTheForm();
    await waitFor(() => expect(loc().pathname).toBe("/manager/pass"));
  });

  it("lands on the deep link after finishing setup", async () => {
    sess.reset(signedOut("needs_bootstrap"));
    mount("/manager/schedule?tab=events");
    const name = await screen.findByLabelText("Your name");
    fireEvent.change(name, { target: { value: "Hal Rosa" } });
    fireEvent.click(screen.getByRole("button", { name: "Finish setup" }));
    await waitFor(() => expect(finishBootstrap).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(loc().pathname).toBe("/manager/schedule"));
    expect(where()).toBe("/manager/schedule?tab=events");
  });

  it("goes straight to a valid ?next when already signed in", async () => {
    sess.reset({ ...signedOut(), status: "authed" });
    mount(`/login?next=${encodeURIComponent("/manager/people?tab=stations")}`);
    await waitFor(() => expect(loc().pathname).toBe("/manager/people"));
    expect(where()).toBe("/manager/people?tab=stations");
  });

  it.each([
    "//evil.com",
    "/\\evil.com",
    "https://evil.com/manager/pass",
    "javascript:alert(1)",
    "/manager/../../login",
    "/manager/%2e%2e/login",
    "/manager/..%2f..%2flogin",
    "/manager//evil.com",
    "/manager/pass@evil.com",
    "/manager/%252f%252fevil.com",
    "/manager/∕∕evil.com",
    "/manager/pass%0d%0aSet-Cookie:x=1",
    "/login?next=/manager/people",
    "/managerevil",
    "/manager",
    // In-app shape, but no such page: Today, not the not-found screen.
    "/manager/nope",
    "/manager/pass/extra",
  ])("lands on Today, never elsewhere, for ?next=%j", async (hostile) => {
    mount(`/login?next=${encodeURIComponent(hostile)}`);
    await screen.findByLabelText("Email");
    await signInThroughTheForm();
    await waitFor(() => expect(loc().pathname).toBe("/manager/pass"));
    expect(where()).toBe("/manager/pass");
  });

  it.each([
    [
      "the six other redirect names",
      "redirect=/manager/people&returnTo=/manager/people&return_to=/manager/people&returnUrl=/manager/people&callbackUrl=/manager/people&continue=/manager/people",
    ],
    ["a number", "next=42"],
    ["a JSON object", `next=${encodeURIComponent('{"pathname":"/manager/people"}')}`],
    ["a JSON array", `next=${encodeURIComponent('["/manager/people"]')}`],
    ["an empty value", "next="],
    ["10,000 characters", `next=${encodeURIComponent(`/manager/${"a".repeat(10_000)}`)}`],
  ])("lands on Today for %s", async (_name, query) => {
    mount(`/login?${query}`);
    await signInThroughTheForm();
    await waitFor(() => expect(loc().pathname).toBe("/manager/pass"));
    expect(where()).toBe("/manager/pass");
  });
});

describe("/login's own search params still work", () => {
  it("?mode=signup still goes to /signup, with a ?next alongside", async () => {
    mount(`/login?mode=signup&next=${encodeURIComponent("/manager/people")}`);
    await waitFor(() => expect(loc().pathname).toBe("/signup"));
  });

  it("?sent=true still shows the confirmation notice with a ?next alongside", async () => {
    mount(`/login?sent=true&next=${encodeURIComponent("/manager/people")}`);
    expect((await screen.findByRole("status")).textContent).toContain(
      "We sent a confirmation link",
    );
    await signInThroughTheForm();
    await waitFor(() => expect(loc().pathname).toBe("/manager/people"));
  });
});

describe("Log out", () => {
  it("goes to a bare /login from a deep page, with no ?next, and signing back in lands on Today", async () => {
    sess.reset({ ...signedOut(), status: "authed" });
    mount("/manager/people?tab=stations");
    fireEvent.click(await screen.findByRole("button", { name: "Account" }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Log out" }));
    const confirm = await screen.findByRole("dialog", { name: "Log out" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Log out" }));
    expect(logOut).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(loc().pathname).toBe("/login"));
    // Let any late effect from the gate land before looking.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(loc().pathname).toBe("/login");
    expect(loc().search).toEqual({});
    expect(loc().searchStr).toBe("");
    await signInThroughTheForm();
    await waitFor(() => expect(loc().pathname).toBe("/manager/pass"));
  });
});
