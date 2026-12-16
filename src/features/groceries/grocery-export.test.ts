import { describe, expect, it } from "vitest";

import {
  buildMonthCsv,
  CSV_BOM,
  csvCell,
  exportFileName,
  inRange,
  monthReceipts,
  plainNumber,
  type CsvLabels,
  type CsvPeople,
} from "./grocery-export";
import type { GroceryHistory, GroceryItem, GroceryReceipt } from "./grocery.types";

const LABELS: CsvLabels = {
  date: "Date",
  run: "Run",
  row: "Row",
  item: "Item",
  quantity: "Quantity",
  unit: "Unit",
  price: "Price",
  addedBy: "Added by",
  boughtBy: "Bought by",
  rowItem: "Item",
  rowRunTotal: "Run total",
  rowOutsideTotal: "Outside runs total",
  rowMonthTotal: "Month total",
  outsideRun: "Outside a run",
};
const PEOPLE: CsvPeople = {
  addedBy: (g) => (g.addedBy ? `User ${g.addedBy}` : ""),
  shoppers: (r) => r.shopperIds.map((id) => `Shopper ${id}`),
};
const MONTH = { start: new Date(2026, 11, 1), end: new Date(2027, 0, 1) };

const item = (over: Partial<GroceryItem>): GroceryItem => ({
  id: Math.random().toString(36),
  name: "Rice",
  qty: 2,
  unit: "kg",
  bought: true,
  costPHP: 100,
  boughtAt: "2026-12-05T04:00:00Z",
  ...over,
});
const run = (
  over: Partial<GroceryHistory["runs"][number]> = {},
): GroceryHistory["runs"][number] => ({
  id: "r1",
  title: "Weekly palengke",
  status: "done",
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
  createdAt: "2026-12-01T00:00:00Z",
  closedAt: "2026-12-05T06:00:00Z",
  items: [],
  receipts: [],
  ...over,
});
const history = (over: Partial<GroceryHistory> = {}): GroceryHistory => ({
  runs: [],
  outside: [],
  outsideReceipts: [],
  ...over,
});
const csv = (h: GroceryHistory) => buildMonthCsv(h, MONTH, LABELS, PEOPLE);
const lines = (text: string) => text.replace(CSV_BOM, "").trimEnd().split("\r\n");

