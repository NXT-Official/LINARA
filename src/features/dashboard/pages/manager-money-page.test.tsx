// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ScreenHeaderProvider, useScreenHeaderState } from "@/components/shared/screen-header";
import type { Helper } from "@/features/people/people.types";
import {
  decideRestOffRequestFn,
  getRestOwedBalanceFn,
  getRestOwedBalancesFn,
  listRestOffRequestsFn,
  type RestOffRequestRow,
} from "@/features/ledger/rest-off.actions";
import { getPayoutAccountFn } from "@/features/pay/payout-account.actions";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/supabase", () => ({ supabaseClient: {}, createAuthedClient: vi.fn() }));
vi.mock("@/hooks/use-mounted", () => ({ useMounted: () => true }));
vi.mock("@/features/ledger/rest-off.actions", () => ({
  decideRestOffRequestFn: vi.fn(),
  getRestOwedBalanceFn: vi.fn(),
  getRestOwedBalancesFn: vi.fn(),
  listRestOffRequestsFn: vi.fn(),
}));
vi.mock("@/features/pay/payout-account.actions", () => ({ getPayoutAccountFn: vi.fn() }));
vi.mock("@/features/pay/hooks/use-household-cutoff", () => ({
  useHouseholdCutoff: () => undefined,
}));
vi.mock("@/features/pay/hooks/use-unpaid-leave-due", () => ({
  useUnpaidLeaveDue: () => () => ({ deduction: 0 }),
}));

const stores = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("../app-store-context", () => ({ useAppStores: () => stores.current }));

import { ManagerMoneyPage } from "./manager-money-page";

const list = vi.mocked(listRestOffRequestsFn);
const balance = vi.mocked(getRestOwedBalanceFn);
const balances = vi.mocked(getRestOwedBalancesFn);
const decide = vi.mocked(decideRestOffRequestFn);
const account = vi.mocked(getPayoutAccountFn);

const helper = (id: string, short: string, station: string): Helper =>
  ({
    id,
    short,
    name: short,
    station,
    initials: short.slice(0, 1),
    paydayInterval: "semi_monthly",
    defaultResolution: null,
    effectiveResolution: "rest",
  }) as Helper;

const LOURDES = helper("a", "Lourdes", "Yaya");
const RUDY = helper("b", "Mang Rudy", "Driver");
const OUTSIDER = helper("x", "Shared Sam", "Cook");

const request = (over: Partial<RestOffRequestRow> = {}): RestOffRequestRow => ({
  id: "r1",
  helper_id: "a",
  rest_date: "2026-11-21",
  start_time: "09:00:00",
  end_time: "13:00:00",
  minutes: 240,
  note: "Visiting my sister",
  status: "pending",
  decline_reason: null,
  decided_at: null,
  created_at: "2026-11-01T00:00:00Z",
  ...over,
});

const setStores = (over: Record<string, unknown> = {}) => {
  stores.current = {
    employedHelpers: [LOURDES, RUDY],
    helpers: [LOURDES, RUDY, OUTSIDER],
    invites: { loaded: true, invites: [], refresh: vi.fn(async () => {}) },
    session: { token: "t", status: "authed", adminType: "primary" },
    ledger: { entries: [], updateEntry: vi.fn(), setHelperDefault: vi.fn(async () => {}) },
    payslips: { payslips: [] },
    payPeriods: { byHelper: {}, missed: () => [] },
    vales: { vales: [] },
    timeOff: { leave: [], reload: vi.fn() },
    ...over,
  };
};

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
  setStores();
  list.mockResolvedValue([request(), request({ id: "r2", helper_id: "a" })]);
  balances.mockResolvedValue({ a: 330, b: 0 });
  balance.mockResolvedValue({ minutes: 330 } as never);
  account.mockImplementation(async ({ data }) =>
    data.helperId === "b"
      ? { source: "none" }
      : {
          source: "helper",
          method: "PH_GCASH",
          accountName: "Lourdes Santos",
          accountNumber: "09171234567",
          qrUrl: null,
          updatedAt: "2026-10-01T00:00:00Z",
        },
  );
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

/** A stand-in for the top bar: the slot the header pieces portal into. */
function Bar() {
  const { setSlot } = useScreenHeaderState();
  return <header ref={setSlot} data-testid="header" />;
}

