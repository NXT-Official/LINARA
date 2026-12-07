import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({ createAuthedClient: vi.fn() }));
vi.mock("@/features/notifications/push", () => ({ pushToHelper: vi.fn() }));

import { prepsToRpc } from "./appointment.actions";

const draft = (helperId: string) => ({
  title: "Pack bags",
  helperId,
  scheduledStartIso: "2026-12-04T12:00:00.000Z",
  leadMinutes: 60,
});

describe("prepsToRpc assignee", () => {
  it("sends an unassigned prep task as null, never an empty string (uuid column)", () => {
    expect(prepsToRpc([draft("")])[0].helper_id).toBeNull();
  });

  it("keeps a real assignee id", () => {
    const id = "11111111-1111-1111-1111-111111111111";
    expect(prepsToRpc([draft(id)])[0].helper_id).toBe(id);
  });

  it("maps every field for several rows", () => {
    const out = prepsToRpc([draft(""), { ...draft("x"), notes: "n" }]);
    expect(out).toHaveLength(2);
    expect(out[1]).toMatchObject({ notes: "n", lead_minutes: 60, helper_id: "x" });
    expect(out[0].notes).toBeNull();
  });
});