describe("csvCell", () => {
  it("leaves plain text alone and quotes commas, quotes and line breaks", () => {
    expect(csvCell("Rice")).toBe("Rice");
    expect(csvCell("Rice, jasmine")).toBe('"Rice, jasmine"');
    expect(csvCell('5" nails')).toBe('"5"" nails"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell("cr\rhere")).toBe('"cr\rhere"');
  });

  it.each(["=SUM(A1)", "+1+1", "-2+3", "@cmd", '=HYPERLINK("http://x","y")', "\t=1", "  =1+1"])(
    "neutralises the formula %j with a leading apostrophe",
    (text) => {
      expect(csvCell(text).replace(/^"/, "").startsWith("'")).toBe(true);
    },
  );

  it("does not touch a minus or plus that is not first, nor a real number", () => {
    expect(csvCell("Coca-Cola 1.5L")).toBe("Coca-Cola 1.5L");
    expect(csvCell("a=b")).toBe("a=b");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(0)).toBe("0");
  });

  it("keeps unicode and emoji as they are, and drops NUL", () => {
    expect(csvCell("市場の豆腐 🥬 Ñandú")).toBe("市場の豆腐 🥬 Ñandú");
    expect(csvCell("a\u0000b")).toBe("ab");
  });

  it("writes missing and non-finite values as empty", () => {
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(Number.NaN)).toBe("");
    expect(csvCell(Number.POSITIVE_INFINITY)).toBe("");
  });
});

describe("plainNumber", () => {
  it("has no exponent, no thousands separators and at most two decimals", () => {
    expect(plainNumber(1234567.891)).toBe("1234567.89");
    expect(plainNumber(1e21)).toBe("1000000000000000000000");
    expect(plainNumber(0.1 + 0.2)).toBe("0.3");
    expect(plainNumber(1e-7)).toBe("0");
    expect(plainNumber(9999)).toBe("9999");
  });
});

describe("exportFileName", () => {
  it("is linara-groceries-YYYY-MM.csv with a zero-padded month", () => {
    expect(exportFileName(new Date(2026, 0, 31))).toBe("linara-groceries-2026-01.csv");
    expect(exportFileName(new Date(2026, 11, 1))).toBe("linara-groceries-2026-12.csv");
  });
});

describe("inRange", () => {
  const a = new Date("2026-12-01T00:00:00Z");
  const b = new Date("2027-01-01T00:00:00Z");
  it("includes the start, excludes the end, and rejects junk", () => {
    expect(inRange("2026-12-01T00:00:00Z", a, b)).toBe(true);
    expect(inRange("2027-01-01T00:00:00Z", a, b)).toBe(false);
    expect(inRange("2026-11-30T23:59:59Z", a, b)).toBe(false);
    expect(inRange("nope", a, b)).toBe(false);
    expect(inRange("", a, b)).toBe(false);
    expect(inRange(null, a, b)).toBe(false);
    expect(inRange(undefined, a, b)).toBe(false);
  });
});

describe("buildMonthCsv", () => {
  it("starts with the BOM so Excel reads UTF-8, and ends with a line break", () => {
    const text = csv(history());
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text.endsWith("\r\n")).toBe(true);
  });

  it("an empty month is a header and a zero total, not a crash", () => {
    const l = lines(csv(history()));
    expect(l).toEqual([
      "Date,Run,Row,Item,Quantity,Unit,Price,Added by,Bought by",
      ",,Month total,,,,0,,",
    ]);
  });

  it("writes one row per bought item, then the run total, dates as YYYY-MM-DD, money plain", () => {
    const h = history({
      runs: [
        run({
          shopperIds: ["a", "b"],
          items: [
            item({ name: "Rice", qty: 2, unit: "kg", costPHP: 1234.5, addedBy: "u1" }),
            item({ name: "Eggs", qty: 1, unit: "tray", costPHP: 250 }),
            item({ name: "Soap", bought: false, costPHP: 80 }),
          ],
        }),
      ],
    });
    const l = lines(csv(h));
    expect(l).toHaveLength(1 + 2 + 1 + 1);
    expect(l[1]).toBe(
      '2026-12-05,Weekly palengke,Item,Rice,2,kg,1234.5,User u1,"Shopper a, Shopper b"',
    );
    expect(l[2]).toBe('2026-12-05,Weekly palengke,Item,Eggs,1,tray,250,,"Shopper a, Shopper b"');
    expect(l[3]).toBe('2026-12-05,Weekly palengke,Run total,,,,1484.5,,"Shopper a, Shopper b"');
    expect(l[4]).toBe(",,Month total,,,,1484.5,,");
    expect(csv(h)).not.toContain("Soap");
  });

  it("a null price is an empty cell, and adds nothing to the total", () => {
    const h = history({ runs: [run({ items: [item({ costPHP: undefined })] })] });
    const l = lines(csv(h));
    expect(l[1]).toBe("2026-12-05,Weekly palengke,Item,Rice,2,kg,,,");
    expect(l[2]).toContain("Run total,,,,0,");
  });

  it("escapes hostile names, run titles and units, one logical row each", () => {
    const h = history({
      runs: [
        run({
          title: '=cmd|" /C calc"!A1',
          items: [item({ name: "+SUM(1,2)\nsecond line", unit: "@kg", costPHP: -50 })],
        }),
      ],
    });
    const text = csv(h);
    expect(text).toContain(String.raw`"'=cmd|"" /C calc""!A1"`);
    expect(text).toContain(`"'+SUM(1,2)\nsecond line"`);
    expect(text).toContain(",'@kg,-50,");
    // No cell begins with a formula character once quoting is undone.
    for (const row of text.replace(CSV_BOM, "").split("\r\n").slice(1)) {
      for (const cell of row.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []) {
        const bare = cell.replace(/,$/, "").replace(/^"/, "");
        expect(bare).not.toMatch(/^[=+@]/);
      }
    }
  });

  it("keeps a huge quantity as digits", () => {
    const h = history({ runs: [run({ items: [item({ qty: 1e15 })] })] });
    expect(lines(csv(h))[1]).toContain(",1000000000000000,kg,");
  });

  it("includes what was bought outside a run, with its own total, and leaves out other months", () => {
    const h = history({
      outside: [
        item({ name: "Ice", costPHP: 40, boughtAt: "2026-12-10T04:00:00Z", runId: undefined }),
        item({ name: "Old", costPHP: 999, boughtAt: "2026-11-30T04:00:00Z" }),
        item({ name: "Next", costPHP: 999, boughtAt: "2027-01-01T04:00:00Z" }),
        item({ name: "NoDate", costPHP: 999, boughtAt: undefined }),
      ],
    });
    const text = csv(h);
    const l = lines(text);
    expect(l[1]).toBe("2026-12-10,Outside a run,Item,Ice,2,kg,40,,");
    expect(l[2]).toBe(",Outside a run,Outside runs total,,,,40,,");
    expect(l[3]).toBe(",,Month total,,,,40,,");
    expect(text).not.toMatch(/Old|Next|NoDate/);
  });

  it("a run closed outside the month is not in it; a run with no close date is kept", () => {
    const h = history({
      runs: [
        run({ id: "a", title: "Other month", closedAt: "2026-11-30T04:00:00Z", items: [item({})] }),
        run({
          id: "b",
          title: "No date",
          closedAt: null,
          shopOn: "2026-12-03",
          items: [item({ boughtAt: undefined })],
        }),
      ],
    });
    const text = csv(h);
    expect(text).not.toContain("Other month");
    expect(text).toContain("2026-12-03,No date,Item");
  });
});

describe("monthReceipts", () => {
  const rc = (id: string, createdAt: string, runId: string | null = null): GroceryReceipt => ({
    id,
    url: `https://x.test/${id}`,
    thumbUrl: null,
    createdAt,
    byName: null,
    runId,
  });

  it("gathers a run's and the loose receipts, oldest first, and names the run", () => {
    const h = history({
      runs: [
        run({ id: "r1", title: "Run A", receipts: [rc("b", "2026-12-09T01:00:00Z", "r1")] }),
        run({ id: "r2", title: "Run B", receipts: [rc("a", "2026-12-02T01:00:00Z", "r2")] }),
      ],
      outsideReceipts: [
        rc("c", "2026-12-05T01:00:00Z"),
        rc("old", "2026-11-20T01:00:00Z"),
        rc("junk", "not-a-date"),
      ],
    });
    const out = monthReceipts(h, MONTH);
    expect(out.map((r) => r.id)).toEqual(["a", "c", "b"]);
    expect(out.map((r) => r.runTitle)).toEqual(["Run B", null, "Run A"]);
  });

  it("lists a receipt once even if it appears twice, and is empty for an empty month", () => {
    const dup = rc("a", "2026-12-02T01:00:00Z", "r1");
    const h = history({ runs: [run({ receipts: [dup, dup] })] });
    expect(monthReceipts(h, MONTH)).toHaveLength(1);
    expect(monthReceipts(history(), MONTH)).toEqual([]);
  });
});
