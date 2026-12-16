import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN, uid } from "@/test/ids";

// Boundaries only: the server-function wrapper, the Supabase client and push.
// The handlers are the real code.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate: (d: unknown) => unknown = (d) => d;
    const builder = {
      validator: (fn: (d: unknown) => unknown) => {
        validate = fn;
        return builder;
      },
      handler: (fn: (ctx: { data: unknown }) => unknown) => async (ctx: { data: unknown }) =>
        fn({ data: validate(ctx.data) }),
    };
    return builder;
  },
}));
vi.mock("@/features/notifications/push", () => ({ pushToHelper: vi.fn() }));
vi.mock("@/lib/i18n/locale-cookie", () => ({ readLocale: () => "en" }));

type Reply = { data: unknown; error: { code?: string; message: string } | null };
const db = vi.hoisted(() => ({
  reply: { data: null, error: null } as Reply,
  calls: [] as [string, Record<string, unknown>][],
}));
vi.mock("@/lib/supabase", () => ({
  createAuthedClient: () => ({
    // Who is writing, for the household check every write makes first
    // (lib/household-scope.server.ts). No household is sent here: a legacy tab.
    auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
    from: () => {
      const q = {
        select: () => q,
        eq: () => q,
        single: async () => ({ data: { household_id: "h1", user_type: "primary_manager" } }),
      };
      return q;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      db.calls.push([name, args]);
      return db.reply;
    },
  }),
}));

import { createAppointmentFn, setAppointmentLocationFn } from "./appointment.actions";

const APPT = uid(1);

const set = (location: string | null) =>
  setAppointmentLocationFn({
    data: { token: TOKEN, appointmentId: APPT, location },
  } as Parameters<typeof setAppointmentLocationFn>[0]);

beforeEach(() => {
  db.reply = { data: null, error: null };
  db.calls = [];
});

describe("setAppointmentLocationFn", () => {
  it("calls set_appointment_location with exactly the two documented parameters", async () => {
    db.reply = { data: "St. Luke's", error: null };
    expect(await set("St. Luke's")).toEqual({ status: "saved", location: "St. Luke's" });
    expect(db.calls).toEqual([
      ["set_appointment_location", { p_appointment_id: APPT, p_location: "St. Luke's" }],
    ]);
  });

  it("returns what the database stored, which can differ from what was sent (it trims)", async () => {
    db.reply = { data: "At home", error: null };
    expect(await set("  At home \n")).toEqual({ status: "saved", location: "At home" });
  });

  it("clears with null and reports null", async () => {
    db.reply = { data: null, error: null };
    expect(await set(null)).toEqual({ status: "saved", location: null });
    expect(db.calls[0][1]).toEqual({ p_appointment_id: APPT, p_location: null });
  });

  it("reports unsupported, without throwing, when the function is missing (PGRST202)", async () => {
    db.reply = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    expect(await set("x")).toEqual({ status: "unsupported" });
  });

  it("reports unsupported for a missing column on a write (PGRST204) or read (42703)", async () => {
    db.reply = { data: null, error: { code: "PGRST204", message: "no column" } };
    expect(await set("x")).toEqual({ status: "unsupported" });
    db.reply = { data: null, error: { code: "42703", message: "column does not exist" } };
    expect(await set("x")).toEqual({ status: "unsupported" });
  });

  it.each([
    "Not authenticated",
    "Forbidden: only managers can change an appointment's location",
    "Appointment not found",
    "Keep the location to 120 characters or fewer",
  ])("throws the database's own message: %s", async (message) => {
    db.reply = { data: null, error: { code: "P0001", message } };
    await expect(set("x")).rejects.toThrow(message);
  });

  it("does not treat an error without a code as missing (a network failure must surface)", async () => {
    db.reply = { data: null, error: { message: "fetch failed" } };
    await expect(set("x")).rejects.toThrow("fetch failed");
  });
});

describe("create keeps its parameters", () => {
  it("never sends a location with the appointment itself", async () => {
    db.reply = { data: "new-id", error: null };
    await createAppointmentFn({
      data: {
        token: TOKEN,
        title: "Pedia",
        scheduledTimeIso: "2026-12-05T08:00:00.000Z",
        preps: [],
      },
    } as Parameters<typeof createAppointmentFn>[0]);
    expect(db.calls[0][0]).toBe("create_appointment_with_preps");
    expect(Object.keys(db.calls[0][1]).sort()).toEqual([
      "p_preps",
      "p_recipe_type",
      "p_scheduled_time",
      "p_title",
    ]);
  });
});
