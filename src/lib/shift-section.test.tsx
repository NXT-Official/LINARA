// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ supabaseClient: {} }));

import { statusFor } from "@/features/availability/availability.utils";
import { useSendGate } from "@/features/availability/hooks/use-send-gate";
import { SCHEDULE_TABS } from "@/features/dashboard/pages/manager-schedule-page";
import { isOutsideShift } from "@/features/tasks/planner.utils";
import { defaultTaskTime } from "@/features/tasks/task.utils";

import { SHIFT_SECTION_ENABLED } from "./shift-section";

const schedule = {
  shiftStart: "08:00",
  shiftEnd: "17:00",
  breakStart: "12:00",
  breakEnd: "13:00",
  weeklyRestDay: 0,
};
const schedules = { byHelper: { h1: schedule }, scheduleFor: () => schedule, update: vi.fn() };
/** Every hour of Sunday 4 October 2026 in Manila: day, break, night and quiet hours. */
const HOURS = Array.from({ length: 24 }, (_, h) => Date.UTC(2026, 9, 3, 16 + h));

/** Copy a manager or visitor can no longer reach while shifts are hidden. */
const BEHIND_THE_SWITCH = new Set(
  `dashboard.onShift dashboard.afterShift700Pm dashboard.offShiftAutoOff dashboard.flagShift
  dashboard.tabShifts dashboard.shiftEditingAndReachingA people.shiftStart people.shiftEnd people.shift
  people.flagFieldShift people.permRemote tasks.outsideShift tasks.noShiftSet tasks.tagOffShift
  tasks.straightToTheHelperIf teams.eGNightShiftTrainee teams.egNightShift
  dashboard.offByDefaultAllDay tasks.countsAsAfterHours
  plan.feat.after_hours.name`.split(/\s+/),
);
const COPY = import.meta.glob<{ default: object }>(
  "../locales/*/{landing,plan,dashboard,people,teams,tasks}.json",
  { eager: true },
);
function strings(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  return Object.entries(node as object).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
}

function gateAt(nowTs: number) {
  const onAddTask = vi.fn();
  const onSendUtos = vi.fn();
  const { result } = renderHook(() =>
    useSendGate({
      token: "t",
      authorName: "Jo",
      isRemote: false,
      schedules,
      nowTs,
      helperProfiles: [],
      resolveHelperName: () => "Stella",
      utosTargetHelperId: "h1",
      activeHelpers: [],
      onSendUtos,
      onAddTask,
    }),
  );
  return { result, onAddTask, onSendUtos };
}

describe("hours and shifts are hidden", () => {
  it("is switched off, the same as the mobile app's switch", () => {
    expect(SHIFT_SECTION_ENABLED).toBe(false);
  });

  it("sends a quick request and a task straight through at every hour, unmarked", async () => {
    for (const now of HOURS) {
      const { result, onAddTask, onSendUtos } = gateAt(now);
      await act(() => result.current.sendUtos("Grass"));
      await act(() =>
        result.current.addTask({ title: "Kids", helperId: "h1", time: "6:00 PM" } as never),
      );
      expect(result.current.intent).toBeNull();
      expect(onSendUtos).toHaveBeenCalledWith("Grass", { from: "Jo" });
      expect(onAddTask).toHaveBeenCalledWith(expect.objectContaining({ title: "Kids" }), {});
    }
  });

  it("counts nobody as off", () => {
    for (const now of HOURS)
      expect(statusFor("h1", schedules, now).status, new Date(now).toISOString()).toBe("on_shift");
  });

  it("never calls a task's time outside her hours, and does not move it to her shift", () => {
    const at = (time: string) =>
      isOutsideShift(
        { helperId: "h1", time, scheduledStart: "2026-10-04T15:00:00.000Z" } as never,
        schedule,
      );
    expect(at("11:00 PM")).toBe(false);
    expect(at("12:30 PM")).toBe(false);
    const late = { ...schedule, shiftStart: "14:00" };
    expect(defaultTaskTime("2026-10-04", "2026-10-04", 9 * 60, late)).toBe("10:00");
    expect(defaultTaskTime("2026-10-05", "2026-10-04", 9 * 60, late)).toBe("08:00");
  });

  it("has no Shifts tab, so an old ?tab=shifts link opens the plan", () => {
    expect(SCHEDULE_TABS.map((t) => t.key)).toEqual(["plan", "events", "routines"]);
  });

  it.each(Object.entries(COPY))("%s says nothing about shifts", (_, file) => {
    const left = strings(file.default)
      .filter(([key]) => !BEHIND_THE_SWITCH.has(key))
      .filter(([, text]) => /\bshifts?\b|\bturnos?\b|シフト|班次/i.test(text));
    expect(left).toEqual([]);
  });
});
