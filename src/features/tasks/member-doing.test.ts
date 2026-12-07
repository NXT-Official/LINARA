import { describe, expect, it } from "vitest";

import { memberDoing } from "./member-doing";
import type { Task } from "./task.types";

let n = 0;
const task = (over: Partial<Task>): Task => ({
  id: `t${++n}`,
  title: "Task",
  time: "",
  helperId: "h1",
  station: "House",
  status: "todo",
  ...over,
});
const at = (time: string, over: Partial<Task> = {}) => task({ time, ...over });
const ids = (r: ReturnType<typeof memberDoing>) => [r.now?.id ?? null, r.next?.id ?? null];

describe("memberDoing", () => {
  it("happy path: names what she is on and what is next", () => {
    const a = at("9:00 AM", { id: "a", status: "in_progress", startedAt: 1000 });
    const b = at("11:00 AM", { id: "b" });
    const c = at("10:00 AM", { id: "c" });
    expect(ids(memberDoing([a, b, c], "h1"))).toEqual(["a", "c"]);
  });

  it("nothing in progress: only a next task", () => {
    const r = memberDoing([at("2:00 PM", { id: "late" }), at("8:00 AM", { id: "early" })], "h1");
    expect(ids(r)).toEqual([null, "early"]);
  });

  it("no tasks at all: nothing", () => {
    expect(memberDoing([], "h1")).toEqual({ now: null, next: null });
  });

  it("every task done: nothing", () => {
    const r = memberDoing(
      [at("8:00 AM", { status: "done" }), at("9:00 AM", { status: "done" })],
      "h1",
    );
    expect(r).toEqual({ now: null, next: null });
  });

  it("only an in-progress task: now, and no next", () => {
    const r = memberDoing([at("8:00 AM", { id: "a", status: "in_progress" })], "h1");
    expect(ids(r)).toEqual(["a", null]);
  });

  it("an in-progress task is never also her next", () => {
    const r = memberDoing(
      [at("8:00 AM", { id: "a", status: "in_progress" }), at("9:00 AM", { id: "b" })],
      "h1",
    );
    expect(ids(r)).toEqual(["a", "b"]);
  });

  it("several in progress: the one started first wins", () => {
    const r = memberDoing(
      [
        at("8:00 AM", { id: "later", status: "in_progress", startedAt: 5000 }),
        at("9:00 AM", { id: "first", status: "in_progress", startedAt: 2000 }),
      ],
      "h1",
    );
    expect(r.now?.id).toBe("first");
  });

  it("several in progress, no start stamps: the earliest scheduled wins", () => {
    const r = memberDoing(
      [
        at("3:00 PM", { id: "pm", status: "in_progress" }),
        at("7:00 AM", { id: "am", status: "in_progress" }),
      ],
      "h1",
    );
    expect(r.now?.id).toBe("am");
  });

  it("several in progress: one with a start stamp beats one without", () => {
    const r = memberDoing(
      [
        at("7:00 AM", { id: "nostamp", status: "in_progress" }),
        at("9:00 AM", { id: "stamped", status: "in_progress", startedAt: 100 }),
      ],
      "h1",
    );
    expect(r.now?.id).toBe("stamped");
  });

  it("several in progress, equal stamps: earliest scheduled, then list order", () => {
    const r = memberDoing(
      [
        at("9:00 AM", { id: "x", status: "in_progress", startedAt: 5 }),
        at("8:00 AM", { id: "y", status: "in_progress", startedAt: 5 }),
        at("8:00 AM", { id: "z", status: "in_progress", startedAt: 5 }),
      ],
      "h1",
    );
    expect(r.now?.id).toBe("y");
  });

  it("a NaN start stamp counts as unknown", () => {
    const r = memberDoing(
      [
        at("7:00 AM", { id: "nan", status: "in_progress", startedAt: Number.NaN }),
        at("9:00 AM", { id: "ok", status: "in_progress", startedAt: 10 }),
      ],
      "h1",
    );
    expect(r.now?.id).toBe("ok");
  });

  it("tasks with no time sort after tasks with one", () => {
    const r = memberDoing([at("", { id: "none" }), at("11:59 PM", { id: "timed" })], "h1");
    expect(r.next?.id).toBe("timed");
  });

  it("only untimed tasks: the first in the list", () => {
    const r = memberDoing([at("", { id: "a" }), at("", { id: "b" })], "h1");
    expect(r.next?.id).toBe("a");
  });

  it("equal times keep the order given", () => {
    const r = memberDoing(
      [at("9:00 AM", { id: "a" }), at("9:00 AM", { id: "b" }), at("9:00 AM", { id: "c" })],
      "h1",
    );
    expect(r.next?.id).toBe("a");
    expect(
      memberDoing([at("9:00 AM", { id: "b" }), at("9:00 AM", { id: "a" })], "h1").next?.id,
    ).toBe("b");
  });

  it.each([
    "",
    "   ",
    "soon",
    "25:00 PM",
    "13:00 PM",
    "0:30 AM",
    "9:75 AM",
    "9 AM",
    "9:00",
    "7:30PMX",
  ])("unreadable time %j sorts last, never first", (bad) => {
    const r = memberDoing([at(bad, { id: "bad" }), at("11:00 PM", { id: "good" })], "h1");
    expect(r.next?.id).toBe("good");
  });

  it("non-string time does not throw", () => {
    const weird = at(undefined as unknown as string, { id: "weird" });
    const nul = at(null as unknown as string, { id: "nul" });
    expect(memberDoing([weird, nul, at("1:00 PM", { id: "ok" })], "h1").next?.id).toBe("ok");
  });

  it("reads 12 AM as midnight and 12 PM as noon", () => {
    const r = memberDoing(
      [
        at("12:00 PM", { id: "noon" }),
        at("12:00 AM", { id: "midnight" }),
        at("1:00 AM", { id: "one" }),
      ],
      "h1",
    );
    expect(r.next?.id).toBe("midnight");
  });

  it("accepts lower case and loose spacing in a time", () => {
    const r = memberDoing([at("10:00 am", { id: "a" }), at("9:30PM", { id: "b" })], "h1");
    expect(r.next?.id).toBe("a");
  });

  it("ignores another member's tasks, even in progress or earlier", () => {
    const r = memberDoing(
      [
        at("6:00 AM", { id: "theirs", helperId: "h2", status: "in_progress", startedAt: 1 }),
        at("6:30 AM", { id: "theirs2", helperId: "h2" }),
        at("6:45 AM", { id: "unassigned", helperId: null }),
        at("10:00 AM", { id: "mine" }),
      ],
      "h1",
    );
    expect(ids(r)).toEqual([null, "mine"]);
  });

  it("nothing for a member with no tasks while others have many", () => {
    expect(memberDoing([at("9:00 AM", { helperId: "h2" })], "h1")).toEqual({
      now: null,
      next: null,
    });
  });

  it("done tasks are ignored, even the earliest", () => {
    const r = memberDoing(
      [at("6:00 AM", { id: "done", status: "done" }), at("9:00 AM", { id: "todo" })],
      "h1",
    );
    expect(r.next?.id).toBe("todo");
  });

  it("cancelled tasks are ignored", () => {
    const r = memberDoing(
      [
        at("6:00 AM", { id: "x", status: "cancelled" }),
        at("7:00 AM", { id: "y", status: "in_progress", startedAt: 1 }),
      ],
      "h1",
    );
    expect(ids(r)).toEqual(["y", null]);
    expect(memberDoing([at("6:00 AM", { status: "cancelled" })], "h1")).toEqual({
      now: null,
      next: null,
    });
  });

  it("blocked (on hold) tasks are neither now nor next", () => {
    const r = memberDoing(
      [at("6:00 AM", { id: "held", status: "blocked" }), at("9:00 AM", { id: "ok" })],
      "h1",
    );
    expect(ids(r)).toEqual([null, "ok"]);
    expect(memberDoing([at("6:00 AM", { status: "blocked" })], "h1")).toEqual({
      now: null,
      next: null,
    });
  });

  it("an unknown status never counts", () => {
    const odd = at("6:00 AM", { id: "odd", status: "paused" as unknown as Task["status"] });
    expect(memberDoing([odd], "h1")).toEqual({ now: null, next: null });
  });

  it("a late task from an earlier day still counts, and leads", () => {
    const yesterday = at("11:00 PM", {
      id: "carried",
      scheduledStart: "2026-09-29T15:00:00.000Z",
    });
    const today = at("8:00 AM", { id: "today", scheduledStart: "2026-09-30T00:00:00.000Z" });
    expect(memberDoing([today, yesterday], "h1").next?.id).toBe("carried");
  });

  it("real start instants beat the clock text when they disagree", () => {
    const a = at("9:00 AM", { id: "a", scheduledStart: "2026-09-30T08:00:00.000Z" });
    const b = at("8:00 AM", { id: "b", scheduledStart: "2026-09-30T09:00:00.000Z" });
    expect(memberDoing([b, a], "h1").next?.id).toBe("a");
  });

  it("a bad scheduledStart falls back to the time text", () => {
    const a = at("9:00 AM", { id: "a", scheduledStart: "not a date" });
    const b = at("8:00 AM", { id: "b", scheduledStart: "" });
    expect(memberDoing([a, b], "h1").next?.id).toBe("b");
  });

  it("does not reorder or mutate the list it is given", () => {
    const list = [at("11:00 AM", { id: "b" }), at("9:00 AM", { id: "a" })];
    const copy = [...list];
    memberDoing(list, "h1");
    expect(list).toEqual(copy);
  });

  it("empty helper id matches nothing assigned to someone", () => {
    expect(memberDoing([at("9:00 AM")], "")).toEqual({ now: null, next: null });
  });
});
