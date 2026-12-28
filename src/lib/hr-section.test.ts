import { afterEach, describe, expect, it, vi } from "vitest";

import { isMinuteInShift, isRestDay, uncoveredRestDay } from "@/features/shifts/shift.utils";

// Rest days show only while HR does (lib/hr-section.ts). ON here keeps that
// behaviour tested for the day it comes back; the "HR hidden" tests turn it off.
const hr = vi.hoisted(() => ({ on: false }));
vi.mock("./hr-section", async (original) => ({
  ...(await original<typeof import("./hr-section")>()),
  get HR_SECTION_ENABLED() {
    return hr.on;
  },
}));

afterEach(() => {
  hr.on = false;
});

const schedule = { shiftStart: "08:00", shiftEnd: "17:00", weeklyRestDay: 0 };

/** Copy a manager or visitor can still reach, in every language. */
const COPY = import.meta.glob<{ default: object }>(
  "../locales/*/{landing,shifts,plan,dashboard,people}.json",
  { eager: true },
);
/** Shown only behind HR_SECTION_ENABLED, or for a rest day that is never one now. */
const BEHIND_THE_SWITCH = new Set([
  ".dashboard.restDaySun10Am",
  ".dashboard.flagRestDay",
  ".people.restDay",
  ".people.restDay2",
  ".people.restLabel",
  ".people.flagFieldRestDay",
  ".plan.rightsNote",
  ".plan.feat.time_off.name",
  ".plan.feat.time_off.desc",
  ".plan.feat.time_off.every",
  ".shifts.restDay",
  ".shifts.legendRest",
  ".shifts.restDayNamed",
  ".shifts.rest",
]);

function strings(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  return Object.entries(node as object).flatMap(([k, v]) => strings(v, `${path}.${k}`));
}

describe("the weekly rest day while HR is hidden", () => {
  it("counts for nothing: her saved rest day is an ordinary shift day", () => {
    expect(isRestDay("Sun", schedule)).toBe(false);
    expect(uncoveredRestDay([0, 0])).toBeNull();
    expect(isMinuteInShift(600, "Sun", schedule)).toBe(true);
    hr.on = true;
    expect(isRestDay("Sun", schedule)).toBe(true);
    expect(uncoveredRestDay([0, 0])).not.toBeNull();
    expect(isMinuteInShift(600, "Sun", schedule)).toBe(false);
  });

  it.each(Object.entries(COPY))("%s says nothing about rest days", (_, file) => {
    const left = strings(file.default)
      .filter(([key]) => !BEHIND_THE_SWITCH.has(key))
      .filter(([, text]) => /rest days?|días? de descanso|休日|休息日/i.test(text));
    expect(left).toEqual([]);
  });
});
