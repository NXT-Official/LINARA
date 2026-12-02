import { describe, expect, it } from "vitest";

import { dayInZone, evidenceFileName, slugify, SLUG_MAX, uniqueNames } from "./evidence-filename";

const SAFE = /^linara-(receipt|task)-\d{4}-\d{2}-\d{2}-[a-z0-9-]+\.jpg$/;

describe("slugify", () => {
  it("keeps ASCII words and drops accents", () => {
    expect(slugify("Weekly Palengke")).toBe("weekly-palengke");
    expect(slugify("Café Ñandú")).toBe("cafe-nandu");
  });

  it("returns empty for emoji, CJK and symbols only (the caller falls back)", () => {
    expect(slugify("🛒🥬")).toBe("");
    expect(slugify("市場へ買い出し")).toBe("");
    expect(slugify("!!! ??? ###")).toBe("");
    expect(slugify("   ")).toBe("");
    expect(slugify("")).toBe("");
    expect(slugify(null)).toBe("");
    expect(slugify(undefined)).toBe("");
  });

  it("never lets a path separator or dot sequence through", () => {
    for (const evil of ["../../etc/passwd", "a\\b\\c", "a/b", "..", "...hidden", "a\u0000b"]) {
      const s = slugify(evil);
      expect(s).not.toMatch(/[\\/.]/);
      expect(s.includes("\u0000")).toBe(false);
    }
    expect(slugify("../../etc/passwd")).toBe("etc-passwd");
  });

  it("caps very long text and does not end on a hyphen", () => {
    const long = "palengke ".repeat(2000);
    const s = slugify(long);
    expect(s.length).toBeLessThanOrEqual(SLUG_MAX);
    expect(s.endsWith("-")).toBe(false);
    expect(slugify("a".repeat(5000)).length).toBe(SLUG_MAX);
    // A cut that lands on a separator.
    expect(slugify("aaaa-bbbb", 5)).toBe("aaaa");
  });

  it.each(["CON", "con", "PRN", "aux", "NUL", "COM1", "lpt9"])(
    "does not return the reserved Windows name %s on its own",
    (name) => {
      expect(slugify(name)).not.toBe(name.toLowerCase());
      expect(slugify(name)).toMatch(/^[a-z0-9-]+$/);
    },
  );
});

describe("dayInZone", () => {
  it("uses the household's zone, not the machine's", () => {
    // 20:00 UTC on 1 Dec is already 2 Dec in Manila (UTC+8) and still 1 Dec in LA.
    expect(dayInZone("2026-12-01T20:00:00Z", "Asia/Manila")).toBe("2026-12-02");
    expect(dayInZone("2026-12-01T20:00:00Z", "America/Los_Angeles")).toBe("2026-12-01");
  });

  it("falls back to today for a missing or invalid date", () => {
    expect(dayInZone(undefined, "Asia/Manila")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dayInZone("not a date", "Asia/Manila")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dayInZone(Number.NaN, "Asia/Manila")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("evidenceFileName", () => {
  const base = { when: "2026-12-01T20:00:00Z", timeZone: "Asia/Manila" } as const;

  it("names a receipt and a task as the manager will see them in a folder", () => {
    expect(evidenceFileName({ kind: "receipt", label: "Weekly Palengke", ...base })).toBe(
      "linara-receipt-2026-12-02-weekly-palengke.jpg",
    );
    expect(evidenceFileName({ kind: "task", label: "Clean the kitchen", ...base })).toBe(
      "linara-task-2026-12-02-clean-the-kitchen.jpg",
    );
  });

  it("is never empty and always matches the safe shape, whatever the label", () => {
    const labels = [
      "",
      null,
      undefined,
      "🛒",
      "市場",
      "///",
      "..\\..\\x",
      "CON",
      "NUL.jpg",
      "x".repeat(10_000),
      "a\nb\tc",
      "名前 with ünïcödé & emoji 😀",
    ];
    for (const label of labels) {
      for (const kind of ["receipt", "task"] as const) {
        const name = evidenceFileName({ kind, label, ...base });
        expect(name).toMatch(SAFE);
        expect(name).not.toContain("--");
        expect(name.length).toBeLessThan(120);
      }
    }
  });

  it("falls back to the kind when nothing ASCII is left", () => {
    expect(evidenceFileName({ kind: "receipt", label: "🛒", ...base })).toBe(
      "linara-receipt-2026-12-02-receipt.jpg",
    );
    expect(evidenceFileName({ kind: "task", label: null, ...base })).toBe(
      "linara-task-2026-12-02-task.jpg",
    );
  });
});

describe("uniqueNames", () => {
  it("keeps the first, numbers repeats, and never collides with a name already there", () => {
    expect(uniqueNames(["a.jpg", "a.jpg", "a-2.jpg", "a.jpg", "b.jpg"])).toEqual([
      "a.jpg",
      "a-2.jpg",
      "a-2-2.jpg",
      "a-3.jpg",
      "b.jpg",
    ]);
    const out = uniqueNames(Array.from({ length: 50 }, () => "same.jpg"));
    expect(new Set(out).size).toBe(50);
  });

  it("handles an empty list", () => {
    expect(uniqueNames([])).toEqual([]);
  });
});
