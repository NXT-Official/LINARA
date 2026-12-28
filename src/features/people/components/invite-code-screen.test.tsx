// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setHouseholdTimeZone } from "@/lib/time";

import type { Invite } from "../people.types";
import { InviteCodeScreen } from "./invite-code-screen";

const invite: Invite = {
  id: "h-1",
  code: "K7PQ2MXA",
  name: "Rosa",
  station: "Cook",
  employment: "live-out",
  shiftStart: "06:00",
  shiftEnd: "19:00",
  shift: "6:00 AM – 7:00 PM",
  restDay: "Sunday",
  wagePHP: 12500,
  phone: "09175551234",
  createdAt: 0,
  createdBy: "Ben",
  status: "pending",
  flags: [],
};

const writeText = vi.fn();
beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("InviteCodeScreen", () => {
  it("shows the code and the terms it was made with", () => {
    render(<InviteCodeScreen invite={invite} onClose={() => {}} />);
    expect(screen.getByTestId("invite-code").textContent).toBe("K7PQ2MXA");
    expect(screen.getByText("Cook")).toBeTruthy();
    // HR is hidden (lib/hr-section.ts): the wage on record never shows here.
    expect(document.body.textContent).not.toMatch(/12,500|₱|wage/i);
    expect(screen.getByText(/09175551234/)).toBeTruthy();
  });

  it("copies the exact code and says so, then goes back to Copy code", async () => {
    vi.useFakeTimers();
    render(<InviteCodeScreen invite={invite} onClose={() => {}} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    });
    expect(writeText).toHaveBeenCalledWith("K7PQ2MXA");
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole("button", { name: "Copy code" })).toBeTruthy();
  });

  it("keeps the code on screen when the clipboard refuses", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    render(<InviteCodeScreen invite={invite} onClose={() => {}} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    });
    expect(screen.queryByRole("button", { name: "Copied" })).toBeNull();
    expect(screen.getByTestId("invite-code").textContent).toBe("K7PQ2MXA");
  });

  it("clears its pending timer when it is closed right after a copy", async () => {
    vi.useFakeTimers();
    const { unmount } = render(<InviteCodeScreen invite={invite} onClose={() => {}} />);
    const before = vi.getTimerCount();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy code" }));
    });
    expect(vi.getTimerCount()).toBe(before + 1);
    unmount();
    expect(vi.getTimerCount()).toBe(before);
  });

  it("closes from Done and from the close button, and on Escape", () => {
    const onClose = vi.fn();
    render(<InviteCodeScreen invite={invite} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("shows a very long unbroken code without dropping characters", () => {
    const code = "ABCDEFGH".repeat(8);
    render(<InviteCodeScreen invite={{ ...invite, code }} onClose={() => {}} />);
    expect(screen.getByTestId("invite-code").textContent).toBe(code);
  });

  it("says when the code expires, counting days on the household's clock", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T04:00:00Z"));
    setHouseholdTimeZone("UTC");
    try {
      render(
        <InviteCodeScreen
          invite={{ ...invite, expiresAt: "2026-12-09T04:00:00Z" }}
          onClose={() => {}}
        />,
      );
      expect(screen.getByText("This code expires in 7 days.")).toBeTruthy();
    } finally {
      setHouseholdTimeZone(null);
    }
  });

  it("says nothing about expiry when there is none or the database has no such column", () => {
    const { rerender } = render(
      <InviteCodeScreen invite={{ ...invite, expiresAt: null }} onClose={() => {}} />,
    );
    expect(screen.queryByText(/expires|expired/i)).toBeNull();
    rerender(<InviteCodeScreen invite={invite} onClose={() => {}} />);
    expect(screen.queryByText(/expires|expired/i)).toBeNull();
  });
});
