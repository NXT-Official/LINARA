// @vitest-environment jsdom
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));

let store: { session: Record<string, unknown> };
vi.mock("@/features/dashboard/app-store-context", async (orig) => ({
  ...(await orig<typeof import("@/features/dashboard/app-store-context")>()),
  useAppStores: () => store,
}));
let owner = true;
let live = true;
vi.mock("@/features/plan/plan.store", async (orig) => {
  const real = await orig<typeof import("@/features/plan/plan.store")>();
  return {
    ...real,
    usePlan: () => ({
      ...real.getPlanState(),
      owner,
      live,
      subscription: { ...real.getPlanState().subscription, planId: "free" },
    }),
  };
});

let chatAvailable = true;
const openChat = vi.fn();
vi.mock("@/features/support/open-support-chat", () => ({
  supportChatAvailable: () => chatAvailable,
  openManagerSupportChat: (token: string | null, label: string) => openChat(token, label),
}));

import { mockMatchMedia } from "@/test/match-media";

import { AccountButton } from "./account-sheet";

window.scrollTo = () => {};
const token = (email: string) =>
  `h.${Buffer.from(JSON.stringify({ email })).toString("base64url")}.s`;

let router: ReturnType<typeof createRouter>;
async function setup(sessionOver: Record<string, unknown> = {}) {
  const logOut = vi.fn();
  store = {
    session: {
      token: token("hal.rosa@gmail.com"),
      currentAdmin: { name: "Hal Rosa" },
      adminType: "primary",
      logOut,
      ...sessionOver,
    },
  };
  const root = createRootRoute({ component: () => <AccountButton /> });
  const paths = ["/manager/plan", "/login", "/privacy", "/terms"];
  const children = paths.map((p) => createRoute({ getParentRoute: () => root, path: p }));
  router = createRouter({
    routeTree: root.addChildren([
      createRoute({ getParentRoute: () => root, path: "/" }),
      ...children,
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(<RouterProvider router={router} />);
  const opener = await screen.findByRole("button", { name: "Account" });
  // Real focus on the opener, as a keyboard or tap user has it.
  opener.focus();
  fireEvent.click(opener);
  return { logOut, opener, sheet: await screen.findByRole("dialog") };
}

beforeEach(() => {
  owner = true;
  live = true;
  chatAvailable = true;
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AccountButton and sheet", () => {
  it("shows who is signed in", async () => {
    const { sheet } = await setup();
    expect(within(sheet).getByText("Hal Rosa")).toBeTruthy();
    expect(within(sheet).getByText("hal.rosa@gmail.com")).toBeTruthy();
    expect(within(sheet).getByText("HR")).toBeTruthy();
  });

  it("copes with no name and no readable email", async () => {
    const { sheet } = await setup({ currentAdmin: null, token: "garbage" });
    expect(within(sheet).getByText("?")).toBeTruthy();
    expect(within(sheet).queryByText(/@/)).toBeNull();
  });

  it("shows the plan row, with a See plans link, to the account that owns the plan", async () => {
    const { sheet } = await setup();
    expect(within(sheet).getByText("Your plan: Free")).toBeTruthy();
    const link = within(sheet).getByRole("link", { name: "See plans" });
    expect(link.getAttribute("href")).toBe("/manager/plan");
    fireEvent.click(link);
    await waitFor(() => expect(router.state.location.pathname).toBe("/manager/plan"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows no plan row at all to an account that does not own the plan", async () => {
    owner = false;
    const { sheet } = await setup();
    expect(within(sheet).queryByText(/Your plan/)).toBeNull();
    expect(within(sheet).queryByRole("link", { name: "See plans" })).toBeNull();
    // The rest of the sheet is still there.
    expect(within(sheet).getByRole("button", { name: "Log out" })).toBeTruthy();
  });

  it("has a language picker that names the current language", async () => {
    const { sheet } = await setup();
    const select = within(sheet).getByRole("combobox", { name: /Language: English/ });
    expect(select.querySelectorAll("option")).toHaveLength(5);
  });

  it("opens both legal pages from the privacy row", async () => {
    const { sheet } = await setup();
    const row = within(sheet).getByRole("button", { name: "Privacy policy and terms" });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(row);
    expect(row.getAttribute("aria-expanded")).toBe("true");
    expect(within(sheet).getByRole("link", { name: "Privacy policy" }).getAttribute("href")).toBe(
      "/privacy",
    );
    expect(within(sheet).getByRole("link", { name: "Terms of service" }).getAttribute("href")).toBe(
      "/terms",
    );
  });

  it("opens the support chat for the signed-in manager, after the sheet has closed", async () => {
    const { sheet } = await setup();
    fireEvent.click(within(sheet).getByRole("button", { name: "Chat with support" }));
    expect(openChat).not.toHaveBeenCalled(); // the sheet closes first; the chat opens after
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(openChat).toHaveBeenCalledTimes(1));
    expect(openChat).toHaveBeenCalledWith(token("hal.rosa@gmail.com"), "Chat with support");
    expect(router.state.location.pathname).toBe("/");
  });

  it("opens the chat once on a double tap", async () => {
    const { sheet } = await setup();
    const row = within(sheet).getByRole("button", { name: "Chat with support" });
    fireEvent.click(row);
    fireEvent.click(row);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(openChat).toHaveBeenCalled());
    expect(openChat).toHaveBeenCalledTimes(1);
  });

  it("does not open the chat on a later close after a log out tap was cancelled", async () => {
    const { sheet } = await setup();
    fireEvent.click(within(sheet).getByRole("button", { name: "Log out" }));
    await screen.findByRole("dialog", { name: "Log out" });
    expect(openChat).not.toHaveBeenCalled();
  });

  it("has no chat row when the build has no support chat", async () => {
    chatAvailable = false;
    const { sheet } = await setup();
    expect(within(sheet).queryByRole("button", { name: "Chat with support" })).toBeNull();
  });

  it("asks before logging out, and Cancel stays signed in", async () => {
    const { logOut, sheet } = await setup();
    fireEvent.click(within(sheet).getByRole("button", { name: "Log out" }));
    expect(logOut).not.toHaveBeenCalled();
    const confirm = await screen.findByRole("dialog", { name: "Log out" });
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(logOut).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/");
  });

  it("draws the log out dialog: icon, heading, two muted lines, Cancel and Log out side by side", async () => {
    const { sheet } = await setup();
    fireEvent.click(within(sheet).getByRole("button", { name: "Log out" }));
    const confirm = await screen.findByRole("dialog", { name: "Log out" });
    expect(within(confirm).getByRole("heading", { name: "Log out" })).toBeTruthy();
    expect(within(confirm).getByText("Are you sure you want to log out?")).toBeTruthy();
    expect(
      within(confirm).getByText("You'll need your email and password to sign back in."),
    ).toBeTruthy();
    const cancel = within(confirm).getByRole("button", { name: "Cancel" });
    const go = within(confirm).getByRole("button", { name: "Log out" });
    expect(cancel.parentElement).toBe(go.parentElement);
    expect(cancel.className).toContain("flex-1");
    expect(go.className).toContain("flex-1");
    // A centred card, not a bottom sheet.
    expect(confirm.parentElement!.className).toContain("items-center");
    expect(confirm.parentElement!.className).not.toContain("items-end");
  });

  it("logs out once, and goes to /login, even on a double tap of the confirm", async () => {
    const { logOut, sheet } = await setup();
    fireEvent.click(within(sheet).getByRole("button", { name: "Log out" }));
    const confirm = await screen.findByRole("dialog", { name: "Log out" });
    const go = within(confirm).getByRole("button", { name: "Log out" });
    fireEvent.click(go);
    fireEvent.click(go);
    expect(logOut).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(router.state.location.pathname).toBe("/login"));
  });
  describe("plan row before the real plan is known", () => {
    it("shows a co-manager no row before the plan loads (sample state says owner)", async () => {
      live = false;
      owner = true;
      const { sheet } = await setup({ adminType: "co" });
      expect(within(sheet).queryByRole("link", { name: "See plans" })).toBeNull();
      expect(within(sheet).queryByText(/Your plan/)).toBeNull();
    });

    it("shows a remote admin no row when the plan never loads", async () => {
      live = false;
      owner = true;
      const { sheet } = await setup({ adminType: "remote" });
      expect(within(sheet).queryByRole("link", { name: "See plans" })).toBeNull();
    });

    it("shows a signed-out-ish session with no admin type no row", async () => {
      live = false;
      const { sheet } = await setup({ adminType: null });
      expect(within(sheet).queryByRole("link", { name: "See plans" })).toBeNull();
    });

    it("shows the main manager the row before load, but not the sample plan's name", async () => {
      live = false;
      const { sheet } = await setup();
      expect(within(sheet).getByRole("link", { name: "See plans" })).toBeTruthy();
      expect(within(sheet).queryByText(/Your plan/)).toBeNull();
      expect(within(sheet).queryByText(/Free/)).toBeNull();
    });

    it("shows the main manager the real plan name once loaded", async () => {
      const { sheet } = await setup();
      expect(within(sheet).getByText("Your plan: Free")).toBeTruthy();
    });

    it("trusts the loaded owner flag over the admin type", async () => {
      owner = false;
      const { sheet } = await setup({ adminType: "primary" });
      expect(within(sheet).queryByRole("link", { name: "See plans" })).toBeNull();
    });
  });

  describe("focus handoff from the sheet to the log-out confirm", () => {
    it("keeps focus inside the confirm after it opens, and Cancel returns it to Account", async () => {
      const { sheet, opener } = await setup();
      const row = within(sheet).getByRole("button", { name: "Log out" });
      row.focus();
      fireEvent.click(row);
      const confirm = await screen.findByRole("dialog", { name: "Log out" });
      // Let the sheet's unmount timeout (and its focus return) run.
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.getAllByRole("dialog")).toHaveLength(1);
      expect(confirm.contains(document.activeElement)).toBe(true);
      fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.activeElement).toBe(opener);
    });

    it("opens nothing when the sheet is closed with Escape", async () => {
      const { sheet, opener } = await setup();
      fireEvent.keyDown(sheet, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(opener);
    });

    it("does not carry a log-out tap over into a later Escape close", async () => {
      const { sheet, opener } = await setup();
      fireEvent.click(within(sheet).getByRole("button", { name: "Log out" }));
      const confirm = await screen.findByRole("dialog", { name: "Log out" });
      fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      fireEvent.click(opener);
      const again = await screen.findByRole("dialog");
      fireEvent.keyDown(again, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  it("gives the sheet a close button that has a name", async () => {
    const { sheet } = await setup();
    const close = within(sheet).getByRole("button", { name: "Close" });
    fireEvent.click(close);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("the account menu as a popover (desktop width)", () => {
  const original = window.matchMedia;
  beforeEach(() => {
    mockMatchMedia(true);
  });
  afterEach(() => {
    window.matchMedia = original;
  });

  it("hangs under the account button, right-aligned, with the same contents and a named dialog", async () => {
    const { sheet } = await setup();
    // Positioned by the button, not the phone's bottom edge.
    await waitFor(() => expect(sheet.style.top).not.toBe(""));
    expect(sheet.style.right).not.toBe("");
    expect(sheet.style.left).toBe("");
    expect(within(sheet).getByText("Hal Rosa")).toBeTruthy();
    expect(within(sheet).getByRole("button", { name: "Log out" })).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Account" })).toBe(sheet);
  });

  it("opens the log out confirm only after the popover has closed and returned focus", async () => {
    const { sheet, opener } = await setup();
    const row = within(sheet).getByRole("button", { name: "Log out" });
    row.focus();
    fireEvent.click(row);
    const confirm = await screen.findByRole("dialog", { name: "Log out" });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(confirm.contains(document.activeElement)).toBe(true);
    fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it("logs out once on a double tap of the confirm, and Escape on the popover opens nothing", async () => {
    const first = await setup();
    fireEvent.keyDown(first.sheet, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(first.opener);
    fireEvent.click(first.opener);
    const again = await screen.findByRole("dialog");
    fireEvent.click(within(again).getByRole("button", { name: "Log out" }));
    const confirm = await screen.findByRole("dialog", { name: "Log out" });
    const go = within(confirm).getByRole("button", { name: "Log out" });
    fireEvent.click(go);
    fireEvent.click(go);
    expect(first.logOut).toHaveBeenCalledTimes(1);
  });

  it("closes on a tap of the backdrop and returns focus to the account button", async () => {
    const { opener } = await setup();
    const overlay = document.querySelector("[data-state='open'].fixed.inset-0") as HTMLElement;
    await new Promise((r) => setTimeout(r, 10));
    fireEvent.pointerDown(overlay);
    fireEvent.click(overlay);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });
});