const show = (props: { focusHelperId?: string } = {}) => {
  const onOpenMember = vi.fn();
  const onCloseMember = vi.fn();
  const onUnknownMember = vi.fn();
  render(
    <ScreenHeaderProvider>
      <Bar />
      <ManagerMoneyPage
        focusHelperId={props.focusHelperId}
        onOpenMember={onOpenMember}
        onCloseMember={onCloseMember}
        onUnknownMember={onUnknownMember}
      />
    </ScreenHeaderProvider>,
  );
  return { onOpenMember, onCloseMember, onUnknownMember };
};

describe("the member list", () => {
  it("is titled Money in the header and counts waiting requests and missing accounts from the data", async () => {
    show();
    expect(
      await screen.findByText("2 time-off requests", { selector: "span.min-w-0" }),
    ).toBeTruthy();
    expect(screen.getByText("1 member needs a pay account")).toBeTruthy();
    expect(
      within(screen.getByTestId("header")).getByRole("heading", { name: "Money" }),
    ).toBeTruthy();
    expect(screen.getByText("5h 30m")).toBeTruthy();
    expect(screen.getByText("0m")).toBeTruthy();
  });

  it("names a member as People does (the name they claimed, in full), not the first word", async () => {
    const helperWithLongName = { ...LOURDES, name: "Ate Lourdes Santos", short: "Lourdes" };
    setStores({
      employedHelpers: [helperWithLongName, RUDY],
      invites: {
        loaded: true,
        invites: [{ id: "a", name: "Ate Lourdes Santos", claimedName: "Lourdes 王 Santos" }],
        refresh: vi.fn(async () => {}),
      },
    });
    show();
    expect(await screen.findByRole("button", { name: /Lourdes 王 Santos/ })).toBeTruthy();
    // Not claimed: the invite's name in full.
    expect(screen.getByRole("button", { name: /Mang Rudy/ })).toBeTruthy();
    // Search finds it by the claimed name.
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "王" } });
    expect(screen.queryByRole("button", { name: /Mang Rudy/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Lourdes 王 Santos/ })).toBeTruthy();
  });

  it("tapping a member asks to open that member's page", async () => {
    const { onOpenMember } = show();
    fireEvent.click(await screen.findByRole("button", { name: /Mang Rudy/ }));
    expect(onOpenMember).toHaveBeenCalledWith("b");
  });

  it("never lists or counts a member this household does not employ", async () => {
    list.mockResolvedValue([request({ helper_id: "x", id: "rx" })]);
    show();
    await screen.findByText("Lourdes");
    expect(screen.queryByText("Shared Sam")).toBeNull();
    expect(screen.queryByText(/time-off request/)).toBeNull();
    expect(balances).toHaveBeenCalledWith({ data: { token: "t", helperIds: ["a", "b"] } });
  });

  it("a failed read leaves the list on screen, says so, and invents no pills", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    list.mockRejectedValue(new Error("offline"));
    balances.mockRejectedValue(new Error("offline"));
    account.mockRejectedValue(new Error("offline"));
    show();
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /Some details couldn't be loaded/,
    );
    expect(screen.getByText("Lourdes")).toBeTruthy();
    expect(screen.queryByText("No GCash or Maya yet")).toBeNull();
    expect(screen.queryByText("0m")).toBeNull();
  });

  it("no members: the drawn empty state; still loading: not 'no members'", () => {
    setStores({ employedHelpers: [] });
    show();
    expect(screen.getByRole("heading", { name: "No members yet" })).toBeTruthy();
    cleanup();
    setStores({ employedHelpers: [], invites: { loaded: false, invites: [], refresh: vi.fn() } });
    show();
    expect(screen.queryByRole("heading", { name: "No members yet" })).toBeNull();
    expect(screen.getByLabelText("Loading members")).toBeTruthy();
  });
});

