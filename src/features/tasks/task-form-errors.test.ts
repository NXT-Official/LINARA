import { describe, expect, it } from "vitest";

import { LIMITS } from "@/lib/input-rules";

import { MAX_NOTE, MAX_TITLE, taskFormErrors } from "./task.utils";

const form = (over: object) => ({ title: "Mop", date: "2026-12-14", time: "08:00", ...over });

describe("taskFormErrors, lengths", () => {
  it("uses the server's own limits", () => {
    expect([MAX_TITLE, MAX_NOTE]).toEqual([LIMITS.title, LIMITS.note]);
  });

  it("an old text over the limit doesn't block an edit that leaves it alone", () => {
    const note = "n".repeat(900);
    expect(taskFormErrors(form({ note }), { title: "Mop", note })).toEqual({});
    expect(taskFormErrors(form({ note: note + "!" }), { title: "Mop", note }).note).toBeTruthy();
  });

  it("an empty title asks for a name, not for a shorter one", () => {
    expect(taskFormErrors(form({ title: "   " })).title).toBe("Give the task a name.");
  });
});
