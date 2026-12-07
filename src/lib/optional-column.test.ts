import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  isColumnKnownMissing,
  isMissingColumnError,
  MISSING_COLUMN_MEMORY_MS,
  resetOptionalColumns,
  withOptionalColumn,
} from "./optional-column";

const missing = { code: "42703", message: 'column "added_by" does not exist' };

beforeEach(() => {
  resetOptionalColumns();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("isMissingColumnError", () => {
  it("accepts only the two codes for a column that isn't there", () => {
    expect(isMissingColumnError({ code: "42703" })).toBe(true);
    expect(isMissingColumnError({ code: "PGRST204" })).toBe(true);
    for (const code of ["42P01", "23505", "23514", "PGRST205", "42501", "", undefined]) {
      expect(isMissingColumnError({ code })).toBe(false);
    }
    expect(isMissingColumnError(null)).toBe(false);
    expect(isMissingColumnError(undefined)).toBe(false);
    // A message that merely sounds right is not enough.
    expect(isMissingColumnError({ message: "column does not exist" })).toBe(false);
  });
});

describe("withOptionalColumn", () => {
  it("uses the new column when the database has it, and asks once", async () => {
    const attempt = vi.fn(async (withColumn: boolean) => ({
      data: withColumn ? "new" : "old",
      error: null,
    }));
    const out = await withOptionalColumn("t.a", attempt);
    expect(out).toMatchObject({ data: "new", columnPresent: true });
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(attempt).toHaveBeenCalledWith(true);
  });

  it("falls back to the old query on 42703 and returns its data", async () => {
    const attempt = vi.fn(async (withColumn: boolean) =>
      withColumn ? { data: null, error: missing } : { data: "old", error: null },
    );
    const out = await withOptionalColumn("t.b", attempt);
    expect(attempt.mock.calls).toEqual([[true], [false]]);
    expect(out).toMatchObject({ data: "old", error: null, columnPresent: false });
  });

  it("falls back on PGRST204 too (a write)", async () => {
    const attempt = vi.fn(async (withColumn: boolean) =>
      withColumn ? { data: null, error: { code: "PGRST204" } } : { data: "ok", error: null },
    );
    expect(await withOptionalColumn("t.c", attempt)).toMatchObject({ data: "ok" });
  });

  it("remembers: the next calls go straight to the old query, never retrying the new one", async () => {
    const attempt = vi.fn(async (withColumn: boolean) =>
      withColumn ? { data: null, error: missing } : { data: "old", error: null },
    );
    await withOptionalColumn("t.d", attempt);
    attempt.mockClear();
    for (let i = 0; i < 5; i++) await withOptionalColumn("t.d", attempt);
    expect(attempt).toHaveBeenCalledTimes(5);
    expect(attempt.mock.calls.every(([w]) => w === false)).toBe(true);
    expect(isColumnKnownMissing("t.d")).toBe(true);
  });

  it("keeps keys apart: one missing column doesn't hide another", async () => {
    await withOptionalColumn("t.e1", async (w) =>
      w ? { data: null, error: missing } : { data: 1, error: null },
    );
    const attempt = vi.fn(async () => ({ data: 2, error: null }));
    const out = await withOptionalColumn("t.e2", attempt);
    expect(attempt).toHaveBeenCalledWith(true);
    expect(out.columnPresent).toBe(true);
  });

  it("forgets after the memory window, so the SQL being applied later is noticed", async () => {
    const attempt = vi.fn(async (withColumn: boolean) =>
      withColumn ? { data: null, error: missing } : { data: "old", error: null },
    );
    await withOptionalColumn("t.f", attempt);
    vi.advanceTimersByTime(MISSING_COLUMN_MEMORY_MS - 1);
    expect(isColumnKnownMissing("t.f")).toBe(true);
    vi.advanceTimersByTime(2);
    attempt.mockClear();
    const present = vi.fn(async () => ({ data: "new", error: null }));
    expect((await withOptionalColumn("t.f", present)).columnPresent).toBe(true);
    expect(present).toHaveBeenCalledWith(true);
  });

  it("returns any other error as it is and does not retry or remember", async () => {
    for (const code of ["42501", "23505", "PGRST301", "57014"]) {
      const err = { code, message: "boom" };
      const attempt = vi.fn(async () => ({ data: null, error: err }));
      const out = await withOptionalColumn(`t.g.${code}`, attempt);
      expect(attempt).toHaveBeenCalledTimes(1);
      expect(out.error).toBe(err);
      expect(isColumnKnownMissing(`t.g.${code}`)).toBe(false);
    }
  });

  it("returns the old query's own error when the fallback also fails", async () => {
    const boom = { code: "57014", message: "timeout" };
    const attempt = vi.fn(async (w: boolean) => ({ data: null, error: w ? missing : boom }));
    const out = await withOptionalColumn("t.h", attempt);
    expect(out.error).toBe(boom);
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it("two reads at once both finish without a third attempt storm", async () => {
    const attempt = vi.fn(async (w: boolean) =>
      w ? { data: null, error: missing } : { data: "old", error: null },
    );
    const both = await Promise.all([
      withOptionalColumn("t.i", attempt),
      withOptionalColumn("t.i", attempt),
    ]);
    expect(both.map((r) => r.data)).toEqual(["old", "old"]);
    expect(attempt.mock.calls.length).toBeLessThanOrEqual(4);
  });
});
