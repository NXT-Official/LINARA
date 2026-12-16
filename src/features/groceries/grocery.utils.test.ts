import { describe, expect, it } from "vitest";

import type { GroceryItem, GroceryRun } from "./grocery.types";
import {
  checkGroceryQty,
  MAX_GROCERY_QTY,
  expectedChange,
  fmtQty,
  monthBounds,
  nextDue,
  progress,
  reconcile,
  resolveAuthor,
  sortOpenRuns,
  spentOn,
  unpricedCount,
} from "./grocery.utils";

const item = (over: Partial<GroceryItem>): GroceryItem => ({
  id: Math.random().toString(36),
  name: "Bigas",
  qty: 1,
  unit: "kg",
  bought: false,
  ...over,
});

const run = (over: Partial<GroceryRun>): GroceryRun => ({
  id: Math.random().toString(36),
  title: "Palengke",
  status: "draft",
  teamId: null,
  shopOn: null,
  ticketId: null,
  templateId: null,
  cashGiven: null,
  changeReturned: null,
  note: "",
  shopperIds: [],
  createdByName: null,
  approvedByName: null,
  closedByName: null,
  createdAt: "2026-10-01T00:00:00Z",
  closedAt: null,
  ...over,
});

describe("spentOn / progress", () => {
  it("counts only what was bought", () => {
    const items = [
      item({ bought: true, costPHP: 120 }),
      item({ bought: true }),
      item({ bought: false, costPHP: 999 }),
    ];
    expect(spentOn(items)).toBe(120);
    expect(progress(items)).toEqual({ bought: 2, total: 3 });
  });
});

describe("reconcile", () => {
  it("balances when cash = spent + change", () => {
    expect(reconcile({ cashGiven: 1500, changeReturned: 380 }, 1120).gap).toBe(0);
  });
  it("shows what's missing", () => {
    expect(reconcile({ cashGiven: 1500, changeReturned: 300 }, 1120).gap).toBe(80);
  });
  it("has nothing to compare until there's cash and change", () => {
    expect(reconcile({ cashGiven: 1500, changeReturned: null }, 1120).gap).toBeNull();
    expect(reconcile({ cashGiven: null, changeReturned: 0 }, 0).gap).toBeNull();
  });
  it("expects the change, never below zero", () => {
    expect(expectedChange(1500, 1120.5)).toBe(379.5);
    expect(expectedChange(1000, 1200)).toBe(0);
    expect(expectedChange(null, 10)).toBeNull();
  });
});

describe("monthBounds", () => {
  it("runs from the 1st to the 1st of the next month", () => {
    const { start, end } = monthBounds(new Date(2026, 11, 15, 13));
    expect([start.getFullYear(), start.getMonth(), start.getDate()]).toEqual([2026, 11, 1]);
    expect([end.getFullYear(), end.getMonth(), end.getDate()]).toEqual([2027, 0, 1]);
  });
});

describe("nextDue", () => {
  // Tuesday 6 October 2026.
  const tue = new Date(2026, 9, 6, 9);
  it("is the coming Saturday for a Saturday repeat", () => {
    expect(nextDue({ weekday: 6, lastStartedAt: null }, tue)).toEqual({
      date: "2026-10-10",
      daysAway: 4,
    });
  });
  it("is today on the day", () => {
    expect(nextDue({ weekday: 2, lastStartedAt: null }, tue)?.daysAway).toBe(0);
  });
  it("isn't due again once started for this week", () => {
    expect(nextDue({ weekday: 6, lastStartedAt: "2026-10-05T02:00:00Z" }, tue)).toBeNull();
  });
  it("is due again after last week's", () => {
    expect(nextDue({ weekday: 6, lastStartedAt: "2026-10-03T02:00:00Z" }, tue)?.date).toBe(
      "2026-10-10",
    );
  });
  it("has no due day without a weekday", () => {
    expect(nextDue({ weekday: null, lastStartedAt: null }, tue)).toBeNull();
  });
});

describe("sortOpenRuns", () => {
  it("puts what needs someone first, soonest first", () => {
    const sorted = sortOpenRuns([
      run({ id: "draft", status: "draft" }),
      run({ id: "ready-later", status: "ready", shopOn: "2026-10-12" }),
      run({ id: "ready-soon", status: "ready", shopOn: "2026-10-08" }),
      run({ id: "pending", status: "pending" }),
    ]);
    expect(sorted.map((r) => r.id)).toEqual(["pending", "ready-soon", "ready-later", "draft"]);
  });
});

