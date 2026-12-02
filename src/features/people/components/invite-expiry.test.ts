import { afterEach, describe, expect, it } from "vitest";

import { setHouseholdTimeZone } from "@/lib/time";

import { inviteExpiry, inviteExpiryText } from "./people-ui.utils";

afterEach(() => setHouseholdTimeZone(null));

const NOW = Date.parse("2026-12-02T04:00:00Z");
const after = (ms: number) => new Date(NOW + ms).toISOString();
const SEC = 1000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe("inviteExpiry", () => {
  it("a fresh invite (7 days) reads 7 days", () => {
    setHouseholdTimeZone("UTC");
    expect(inviteExpiry(after(7 * DAY), NOW)).toEqual({ kind: "days", count: 7 });
  });

  it("tomorrow reads 1 day", () => {
    setHouseholdTimeZone("UTC");
    expect(inviteExpiry(after(DAY), NOW)).toEqual({ kind: "days", count: 1 });
  });

  it("an hour from now, the same household day, reads today", () => {
    setHouseholdTimeZone("UTC");
    expect(inviteExpiry(after(HOUR), NOW)).toEqual({ kind: "today" });
  });

  it("the last second of the household day still reads today, a second later reads 1 day", () => {
    setHouseholdTimeZone("UTC");
    const endOfDay = Date.parse("2026-12-02T23:59:59Z");
    expect(inviteExpiry(new Date(endOfDay).toISOString(), NOW)).toEqual({ kind: "today" });
    expect(inviteExpiry(new Date(endOfDay + SEC).toISOString(), NOW)).toEqual({
      kind: "days",
      count: 1,
    });
  });

  it("a code that ran out a second ago is expired, and so is one that runs out right now", () => {
    expect(inviteExpiry(after(-SEC), NOW)).toEqual({ kind: "expired" });
    expect(inviteExpiry(after(0), NOW)).toEqual({ kind: "expired" });
  });

  it("expired wins over 'today' even when it ran out earlier on the same day", () => {
    setHouseholdTimeZone("UTC");
    expect(inviteExpiry("2026-12-02T00:00:01Z", NOW)).toEqual({ kind: "expired" });
  });

  it("long ago is expired, not a negative count", () => {
    expect(inviteExpiry("2020-01-01T00:00:00Z", NOW)).toEqual({ kind: "expired" });
  });

  it("says nothing without an expiry: NULL, undefined, empty, or a date that does not parse", () => {
    expect(inviteExpiry(null, NOW)).toBeNull();
    expect(inviteExpiry(undefined, NOW)).toBeNull();
    expect(inviteExpiry("", NOW)).toBeNull();
    expect(inviteExpiry("not a date", NOW)).toBeNull();
  });

  it("counts days on the household's clock, not the device's", () => {
    // The same two instants, 5 days 22 hours apart.
    const now = Date.parse("2026-12-02T12:00:00Z");
    const expires = "2026-12-08T10:00:00Z";
    // Kiritimati (UTC+14): now is 3 Dec 02:00, the code ends 9 Dec 00:00: 6 days.
    setHouseholdTimeZone("Pacific/Kiritimati");
    expect(inviteExpiry(expires, now)).toEqual({ kind: "days", count: 6 });
    // Pago Pago (UTC-11): now is 2 Dec 01:00, the code ends 7 Dec 23:00: 5 days.
    setHouseholdTimeZone("Pacific/Pago_Pago");
    expect(inviteExpiry(expires, now)).toEqual({ kind: "days", count: 5 });
  });

  it("'today' is the household's today even when the device is on another date", () => {
    // 20:00 UTC on 2 Dec is already 3 Dec 04:00 in Manila; the code ends 3 Dec 10:00 Manila.
    const now = Date.parse("2026-12-02T20:00:00Z");
    const expires = "2026-12-03T02:00:00Z";
    setHouseholdTimeZone("Asia/Manila");
    expect(inviteExpiry(expires, now)).toEqual({ kind: "today" });
    setHouseholdTimeZone("UTC");
    expect(inviteExpiry(expires, now)).toEqual({ kind: "days", count: 1 });
  });

  it("is steady across a clock change in the household's zone", () => {
    // New York leaves daylight time on 1 Nov 2026: 7 calendar days still reads 7.
    setHouseholdTimeZone("America/New_York");
    const now = Date.parse("2026-10-30T16:00:00Z");
    const expires = new Date(now + 7 * DAY).toISOString();
    expect(inviteExpiry(expires, now)).toEqual({ kind: "days", count: 7 });
  });
});

describe("inviteExpiryText", () => {
  const t = ((key: string, o?: { count?: number }) =>
    o?.count === undefined ? key : `${key}:${o.count}`) as unknown as Parameters<
    typeof inviteExpiryText
  >[1];

  it("maps each state to its words", () => {
    expect(inviteExpiryText({ kind: "expired" }, t)).toBe("people.inviteExpired");
    expect(inviteExpiryText({ kind: "today" }, t)).toBe("people.expiresToday");
    expect(inviteExpiryText({ kind: "days", count: 5 }, t)).toBe("people.expiresInDays:5");
  });
});
