import { describe, expect, it, vi } from "vitest";

import { uncoveredRestDay } from "./shift.utils";

// The rule as it is with HR on; hr-section.test.ts covers it hidden.
vi.mock("@/lib/hr-section", async (original) => ({
  ...(await original<typeof import("@/lib/hr-section")>()),
  HR_SECTION_ENABLED: true,
}));

describe("uncoveredRestDay", () => {
  it("is the day everyone in the group rests", () => {
    expect(uncoveredRestDay([0, 0])).toBe(0);
    expect(uncoveredRestDay([3, 3, 3])).toBe(3);
  });

  it("is null when someone works that day", () => {
    expect(uncoveredRestDay([0, 0, 1])).toBeNull();
  });

  it("is null for one person, or nobody", () => {
    expect(uncoveredRestDay([0])).toBeNull();
    expect(uncoveredRestDay([])).toBeNull();
  });
});
