import { describe, expect, it } from "vitest";

import type { Helper, Invite } from "@/features/people/people.types";
import type { Task } from "@/features/tasks/task.types";

import { firstNeed, needsYouTotal, type NeedsYouData } from "./needs-you.logic";

const task = (over: Partial<Task>): Task =>
  ({
    id: "t1",
    title: "Laundry",
    time: "9:00 AM",
    helperId: "h1",
    station: "Yaya",
    status: "todo",
    ...over,
  }) as Task;
const rosa = { id: "h1", name: "Rosa Santos", short: "Rosa", initials: "RS" } as Helper;
const invite = (over: Partial<Invite> = {}): Invite =>
  ({ id: "i1", name: "Lorna", claimedName: "", flags: [], ...over }) as Invite;
const vale = (amount: number) =>
  [{ id: "v", helperId: "h1", amount, reason: "", status: "pending" }] as never;
const base = (over: Partial<NeedsYouData> = {}): NeedsYouData => ({
  blocked: [],
  pastDue: [],
  pendingVales: [],
  helpers: [rosa],
  flaggedInvites: [],
  ...over,
});
const when = (t: Task) => t.time;
const peso = (n: number) => `P${n}`;

describe("needsYouTotal", () => {
  it("is zero when nothing waits", () => {
    expect(needsYouTotal(base())).toBe(0);
  });

  it("counts every flag, not every flagged person", () => {
    const flagged = invite({
      flags: [
        { id: "f1", field: "wage", at: "2026-10-01" },
        { id: "f2", field: "shift", at: "2026-10-01" },
      ] as unknown as Invite["flags"],
    });
    expect(needsYouTotal(base({ flaggedInvites: [flagged] }))).toBe(2);
  });

  it("adds tasks and requests together", () => {
    expect(
      needsYouTotal(
        base({
          blocked: [task({ id: "a" })],
          pastDue: [task({ id: "b" }), task({ id: "c" })],
          notices: [invite()],
        }),
      ),
    ).toBe(4);
  });
});

describe("firstNeed keeps the order of the Needs you list", () => {
  it("nothing waiting gives no alert", () => {
    expect(firstNeed(base(), when, peso)).toBeNull();
  });

  it("a stuck task beats a late one and a vale", () => {
    const n = firstNeed(
      base({
        blocked: [task({ title: "Laundry", blockReason: "Out of detergent" })],
        pastDue: [task({ id: "late", title: "Water" })],
        pendingVales: vale(500),
      }),
      when,
      peso,
    );
    expect(n).toEqual({
      key: "dashboard.todayAlertBlocked",
      values: { task: "Laundry", reason: "Out of detergent" },
      lead: "Rosa",
      reason: { text: "Out of detergent" },
      detail: { key: "dashboard.todayAlertOnHold", values: { task: "Laundry" } },
    });
  });

  it("a stuck task nobody has yet has no name to lead with: one plain sentence", () => {
    const n = firstNeed(
      base({ blocked: [task({ helperId: null, blockReason: "Out of detergent" })] }),
      when,
      peso,
    );
    expect(n?.lead).toBeUndefined();
    expect(n?.detail).toBeUndefined();
    expect(n?.key).toBe("dashboard.todayAlertBlocked");
  });

  it("a stuck task of someone who is not on the list has no name either", () => {
    const n = firstNeed(base({ blocked: [task({ helperId: "gone" })] }), when, peso);
    expect(n?.lead).toBeUndefined();
  });

  it("a stuck task with no reason still says it is on hold", () => {
    expect(firstNeed(base({ blocked: [task({ title: "Laundry" })] }), when, peso)?.key).toBe(
      "dashboard.todayAlertBlockedNoReason",
    );
  });

  it("a late task comes before requests", () => {
    const n = firstNeed(base({ pastDue: [task({})], notices: [invite()] }), when, peso);
    expect(n).toEqual({
      key: "dashboard.todayAlertPastDue",
      values: { task: "Laundry", when: "9:00 AM" },
      lead: "Rosa",
      reason: { key: "dashboard.todayAlertLateTask", values: { task: "Laundry" } },
      detail: { key: "dashboard.todayAlertLateWhen", values: { when: "9:00 AM" } },
    });
  });

  it("a vale names the helper and formats the amount", () => {
    const n = firstNeed(base({ pendingVales: vale(1500) }), when, peso);
    expect(n).toEqual({
      key: "dashboard.todayAlertVale",
      values: { name: "Rosa", amount: "P1500" },
    });
  });

  it("uses the name she gave when she claimed the invite, and survives CJK", () => {
    const n = firstNeed(base({ notices: [invite({ claimedName: "李小龙 Lorna" })] }), when, peso);
    expect(n?.values.name).toBe("李小龙 Lorna");
  });

  it("an invite with an empty flag list says nothing", () => {
    expect(firstNeed(base({ flaggedInvites: [invite()] }), when, peso)).toBeNull();
  });
});
