// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Helper } from "@/features/people/people.types";

import {
  decideRestOffRequestFn,
  getRestOwedBalanceFn,
  listRestOffRequestsFn,
  type RestOffRequestRow,
} from "../rest-off.actions";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../rest-off.actions", () => ({
  decideRestOffRequestFn: vi.fn(),
  getRestOwedBalanceFn: vi.fn(),
  listRestOffRequestsFn: vi.fn(),
}));

import { toast } from "sonner";

import { RestOffRequests } from "./rest-off-requests";

const list = vi.mocked(listRestOffRequestsFn);
const balance = vi.mocked(getRestOwedBalanceFn);
const decide = vi.mocked(decideRestOffRequestFn);

const helper = { id: "h1", name: "Rosa Reyes", short: "Rosa", initials: "RR" } as Helper;
const row = (over: Partial<RestOffRequestRow> = {}): RestOffRequestRow => ({
  id: "r1",
  helper_id: "h1",
  rest_date: "2026-12-05",
  start_time: "09:00:00",
  end_time: "13:00:00",
  minutes: 240,
  note: null,
  status: "pending",
  decline_reason: null,
  decided_at: null,
  created_at: "2026-12-01T00:00:00Z",
  ...over,
});

// Radix popper (the Learn More bubbles) needs ResizeObserver, which jsdom lacks.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

beforeEach(() => {
  balance.mockResolvedValue({ minutes: 600 } as never);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const show = (onDecided = vi.fn()) =>
  render(<RestOffRequests helper={helper} token="t" ready onDecided={onDecided} />);

describe("RestOffRequests", () => {
  it("shows the rest owed and the empty state when there are no requests", async () => {
    list.mockResolvedValue([]);
    show();
    expect(await screen.findByText("10h")).toBeTruthy();
    expect(
      screen.getByText("No time-off requests. Rosa can ask for time-off in their own app."),
    ).toBeTruthy();
    expect(screen.queryByText(/waiting/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Approve|Decline/ })).toBeNull();
  });

  it("shows nothing for no member", () => {
    list.mockResolvedValue([]);
    const { container } = render(<RestOffRequests helper={null} token="t" ready />);
    expect(container.textContent).toBe("");
  });

  it("ignores another member's requests", async () => {
    list.mockResolvedValue([row({ helper_id: "other", id: "x" })]);
    show();
    await screen.findByText("10h");
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("approve sends the decision once, even on a double tap, and refreshes the page", async () => {
    list.mockResolvedValue([row()]);
    let release: (v: { balanceAfter: number }) => void = () => {};
    decide.mockReturnValue(new Promise((r) => (release = r)) as never);
    const onDecided = vi.fn();
    show(onDecided);
    const approve = await screen.findByRole("button", { name: "Approve" });
    fireEvent.click(approve);
    fireEvent.click(approve);
    expect((screen.getByRole("button", { name: "Decline" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    release({ balanceAfter: 360 });
    await waitFor(() => expect(onDecided).toHaveBeenCalledTimes(1));
    expect(decide).toHaveBeenCalledTimes(1);
    expect(decide).toHaveBeenCalledWith({
      data: { token: "t", requestId: "r1", decision: "approved" },
    });
  });

  it("decline sends 'declined'", async () => {
    list.mockResolvedValue([row()]);
    decide.mockResolvedValue({ balanceAfter: 600 } as never);
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Decline" }));
    await waitFor(() =>
      expect(decide).toHaveBeenCalledWith({
        data: { token: "t", requestId: "r1", decision: "declined" },
      }),
    );
    expect(toast.success).toHaveBeenCalledWith("Request declined.");
  });

  it("a refused approval shows the reason and re-enables the buttons", async () => {
    list.mockResolvedValue([row()]);
    decide.mockRejectedValue(new Error("Not enough rest owed"));
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Not enough rest owed"));
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
  });

  it("a failed load leaves the card on screen, with the balance still unknown", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    list.mockRejectedValue(new Error("offline"));
    show();
    expect(await screen.findByText("…")).toBeTruthy();
    // The balance is unknown, so it must not claim "no requests" either.
    expect(screen.queryByText(/No time-off requests/)).toBeNull();
    await waitFor(() => expect(err).toHaveBeenCalled());
    err.mockRestore();
  });

  it("decided requests keep their reason and show a translated status chip", async () => {
    list.mockResolvedValue([
      row({ id: "a", status: "approved" }),
      row({ id: "b", status: "declined", decline_reason: "Short staffed 支払い" }),
      row({ id: "c", status: "cancelled" }),
    ]);
    show();
    expect(await screen.findByText("Approved")).toBeTruthy();
    expect(screen.getByText("Declined")).toBeTruthy();
    expect(screen.getByText("Cancelled")).toBeTruthy();
    expect(screen.getByText(/Short staffed 支払い/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("zero balance and a very long note still render", async () => {
    balance.mockResolvedValue({ minutes: 0 } as never);
    list.mockResolvedValue([row({ note: "x".repeat(500) })]);
    show();
    expect(await screen.findByText(`“${"x".repeat(500)}”`)).toBeTruthy();
    expect(await screen.findByText("0m")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
  });

  it("a pending request reads as date, duration, time and the member's note in quotes", async () => {
    list.mockResolvedValue([
      row({ rest_date: "2026-11-21", minutes: 240, note: "Visiting my sister" }),
    ]);
    show();
    expect(await screen.findByText("Sat, Nov 21 · 4h")).toBeTruthy();
    expect(screen.getByText("“Visiting my sister”")).toBeTruthy();
    expect(screen.getByText("1 waiting")).toBeTruthy();
  });

  it("counts every waiting request, and ignores decided ones in the count", async () => {
    list.mockResolvedValue([
      row({ id: "a" }),
      row({ id: "b", rest_date: "2026-12-06" }),
      row({ id: "c", status: "approved" }),
    ]);
    show();
    expect(await screen.findByText("2 waiting")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Approve" })).toHaveLength(2);
  });

  it("shows the green pill only when rest was added this month", async () => {
    list.mockResolvedValue([]);
    const { rerender } = render(
      <RestOffRequests helper={helper} token="t" ready addedThisMonthMin={210} />,
    );
    expect(await screen.findByText("+3h 30m this month")).toBeTruthy();
    rerender(<RestOffRequests helper={helper} token="t" ready addedThisMonthMin={0} />);
    expect(screen.queryByText(/this month/)).toBeNull();
    rerender(<RestOffRequests helper={helper} token="t" ready addedThisMonthMin={null} />);
    expect(screen.queryByText(/this month/)).toBeNull();
  });

  it("explains in a bubble that the member sees the same numbers", async () => {
    list.mockResolvedValue([]);
    show();
    await screen.findByText("10h");
    fireEvent.click(screen.getByRole("button", { name: "Learn More" }));
    expect(
      screen.getByText(
        "Rosa sees the same numbers in their own app. Only off-shift work adds rest here.",
      ),
    ).toBeTruthy();
  });

  it("renders the off-shift section after the requests", async () => {
    list.mockResolvedValue([]);
    render(<RestOffRequests helper={helper} token="t" ready offShift={<p>off shift here</p>} />);
    expect(await screen.findByText("off shift here")).toBeTruthy();
  });
});
