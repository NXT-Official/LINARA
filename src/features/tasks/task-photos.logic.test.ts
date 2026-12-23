import { describe, expect, it } from "vitest";

import {
  canAddPhoto,
  countdownKey,
  daysLeft,
  photoRefusal,
  DEFAULT_PHOTO_RULE,
  keptDays,
  photoRule,
} from "./task-photos.logic";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 3, 12, 0, 0);
const agoIso = (ms: number) => new Date(NOW - ms).toISOString();

describe("daysLeft", () => {
  it("a photo added this instant has the full 7 days", () => {
    expect(daysLeft(agoIso(0), NOW)).toBe(7);
  });

  it("one millisecond later it is still 7 (a started day counts whole)", () => {
    expect(daysLeft(agoIso(1), NOW)).toBe(7);
  });

  it("exactly one day old: 6 left", () => {
    expect(daysLeft(agoIso(DAY), NOW)).toBe(6);
  });

  it("one millisecond past a day old: still 6", () => {
    expect(daysLeft(agoIso(DAY + 1), NOW)).toBe(6);
  });

  it("6 days 23 hours 59 minutes old: 1 day left, not 0", () => {
    expect(daysLeft(agoIso(6 * DAY + 23 * HOUR + 59 * MIN), NOW)).toBe(1);
  });

  it("6 days 23 h 59 min 59.999 s old: one millisecond left is 1, not 0", () => {
    expect(daysLeft(agoIso(7 * DAY - 1), NOW)).toBe(1);
  });

  it("exactly 7 days old: 0 (deleted today)", () => {
    expect(daysLeft(agoIso(7 * DAY), NOW)).toBe(0);
  });

  it("older than 7 days never goes negative", () => {
    expect(daysLeft(agoIso(7 * DAY + 1), NOW)).toBe(0);
    expect(daysLeft(agoIso(400 * DAY), NOW)).toBe(0);
  });

  it("a created time in the future (clock skew) never promises more than 7 days", () => {
    expect(daysLeft(agoIso(-5 * MIN), NOW)).toBe(7);
    expect(daysLeft(agoIso(-30 * DAY), NOW)).toBe(7);
  });

  it("accepts a Postgres timestamptz string with an offset", () => {
    expect(daysLeft("2026-12-03T12:00:00+00:00", NOW)).toBe(7);
    expect(daysLeft("2026-11-26T20:00:00+08:00", NOW)).toBe(0);
  });

  it.each([
    ["an empty string", ""],
    ["whitespace", "   "],
    ["words", "yesterday"],
    ["an impossible date", "2026-13-45T00:00:00Z"],
  ])("%s is safe: 0, never NaN or a throw", (_label, bad) => {
    expect(daysLeft(bad, NOW)).toBe(0);
  });

  it.each([null, undefined, 123, {}, [], true] as unknown[])(
    "a non-string created time (%j) is safe: 0",
    (bad) => {
      expect(daysLeft(bad as string, NOW)).toBe(0);
    },
  );

  it.each([NaN, Infinity, -Infinity, undefined as unknown as number])(
    "a bad clock (%s) is safe: 0",
    (bad) => {
      expect(daysLeft(agoIso(0), bad)).toBe(0);
    },
  );
});

describe("a photo's own delete date", () => {
  const at = "2026-12-03T08:00:00.000Z";
  const t0 = Date.parse(at);
  const DAY = 24 * 60 * 60 * 1000;
  const plus = (days: number) => new Date(t0 + days * DAY).toISOString();

  it("counts down from 30 on Premium, to 0 at the date", () => {
    expect(daysLeft(at, t0, plus(30))).toBe(30);
    expect(daysLeft(at, t0 + 8 * DAY, plus(30))).toBe(22);
    expect(daysLeft(at, t0 + 30 * DAY, plus(30))).toBe(0);
    expect(daysLeft(at, t0 - 5 * DAY, plus(30))).toBe(30);
  });

  it("a missing, junk or impossible delete date is 7 days, never more", () => {
    for (const bad of [null, undefined, "", "soon", plus(-1), at]) {
      expect(keptDays(at, bad), String(bad)).toBe(7);
      expect(daysLeft(at, t0, bad), String(bad)).toBe(7);
    }
  });
});

describe("photoRule", () => {
  it("takes the database's answer", () => {
    expect(photoRule({ perTask: 0, keepDays: 7 })).toEqual({ perTask: 0, keepDays: 7 });
    expect(photoRule({ perTask: 15, keepDays: 30, x: 1 })).toEqual({ perTask: 15, keepDays: 30 });
  });
  it.each([
    null,
    undefined,
    "5",
    [],
    {},
    { perTask: -1, keepDays: 7 },
    { perTask: "5", keepDays: 7 },
    { perTask: 5 },
    { perTask: 5, keepDays: 0 },
    { perTask: NaN, keepDays: 7 },
  ])("refuses %j", (bad) => expect(photoRule(bad)).toBeNull());
});

