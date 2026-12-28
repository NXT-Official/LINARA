// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Invite } from "@/features/people/people.types";
import { mockMatchMedia } from "@/test/match-media";

import type { ScheduleStore } from "../hooks/use-schedules";
import type { HelperSchedule } from "../shift.types";
import { ShiftsSection } from "./shifts-section";

// Rest days show only while HR does (lib/hr-section.ts). ON here keeps that
// behaviour tested for the day it comes back; the "HR hidden" tests turn it off.
const hr = vi.hoisted(() => ({ on: true }));
vi.mock("@/lib/hr-section", async (original) => ({
  ...(await original<typeof import("@/lib/hr-section")>()),
  get HR_SECTION_ENABLED() {
    return hr.on;
  },
}));

afterEach(() => {
  cleanup();
  hr.on = true;
});

const invite = (id: string, name: string): Invite =>
  ({ id, name, station: "Kitchen", status: "active" }) as unknown as Invite;

const sched = (weeklyRestDay: number): HelperSchedule => ({
  shiftStart: "06:00",
  shiftEnd: "18:00",
  weeklyRestDay,
});

const store = (
  byHelper: Record<string, HelperSchedule>,
  update: ScheduleStore["update"] = vi.fn(async () => {}),
): ScheduleStore => ({ byHelper, update }) as unknown as ScheduleStore;

const editRow = (name: string) =>
  screen.getByRole("button", { name: (n) => n.startsWith(`Edit shift: ${name},`) });

