import { describe, expect, it } from "vitest";

import { autoRolloverPending } from "./stale-day.logic";

const base = {
  boardDateKnown: true,
  canAutoRollover: true,
  deviceTodayIso: "2026-12-03",
  boardDayIso: "2026-12-02",
  settledForDay: null as string | null,
};

describe("autoRolloverPending: is the board's day about to move to today?", () => {
  it("is pending while a manager's board is a day behind and no attempt has ended", () => {
    expect(autoRolloverPending(base)).toBe(true);
  });

  it("is not pending before the stored board date is read (that wait is separate)", () => {
    expect(autoRolloverPending({ ...base, boardDateKnown: false })).toBe(false);
  });

  it("is not pending when the board is already on today", () => {
    expect(autoRolloverPending({ ...base, boardDayIso: "2026-12-03" })).toBe(false);
  });

  it("is not pending when the board is ahead of the device (a wrong device clock)", () => {
    expect(autoRolloverPending({ ...base, boardDayIso: "2026-12-04" })).toBe(false);
  });

  it("is never pending for a session that cannot move the board (remote manager, signed out)", () => {
    expect(autoRolloverPending({ ...base, canAutoRollover: false })).toBe(false);
  });

  it("stops being pending once the attempt for this device day ended without moving the board", () => {
    // Server said the device is wrong, the gap is over two weeks, or the call failed:
    // the page must show what it has, not a skeleton for ever.
    expect(autoRolloverPending({ ...base, settledForDay: "2026-12-03" })).toBe(false);
  });

  it("is pending again when the device's day moves on after an earlier settled attempt", () => {
    expect(
      autoRolloverPending({
        ...base,
        deviceTodayIso: "2026-12-04",
        settledForDay: "2026-12-03",
      }),
    ).toBe(true);
  });

  it("crosses a month and a year end by date, not by string length", () => {
    expect(
      autoRolloverPending({ ...base, deviceTodayIso: "2027-01-01", boardDayIso: "2026-12-31" }),
    ).toBe(true);
  });

  it("treats an empty or malformed board day as not pending rather than hiding the page", () => {
    expect(autoRolloverPending({ ...base, boardDayIso: "" })).toBe(false);
    expect(autoRolloverPending({ ...base, boardDayIso: "Invalid Date" })).toBe(false);
    expect(autoRolloverPending({ ...base, deviceTodayIso: "NaN-NaN-NaN" })).toBe(false);
  });
});