describe("countdownKey", () => {
  it("0 is today, 1 is tomorrow, 2 and up is a number of days", () => {
    expect(countdownKey(0)).toBe("tasks.photoDeletedToday");
    expect(countdownKey(1)).toBe("tasks.photoDeletedTomorrow");
    expect(countdownKey(2)).toBe("tasks.photoDeletedInDays");
    expect(countdownKey(7)).toBe("tasks.photoDeletedInDays");
  });

  it("anything below 1 or not a number counts as today, never a made-up number of days", () => {
    expect(countdownKey(-3)).toBe("tasks.photoDeletedToday");
    expect(countdownKey(0.4)).toBe("tasks.photoDeletedToday");
    expect(countdownKey(NaN)).toBe("tasks.photoDeletedToday");
  });
});

describe("canAddPhoto", () => {
  it("without a plan's rule the limit is 5, kept 7 days", () => {
    expect(DEFAULT_PHOTO_RULE).toEqual({ perTask: 5, keepDays: 7 });
  });

  it("follows the plan's number: 15 on Premium, never on a plan with none", () => {
    expect(canAddPhoto(14, true, false, 15)).toBe(true);
    expect(canAddPhoto(15, true, false, 15)).toBe(false);
    expect(canAddPhoto(0, true, false, 0)).toBe(false);
  });

  it("allows 0 to 4 added photos while online and idle", () => {
    for (const n of [0, 1, 4]) expect(canAddPhoto(n, true, false)).toBe(true);
  });

  it("refuses at 5 and beyond", () => {
    expect(canAddPhoto(5, true, false)).toBe(false);
    expect(canAddPhoto(6, true, false)).toBe(false);
  });

  it("refuses offline, even with room", () => {
    expect(canAddPhoto(0, false, false)).toBe(false);
  });

  it("refuses while an upload is in flight", () => {
    expect(canAddPhoto(0, true, true)).toBe(false);
  });

  it.each([NaN, -1, Infinity, undefined as unknown as number])(
    "refuses a nonsense count (%s) instead of letting a sixth through",
    (n) => {
      expect(canAddPhoto(n, true, false)).toBe(false);
    },
  );
});

describe("photoRefusal", () => {
  it("reads the limit HINT from a Postgres error", () => {
    expect(photoRefusal({ code: "P0001", message: "too many", hint: "ticket_photos_limit" })).toBe(
      "limit",
    );
  });

  it("reads the plan HINT", () => {
    expect(photoRefusal({ code: "P0001", message: "no", hint: "ticket_photos_plan" })).toBe("plan");
  });

  it("reads the path HINT", () => {
    expect(photoRefusal({ code: "P0001", message: "bad path", hint: "ticket_photos_path" })).toBe(
      "path",
    );
  });

  it("finds the HINT in the details or message when the hint field is gone", () => {
    expect(photoRefusal({ message: "x", details: "ticket_photos_limit" })).toBe("limit");
    expect(photoRefusal(new Error("P0001 ticket_photos_path"))).toBe("path");
    expect(photoRefusal("ticket_photos_limit")).toBe("limit");
  });

  it("recognises a missing table in both of its spellings", () => {
    expect(
      photoRefusal({ code: "42P01", message: 'relation "public.ticket_photos" does not exist' }),
    ).toBe("missing");
    expect(
      photoRefusal({
        code: "PGRST205",
        message: "Could not find the table 'public.ticket_photos' in the schema cache",
      }),
    ).toBe("missing");
  });

  it("a missing OTHER table is not this table's problem", () => {
    expect(
      photoRefusal({ code: "42P01", message: 'relation "public.tickets" does not exist' }),
    ).toBeNull();
    expect(
      photoRefusal({
        code: "PGRST205",
        message: "Could not find the table 'public.ticket_comments' in the schema cache",
      }),
    ).toBeNull();
  });

  it("a limit or path HINT is never mistaken for a missing table", () => {
    expect(photoRefusal({ code: "P0001", message: "m", hint: "ticket_photos_limit" })).not.toBe(
      "missing",
    );
  });

  it("a permission refusal and a network failure are neither", () => {
    expect(
      photoRefusal({ code: "42501", message: "new row violates row-level security policy" }),
    ).toBeNull();
    expect(photoRefusal(new TypeError("Failed to fetch"))).toBeNull();
  });

  it.each([null, undefined, 0, NaN, "", {}, [], true, Symbol("x")] as unknown[])(
    "garbage (%s) is null, never a throw",
    (bad) => {
      expect(photoRefusal(bad)).toBeNull();
    },
  );

  it("survives a hostile object (throwing getter, cyclic)", () => {
    const evil = {
      get hint(): string {
        throw new Error("boom");
      },
    };
    expect(photoRefusal(evil)).toBeNull();
    const cyc: Record<string, unknown> = { message: "x" };
    cyc.self = cyc;
    expect(photoRefusal(cyc)).toBeNull();
  });
});
