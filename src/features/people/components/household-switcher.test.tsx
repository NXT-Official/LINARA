// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

let store: { session: Record<string, unknown>; invites: { invites: unknown[] } };
vi.mock("@/features/dashboard/app-store-context", async (orig) => ({
  ...(await orig<typeof import("@/features/dashboard/app-store-context")>()),
  useAppStores: () => store,
}));

import { HouseholdSwitcher } from "./household-switcher";

type H = { id: string; name: string; role: string; isCurrent: boolean };
const HOUSEHOLDS: H[] = [
  { id: "h1", name: "My Household", role: "primary_manager", isCurrent: true },
  { id: "h2", name: "Lola's House", role: "co_manager", isCurrent: false },
];

function setup(over: Record<string, unknown> = {}) {
  const switchHousehold = vi.fn(() => new Promise<void>(() => {}));
  store = {
    invites: { invites: [] },
    session: {
      admins: [],
      multiManager: true,
      households: HOUSEHOLDS,
      householdName: "My Household",
      adminType: "primary",
      token: "tok",
      switchHousehold,
      joinHousehold: vi.fn(),
      createHousehold: vi.fn(),
      ...over,
    },
  };
  render(<HouseholdSwitcher />);
  return { switchHousehold };
}
const openSheet = () => fireEvent.click(screen.getByRole("button", { name: /^Household: / }));

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("HouseholdSwitcher sheet", () => {
  it("opens 'Your households' with the current one marked and a row per household", () => {
    setup();
    openSheet();
    const sheet = screen.getByRole("dialog", { name: "Your households" });
    expect(within(sheet).getByText("Switch to another home")).toBeTruthy();
    const current = within(sheet).getByRole("button", { name: /My Household/ });
    expect(current.getAttribute("aria-current")).toBe("true");
    expect(within(current).getByText("Current household")).toBeTruthy();
    const other = within(sheet).getByRole("button", { name: /Lola's House/ });
    expect(other.hasAttribute("aria-current")).toBe(false);
    expect(within(other).getByText("Co-manager")).toBeTruthy();
  });

  it("switches once on a double tap and closes the sheet", async () => {
    const { switchHousehold } = setup();
    openSheet();
    const row = screen.getByRole("button", { name: /Lola's House/ });
    fireEvent.click(row);
    fireEvent.click(row);
    expect(switchHousehold).toHaveBeenCalledTimes(1);
    expect(switchHousehold).toHaveBeenCalledWith("h2");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("refuses a second switch while the first is still pending", async () => {
    const { switchHousehold } = setup({
      households: [
        ...HOUSEHOLDS,
        { id: "h3", name: "Beach Flat", role: "primary_manager", isCurrent: false },
      ],
    });
    openSheet();
    fireEvent.click(screen.getByRole("button", { name: /Lola's House/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    openSheet();
    fireEvent.click(screen.getByRole("button", { name: /Beach Flat/ }));
    expect(switchHousehold).toHaveBeenCalledTimes(1);
    expect(switchHousehold).toHaveBeenCalledWith("h2");
  });

  it("ignores a tap on the current household but still closes", async () => {
    const { switchHousehold } = setup();
    openSheet();
    fireEvent.click(screen.getByRole("button", { name: /My Household/ }));
    expect(switchHousehold).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("reports a rejected switch and is not left stuck", async () => {
    const switchHousehold = vi
      .fn()
      .mockRejectedValueOnce(new Error("Couldn't switch"))
      .mockImplementation(() => new Promise<void>(() => {}));
    setup({ switchHousehold });
    openSheet();
    fireEvent.click(screen.getByRole("button", { name: /Lola's House/ }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't switch"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // The pill works again and a retry goes through.
    openSheet();
    const retry = screen.getByRole("button", { name: /Lola's House/ });
    expect((retry as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(retry);
    expect(switchHousehold).toHaveBeenCalledTimes(2);
  });

  it("offers 'Create a new household' only to a primary manager", () => {
    setup();
    openSheet();
    expect(screen.getByRole("button", { name: "Create a new household" })).toBeTruthy();
    cleanup();
    setup({
      households: [
        { id: "h1", name: "A", role: "co_manager", isCurrent: true },
        { id: "h2", name: "B", role: "remote_admin", isCurrent: false },
      ],
    });
    openSheet();
    expect(screen.queryByRole("button", { name: "Create a new household" })).toBeNull();
    expect(screen.getByRole("button", { name: "Join with a code" })).toBeTruthy();
  });

  it("opens the new-household dialog and the join dialog from their rows", async () => {
    setup();
    openSheet();
    fireEvent.click(screen.getByRole("button", { name: "Create a new household" }));
    expect(await screen.findByRole("heading", { name: "New household" })).toBeTruthy();
    cleanup();
    setup();
    openSheet();
    fireEvent.click(screen.getByRole("button", { name: "Join with a code" }));
    expect(await screen.findByRole("heading", { name: "Join a household" })).toBeTruthy();
  });

  it("opens the join dialog with a code carried over from sign-up", async () => {
    window.localStorage.setItem("linara_pending_manager_code", "ABCD2345");
    setup();
    expect(await screen.findByRole("heading", { name: "Join a household" })).toBeTruthy();
    expect((screen.getByPlaceholderText(/letters and numbers/i) as HTMLInputElement).value).toBe(
      "ABCD2345",
    );
  });

  it("truncates a very long household name in its row", () => {
    const long = "Villa ".repeat(60).trim();
    setup({ households: [{ id: "h1", name: long, role: "primary_manager", isCurrent: true }] });
    openSheet();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(long).className).toContain("truncate");
  });

  it("is a plain, non-interactive pill with one household that cannot switch", () => {
    setup({ multiManager: false, households: [] });
    expect(screen.getByText("My Household")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("HouseholdSwitcher focus handoff and switching", () => {
  const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));
  const pillButton = () => screen.getByRole("button", { name: /^Household: / });

  it.each([
    ["Join with a code", "Join a household"],
    ["Create a new household", "New household"],
  ])("keeps focus in the %s dialog and Cancel returns it to the pill", async (row, heading) => {
    setup();
    const pill = pillButton();
    pill.focus();
    fireEvent.click(pill);
    const sheet = await screen.findByRole("dialog", { name: "Your households" });
    const button = within(sheet).getByRole("button", { name: row });
    button.focus();
    fireEvent.click(button);
    await screen.findByRole("heading", { name: heading });
    await tick();
    const dialogs = screen.getAllByRole("dialog");
    expect(dialogs).toHaveLength(1);
    expect(dialogs[0].contains(document.activeElement)).toBe(true);
    fireEvent.click(within(dialogs[0]).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(pill);
  });

  it("opens nothing when the sheet closes with Escape or the backdrop", async () => {
    setup();
    const pill = pillButton();
    pill.focus();
    fireEvent.click(pill);
    const sheet = await screen.findByRole("dialog");
    fireEvent.keyDown(sheet, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await tick();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(pill);
  });

  it("does not open a stale dialog after a row tap was followed by a plain close", async () => {
    setup();
    openSheet();
    // Open Join, cancel, then open the sheet and Escape it: still nothing.
    fireEvent.click(screen.getByRole("button", { name: "Join with a code" }));
    const join = await screen.findByRole("dialog", { name: /Join a household/ });
    fireEvent.click(within(join).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    openSheet();
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await tick();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("disables the create and join rows while a switch is in flight, and opens nothing", async () => {
    const { switchHousehold } = setup();
    openSheet();
    fireEvent.click(screen.getByRole("button", { name: /Lola's House/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(switchHousehold).toHaveBeenCalledTimes(1);
    openSheet();
    const create = screen.getByRole("button", { name: "Create a new household" });
    const join = screen.getByRole("button", { name: "Join with a code" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    expect((join as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(create);
    fireEvent.click(join);
    await tick();
    expect(screen.queryByRole("heading", { name: "New household" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Join a household" })).toBeNull();
  });

  it("marks the pill busy while switching, and not otherwise", async () => {
    setup();
    expect(pillButton().getAttribute("aria-busy")).toBe("false");
    openSheet();
    fireEvent.click(screen.getByRole("button", { name: /Lola's House/ }));
    await waitFor(() => expect(pillButton().getAttribute("aria-busy")).toBe("true"));
  });

  it("gives the sheet a named close button", async () => {
    setup();
    openSheet();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