describe("ShiftsSection", () => {
  it.each([
    [1, "1 member"],
    [2, "2 members"],
  ])("counts %i active members with the right singular or plural", (n, text) => {
    const list = Array.from({ length: n }, (_, i) => invite(`h${i}`, `Member ${i}`));
    const by = Object.fromEntries(list.map((h) => [h.id, sched(0)]));
    render(<ShiftsSection schedules={store(by)} helpers={list} />);
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText("1 members")).toBeNull();
  });

  it("shows the empty state with a Go to People button when there is nobody", () => {
    const onGoToPeople = vi.fn();
    render(<ShiftsSection schedules={store({})} helpers={[]} onGoToPeople={onGoToPeople} />);
    expect(screen.getByRole("heading", { name: "No members yet" })).toBeTruthy();
    expect(screen.getByText("members").className).toContain("text-accent-word");
    expect(screen.getByText(/Invite a member from/).textContent).toBe(
      "Invite a member from People to set their shift.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Go to People" }));
    expect(onGoToPeople).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /Edit shift/ })).toBeNull();
  });

  it("leaves the button out when there is nowhere to go", () => {
    render(<ShiftsSection schedules={store({})} helpers={[]} />);
    expect(screen.queryByRole("button", { name: "Go to People" })).toBeNull();
  });

  it("shows one row with name, role, hours and a Working / Rest day legend", () => {
    render(<ShiftsSection schedules={store({ a: sched(0) })} helpers={[invite("a", "Rosa")]} />);
    expect(screen.getByText("Rosa")).toBeTruthy();
    expect(screen.getByText("Kitchen")).toBeTruthy();
    expect(screen.getByText("6:00 AM – 6:00 PM")).toBeTruthy();
    expect(screen.getByText("Working")).toBeTruthy();
    expect(screen.getByText("Rest day")).toBeTruthy();
    expect(editRow("Rosa").getAttribute("aria-label")).toBe("Edit shift: Rosa, 6:00 AM – 6:00 PM");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("copes with a very long and a CJK name without losing it", () => {
    const long = "Maria Concepcion de la Santisima Trinidad ".repeat(5).trim();
    render(
      <ShiftsSection
        schedules={store({ a: sched(1), b: sched(2) })}
        helpers={[invite("a", long), invite("b", "玛丽亚·桑托斯")]}
      />,
    );
    expect(screen.getByText(long)).toBeTruthy();
    expect(screen.getByText("玛丽亚·桑托斯")).toBeTruthy();
  });

  it("skips a member who has no schedule yet instead of crashing", () => {
    render(
      <ShiftsSection
        schedules={store({ a: sched(0) })}
        helpers={[invite("a", "Rosa"), invite("b", "Nobody")]}
      />,
    );
    expect(screen.queryByText("Nobody")).toBeNull();
  });

  it("is look-only when read only", () => {
    render(
      <ShiftsSection schedules={store({ a: sched(0) })} helpers={[invite("a", "Rosa")]} readOnly />,
    );
    expect(screen.getByText("Rosa")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Edit shift/ })).toBeNull();
  });

  it("warns when everyone rests the same day, and not for one member", () => {
    const { rerender } = render(
      <ShiftsSection
        schedules={store({ a: sched(0), b: sched(0) })}
        helpers={[invite("a", "Rosa"), invite("b", "Ana")]}
      />,
    );
    expect(screen.getByRole("status").textContent).toContain("No one covers Sunday");
    rerender(<ShiftsSection schedules={store({ a: sched(0) })} helpers={[invite("a", "Rosa")]} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("opens the editor with the member's hours and rest day, and Cancel saves nothing", () => {
    const update = vi.fn(async () => {});
    render(
      <ShiftsSection
        schedules={store({ a: sched(0) }, update as unknown as ScheduleStore["update"])}
        helpers={[invite("a", "Rosa")]}
      />,
    );
    fireEvent.click(editRow("Rosa"));
    const dialog = screen.getByRole("dialog", { name: "Shift" });
    expect((within(dialog).getByLabelText("Starts") as HTMLInputElement).value).toBe("06:00");
    expect((within(dialog).getByLabelText("Ends") as HTMLInputElement).value).toBe("18:00");
    expect(
      within(dialog).getByRole("button", { name: "Sunday" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      within(dialog).getByRole("button", { name: "Monday" }).getAttribute("aria-pressed"),
    ).toBe("false");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(update).not.toHaveBeenCalled();
  });

  it("saves the changed hours and rest day, once on a double tap, and closes", async () => {
    let finish: () => void = () => {};
    const update = vi.fn(() => new Promise<void>((r) => (finish = r)));
    render(
      <ShiftsSection
        schedules={store({ a: sched(0) }, update as unknown as ScheduleStore["update"])}
        helpers={[invite("a", "Rosa")]}
      />,
    );
    fireEvent.click(editRow("Rosa"));
    fireEvent.change(screen.getByLabelText("Starts"), { target: { value: "07:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Wednesday" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(screen.getByRole("button", { name: /Saving/ }));
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith("a", {
      shiftStart: "07:30",
      shiftEnd: "18:00",
      weeklyRestDay: 3,
      breakStart: undefined,
      breakEnd: undefined,
    });
    finish();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("shows the reason when the save fails and stays open", async () => {
    const update = vi.fn(async () => {
      throw new Error("Shift must end after it starts");
    });
    render(
      <ShiftsSection
        schedules={store({ a: sched(0) }, update as unknown as ScheduleStore["update"])}
        helpers={[invite("a", "Rosa")]}
      />,
    );
    fireEvent.click(editRow("Rosa"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Shift must end after it starts")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });
});

describe("ShiftsSection on desktop", () => {
  const original = window.matchMedia;
  beforeEach(() => {
    mockMatchMedia(true);
  });
  afterEach(() => {
    window.matchMedia = original;
  });

  const stayOut = (id: string, name: string) =>
    ({ ...invite(id, name), employment: "live-out" }) as unknown as Invite;

  it("says each row's rest day in words, with the employment under the name", () => {
    render(
      <ShiftsSection
        schedules={store({ a: sched(0), b: sched(6) })}
        helpers={[stayOut("a", "Lourdes"), stayOut("b", "Rudy")]}
      />,
    );
    expect(screen.getByText("Rest day: Sunday")).toBeTruthy();
    expect(screen.getByText("Rest day: Saturday")).toBeTruthy();
    expect(screen.getAllByText("Stay-out")).toHaveLength(2);
    // One row each, one set of day chips each: not a second copy for another width.
    expect(screen.getAllByRole("button", { name: /Edit shift/ })).toHaveLength(2);
    expect(screen.getAllByText("6:00 AM – 6:00 PM")).toHaveLength(2);
  });

  it("a member without an employment simply has no second line, and a read-only row still names the rest day", () => {
    render(
      <ShiftsSection schedules={store({ a: sched(1) })} helpers={[invite("a", "Rosa")]} readOnly />,
    );
    expect(screen.queryByText("Stay-out")).toBeNull();
    expect(screen.queryByText("On-site")).toBeNull();
    expect(screen.getByText("Rest day: Monday")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Edit shift/ })).toBeNull();
  });

  it("opens the editor as a 440px panel from the right edge, and Cancel, Save and Escape still work", async () => {
    const update = vi.fn(async () => {});
    render(
      <ShiftsSection
        schedules={store({ a: sched(0) }, update as unknown as ScheduleStore["update"])}
        helpers={[stayOut("a", "Rosa")]}
      />,
    );
    fireEvent.click(editRow("Rosa"));
    const dialog = screen.getByRole("dialog", { name: "Shift" });
    expect(dialog.className).toContain("w-[27.5rem]");
    expect(dialog.className).toContain("right-0");
    expect(dialog.className).not.toContain("left-1/2");
    fireEvent.click(within(dialog).getByRole("button", { name: "Wednesday" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(update).toHaveBeenCalledTimes(1);
    fireEvent.click(editRow("Rosa"));
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Shift" }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("an empty household keeps the one wide card and the Go to People button", () => {
    const onGoToPeople = vi.fn();
    render(<ShiftsSection schedules={store({})} helpers={[]} onGoToPeople={onGoToPeople} />);
    const card = screen.getByRole("heading", { name: "No members yet" }).parentElement!;
    expect(card.className).toContain("lg:min-h-[26rem]");
    fireEvent.click(screen.getByRole("button", { name: "Go to People" }));
    expect(onGoToPeople).toHaveBeenCalledTimes(1);
  });
});

describe("ShiftsSection while HR is hidden", () => {
  it.each([true, false])("shows hours only, no rest day anywhere (desktop: %s)", (desktop) => {
    const original = window.matchMedia;
    mockMatchMedia(desktop);
    hr.on = false;
    const { container } = render(
      <ShiftsSection
        schedules={store({ a: sched(0), b: sched(0) })}
        helpers={[invite("a", "Rosa"), invite("b", "Ana")]}
      />,
    );
    expect(screen.getAllByText("6:00 AM – 6:00 PM")).toHaveLength(2);
    // Both rest on Sunday: the "No one covers" warning must not come up either.
    expect(screen.queryByRole("status")).toBeNull();
    expect(container.innerHTML).not.toMatch(/rest day|Working|No one covers|Sunday/i);
    window.matchMedia = original;
  });

  it("edits the hours without a day picker, and sends the saved rest day back unchanged", async () => {
    hr.on = false;
    const update = vi.fn(async () => {});
    render(
      <ShiftsSection
        schedules={store({ a: sched(4) }, update as unknown as ScheduleStore["update"])}
        helpers={[invite("a", "Rosa")]}
      />,
    );
    fireEvent.click(editRow("Rosa"));
    const dialog = screen.getByRole("dialog", { name: "Shift" });
    expect(within(dialog).queryByRole("button", { name: "Thursday" })).toBeNull();
    expect(dialog.textContent).not.toMatch(/rest/i);
    fireEvent.change(within(dialog).getByLabelText("Starts"), { target: { value: "07:30" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(update).toHaveBeenCalledWith(
      "a",
      expect.objectContaining({ shiftStart: "07:30", weeklyRestDay: 4 }),
    );
  });
});