describe("a member's page, by search param", () => {
  it("opens on that member with the header, the three cards, and the same rest owed as the list", async () => {
    const { onCloseMember } = show({ focusHelperId: "a" });
    const header = within(screen.getByTestId("header"));
    expect(header.getByRole("heading", { name: "Lourdes" })).toBeTruthy();
    expect(header.getByText("Yaya Money")).toBeTruthy();
    expect(await screen.findByText("5h 30m")).toBeTruthy();
    expect(screen.getByText("Where to send Lourdes's pay")).toBeTruthy();
    expect(await screen.findByText("0917 •••• 567")).toBeTruthy();
    expect(screen.getByText("Lourdes's default")).toBeTruthy();
    expect(
      screen.getByText(
        "Off-shift work - " +
          new Intl.DateTimeFormat("en-PH", { month: "long" }).format(new Date()),
      ),
    ).toBeTruthy();
    fireEvent.click(header.getByRole("button", { name: "Back to members" }));
    expect(onCloseMember).toHaveBeenCalledTimes(1);
  });

  it("an id that does not exist falls back to the list, without an error", async () => {
    show({ focusHelperId: "does-not-exist" });
    expect(await screen.findByRole("button", { name: /Lourdes/ })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("an unknown id is dropped from the URL once members have loaded, exactly once", async () => {
    const { onUnknownMember } = show({ focusHelperId: "does-not-exist" });
    await screen.findByRole("button", { name: /Lourdes/ });
    expect(onUnknownMember).toHaveBeenCalledTimes(1);
  });

  it("does not drop an id while members are still loading (every id looks unknown then)", async () => {
    setStores({ employedHelpers: [], invites: { loaded: false, invites: [], refresh: vi.fn() } });
    const { onUnknownMember } = show({ focusHelperId: "a" });
    await Promise.resolve();
    expect(onUnknownMember).not.toHaveBeenCalled();
  });

  it("keeps the id in the URL for a real member, and when there is no id", async () => {
    const real = show({ focusHelperId: "a" });
    await screen.findByRole("button", { name: "Back to members" });
    expect(real.onUnknownMember).not.toHaveBeenCalled();
    cleanup();
    const none = show();
    await screen.findByRole("button", { name: /Lourdes/ });
    expect(none.onUnknownMember).not.toHaveBeenCalled();
  });

  it("an id from another household (or shared staff, not employed here) falls back to the list", async () => {
    show({ focusHelperId: "x" });
    expect(await screen.findByRole("button", { name: /Lourdes/ })).toBeTruthy();
    expect(screen.queryByText("Shared Sam")).toBeNull();
    expect(screen.queryByText("Where to send Shared Sam's pay")).toBeNull();
    expect(account).not.toHaveBeenCalledWith({ data: { token: "t", helperId: "x" } });
  });

  it("shows only that member's requests, and a member with none sees the drawn empty text", async () => {
    show({ focusHelperId: "b" });
    expect(
      await screen.findByText(
        "No time-off requests. Mang Rudy can ask for time-off in their own app.",
      ),
    ).toBeTruthy();
    expect(await screen.findByText(/hasn't added a GCash or Maya account/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("approve double tap decides once; decline is a separate decision", async () => {
    list.mockResolvedValue([request()]);
    let release: (v: { status: string; balanceAfter: number }) => void = () => {};
    decide.mockReturnValue(new Promise((r) => (release = r)) as never);
    show({ focusHelperId: "a" });
    const approve = await screen.findByRole("button", { name: "Approve" });
    fireEvent.click(approve);
    fireEvent.click(approve);
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    expect((screen.getByRole("button", { name: "Decline" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    release({ status: "approved", balanceAfter: 90 });
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));
    expect(decide).toHaveBeenCalledWith({
      data: { token: "t", requestId: "r1", decision: "approved" },
    });
  });

  it("decline double tap decides once", async () => {
    list.mockResolvedValue([request()]);
    decide.mockResolvedValue({ status: "declined", balanceAfter: 330 } as never);
    show({ focusHelperId: "a" });
    const decline = await screen.findByRole("button", { name: "Decline" });
    fireEvent.click(decline);
    fireEvent.click(decline);
    await waitFor(() => expect(decide).toHaveBeenCalled());
    expect(decide).toHaveBeenCalledTimes(1);
  });

  it("this month's off-shift work adds the pill and the rows from the member's own entries only", async () => {
    const now = Date.now();
    const entry = (id: string, helperId: string, title: string, autoMinutes: number) => ({
      id,
      helperId,
      sourceId: id,
      kind: "task" as const,
      title,
      startTs: now - 7_200_000,
      doneTs: now,
      autoMinutes,
      adjustMinutes: 0,
      resolution: "rest" as const,
      reason: "available" as const,
    });
    setStores({
      ledger: {
        entries: [entry("e1", "a", "Birthday party", 180), entry("e2", "b", "Not hers", 600)],
        updateEntry: vi.fn(),
        setHelperDefault: vi.fn(async () => {}),
      },
    });
    show({ focusHelperId: "a" });
    expect(await screen.findByText("+3h this month")).toBeTruthy();
    expect(screen.getByText("Birthday party")).toBeTruthy();
    expect(screen.queryByText("Not hers")).toBeNull();
  });
});
