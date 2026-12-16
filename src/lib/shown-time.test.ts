import { afterEach, describe, expect, it, vi } from "vitest";

import { describeTimeOff, type TimeOff } from "@/features/shifts/time-off";
import { summarizeSchedule } from "@/features/shifts/shift.utils";
import { slotTime } from "@/features/sharing/sharing.utils";
import { durationLabel, movedFromLabel, taskWhen, timeSpan } from "@/features/tasks/task.utils";
import type { Task } from "@/features/tasks/task.types";

import { LOCALES, type Locale } from "./i18n/locales";
import {
  displayTimeTo24h,
  fmtHM12,
  formatClock,
  formatDisplayTime,
  formatTimeOfDay,
  parseTimeToMinutes,
  shownHM,
  shownMinutes,
  shownTime,
  weekdayFullName,
} from "./time";

// The cookie is the only thing stood in for: outside a page there is none to read.
const cookie = vi.hoisted(() => ({ locale: "en" }));
vi.mock("@/lib/i18n/locale-cookie", () => ({ readLocale: () => cookie.locale }));
const writeLocale = (locale: Locale) => {
  cookie.locale = locale;
};

afterEach(() => writeLocale("en"));

// Spanish keeps "a. m." on one line with a no-break space.
const CASES = [
  ["en", "6:30 AM", "12:00 PM", "7 AM"],
  ["fil", "6:30 AM", "12:00 PM", "7 AM"],
  ["es", "6:30 a.\u00a0m.", "12:00 p.\u00a0m.", "7 a.\u00a0m."],
  ["zh-CN", "上午6:30", "下午12:00", "上午7点"],
  ["ja", "午前6:30", "午後12:00", "午前7時"],
] as const;

describe("a time as the reader sees it", () => {
  it.each(CASES)("%s", (locale, morning, noon, short) => {
    writeLocale(locale);
    expect(shownTime("6:30 AM")).toBe(morning);
    expect(shownMinutes(720)).toBe(noon);
    expect(shownHM("07:00:00", true)).toBe(short);
    expect(shownHM("06:30", true)).toBe(morning);
  });

  it("changes each time inside a stored range, and nothing else", () => {
    writeLocale("ja");
    expect(shownTime("7:00 AM – 7:00 PM")).toBe("午前7:00 – 午後7:00");
    expect(shownTime("")).toBe("");
    expect(shownTime("soon")).toBe("soon");
    expect(shownTime("99:99 PM")).toBe("99:99 PM");
  });

  // Saving and sorting read the stored form back. A translated one parses as midnight.
  it.each(LOCALES.map((l) => l.code))("the stored form never changes: %s", (locale) => {
    writeLocale(locale);
    for (let m = 0; m < 1440; m++) expect(parseTimeToMinutes(formatDisplayTime(m))).toBe(m);
    expect(displayTimeTo24h(fmtHM12("19:05:00"))).toBe("19:05");
  });

  it.each(["zh-CN", "ja"] as const)("no English in any time label: %s", (locale) => {
    writeLocale(locale);
    const at = (d: number, h: number) => new Date(2026, 9, d, h, 30);
    const task = (d: number) =>
      ({
        time: "6:30 PM",
        durationMinutes: 90,
        scheduledStart: at(d, 18).toISOString(),
      }) as unknown as Task;
    const now = at(10, 8).getTime();
    const off: TimeOff = {
      id: "r",
      helperId: "h",
      date: "2026-10-10",
      startMin: 780,
      endMin: 1020,
      status: "approved",
      kind: "rest_off",
    };
    const shown = [
      ...[10, 11, 9, 13, 25].map((d) => taskWhen(task(d), now)),
      timeSpan(task(10)),
      ...[45, 60, 90].map(durationLabel),
      movedFromLabel(at(10, 18).toISOString(), at(10, 20).toISOString()),
      movedFromLabel(at(10, 18).toISOString(), at(12, 20).toISOString()),
      formatTimeOfDay(now),
      formatClock(now),
      slotTime({ minute: 840, durationMinutes: 60 }),
      ...[true, false].map((compact) =>
        summarizeSchedule(
          {
            shiftStart: "07:00",
            shiftEnd: "19:00",
            breakStart: "12:00",
            breakEnd: "13:00",
            weeklyRestDay: 0,
          },
          compact,
        ),
      ),
      describeTimeOff(off),
      describeTimeOff({ ...off, status: "pending" }),
      describeTimeOff({ ...off, kind: "away" }),
      describeTimeOff({ ...off, kind: "away", startMin: 0, endMin: 1440 }),
      weekdayFullName("Sunday"),
    ];
    expect(shown.filter((s) => /[A-Za-z]/.test(s))).toEqual([]);
  });

  it("names a rest day in the reader's language, and keeps what it can't read", () => {
    expect(weekdayFullName("Sunday")).toBe("Sunday");
    writeLocale("ja");
    expect(weekdayFullName("Wednesday")).toBe("水曜日");
    expect(weekdayFullName("")).toBe("");
  });
});