describe("fmtQty", () => {
  it("says one piece in the singular, and leaves other units alone", () => {
    expect(fmtQty(1, "pcs")).toBe("1 pc");
    expect(fmtQty(2, "pcs")).toBe("2 pcs");
    expect(fmtQty(1, "stalk")).toBe("1 stalk");
    expect(fmtQty(0.5, "kg")).toBe("0.5 kg");
  });
});

describe("unpricedCount", () => {
  it("counts bought lines with no cost, not unbought ones or ₱0 ones", () => {
    expect(
      unpricedCount([
        item({ bought: true }),
        item({ bought: true, costPHP: 0 }),
        item({ bought: true, costPHP: 120 }),
        item({ bought: false }),
      ]),
    ).toBe(1);
  });
});

describe("resolveAuthor (who added a line)", () => {
  const dir = {
    meId: "me",
    people: [
      { userId: "u-lourdes", name: "Lourdes Santos" },
      { userId: "u-ate", name: "Ate Rosa" },
      { userId: "u-cjk", name: "田中 太郎" },
      { userId: "u-long", name: "Bartholomew".repeat(30) + " Cruz" },
      { userId: "u-blank", name: "   " },
      { userId: null, name: "No Account" },
    ],
  };

  it("is you when the author is the signed-in manager", () => {
    expect(resolveAuthor("me", dir)).toEqual({ you: true });
  });
  it("is you even if someone else shares your name, and the id wins over the list", () => {
    const both = { ...dir, people: [...dir.people, { userId: "me", name: "Other Name" }] };
    expect(resolveAuthor("me", both)).toEqual({ you: true });
  });
  it("names another member or manager by first name, dropping a title", () => {
    expect(resolveAuthor("u-lourdes", dir)).toEqual({ name: "Lourdes" });
    expect(resolveAuthor("u-ate", dir)).toEqual({ name: "Rosa" });
  });
  it("names a CJK person by the first word of the name", () => {
    expect(resolveAuthor("u-cjk", dir)).toEqual({ name: "田中" });
  });
  it("keeps a very long first name whole (the row wraps it)", () => {
    const out = resolveAuthor("u-long", dir) as { name: string };
    expect(out.name).toBe("Bartholomew".repeat(30));
  });
  it("is nothing for NULL, undefined and an empty id", () => {
    expect(resolveAuthor(null, dir)).toBeNull();
    expect(resolveAuthor(undefined, dir)).toBeNull();
    expect(resolveAuthor("", dir)).toBeNull();
  });
  it("is nothing for an id no loaded person has (a deleted user, someone not visible)", () => {
    expect(resolveAuthor("u-gone", dir)).toBeNull();
  });
  it("is nothing for a person whose name is blank, and never matches people without an account id", () => {
    expect(resolveAuthor("u-blank", dir)).toBeNull();
    expect(resolveAuthor("undefined", dir)).toBeNull();
    expect(resolveAuthor("null", dir)).toBeNull();
  });
  it("is not 'you' when nobody is signed in", () => {
    expect(resolveAuthor("me", { ...dir, meId: null })).toBeNull();
  });
});

describe("checkGroceryQty", () => {
  it("stays well inside NUMERIC(6,2), which stops at 9999.99", () => {
    expect(MAX_GROCERY_QTY).toBeLessThan(9999.99);
    // Rounded to cents by the column, the biggest accepted value still fits.
    expect(Math.round(MAX_GROCERY_QTY * 100) / 100).toBeLessThanOrEqual(9999.99);
  });

  it("accepts a number from one cent up to the maximum", () => {
    expect(checkGroceryQty("0.01")).toEqual({ ok: true, qty: 0.01 });
    expect(checkGroceryQty("9999")).toEqual({ ok: true, qty: 9999 });
  });

  it("names each kind of refusal", () => {
    expect(checkGroceryQty("")).toEqual({ ok: false, problem: "number" });
    expect(checkGroceryQty("abc")).toEqual({ ok: false, problem: "number" });
    expect(checkGroceryQty("0")).toEqual({ ok: false, problem: "above-zero" });
    expect(checkGroceryQty("-1")).toEqual({ ok: false, problem: "above-zero" });
    expect(checkGroceryQty("0.004")).toEqual({ ok: false, problem: "above-zero" });
    expect(checkGroceryQty("10000")).toEqual({ ok: false, problem: "too-big" });
  });
});
