import { describe, expect, it, vi } from "vitest";

import { signInLive, watchTables, type LiveClient } from "./live-changes";

/**
 * A stand-in for Supabase Realtime, as it was seen to behave on dev
 * (2026-12-14): a channel with any table that isn't in the publication
 * receives nothing at all, and one listener that isn't signed in stops the
 * changes of its table for everybody.
 */
function liveServer(published: string[]) {
  type Binding = { table: string; filter: string; hear: () => void };
  type Channel = { bindings: Binding[]; token: string | null; status?: (s: string) => void };
  const channels = new Set<Channel>();
  const topics: string[] = [];
  const connect = () => {
    let token: string | null = null;
    const client = {
      realtime: {
        setAuth: async (t?: string | null) => {
          token = t ?? null;
          for (const c of mine) c.token = token;
        },
      },
      channel: (topic: string) => {
        topics.push(topic);
        const c: Channel = { bindings: [], token: null };
        const api = {
          on: (_: string, f: { table: string; filter: string }, hear: () => void) => {
            c.bindings.push({ table: f.table, filter: f.filter, hear });
            return api;
          },
          subscribe: (status?: (s: string) => void) => {
            c.token = token;
            c.status = status;
            channels.add(c);
            mine.add(c);
            return api;
          },
          raw: c,
        };
        return api;
      },
      removeChannel: async (api: { raw: Channel }) => {
        channels.delete(api.raw);
        mine.delete(api.raw);
        api.raw.status?.("CLOSED");
      },
    };
    const mine = new Set<Channel>();
    return client as unknown as LiveClient;
  };
  const change = (table: string, filter = "household_id=eq.h1") => {
    const live = [...channels].filter((c) => c.bindings.every((b) => published.includes(b.table)));
    const listeners = live.flatMap((c) =>
      c.bindings.filter((b) => b.table === table).map((b) => ({ ...b, token: c.token })),
    );
    if (listeners.some((l) => !l.token)) return;
    for (const l of listeners) if (l.filter === filter) l.hear();
  };
  return { connect, change, channels, topics };
}

const tables = (heard: string[]) =>
  ["tickets", "appointments", "pantry_items"].map((table) => ({
    table,
    filter: "household_id=eq.h1",
    onChange: () => heard.push(table),
  }));

describe("live changes", () => {
  it("hears task changes even where another table isn't switched on for live updates", () => {
    const server = liveServer(["tickets", "quick_utos"]);
    const web = server.connect();
    const heard: string[] = [];
    signInLive(web, "token");
    watchTables(web, tables(heard));
    server.change("tickets");
    server.change("pantry_items");
    expect(heard).toEqual(["tickets"]);
  });

  it("hears every table once they are all switched on", () => {
    const server = liveServer(["tickets", "appointments", "pantry_items"]);
    const web = server.connect();
    const heard: string[] = [];
    signInLive(web, "token");
    watchTables(web, tables(heard));
    for (const t of ["tickets", "appointments", "pantry_items"]) server.change(t);
    expect(heard).toEqual(["tickets", "appointments", "pantry_items"]);
  });

  it("doesn't silence the member's phone", () => {
    const server = liveServer(["tickets"]);
    const phone = server.connect();
    const onPhone: string[] = [];
    signInLive(phone, "her-token");
    watchTables(phone, tables(onPhone).slice(0, 1));
    const web = server.connect();
    signInLive(web, "token");
    watchTables(web, tables([]));
    server.change("tickets");
    expect(onPhone).toEqual(["tickets"]);
  });

  it("listens to nothing while signed out", () => {
    const server = liveServer(["tickets"]);
    const web = server.connect();
    expect(signInLive(web, null)).toBe(false);
    expect(signInLive(web, "")).toBe(false);
    expect(server.channels.size).toBe(0);
  });

  it("stops hearing once it's taken down, and doesn't report that as an outage", () => {
    const server = liveServer(["tickets"]);
    const web = server.connect();
    const heard: string[] = [];
    const onClosed = vi.fn();
    signInLive(web, "token");
    const stop = watchTables(web, tables(heard), onClosed);
    stop();
    server.change("tickets");
    expect(heard).toEqual([]);
    expect(server.channels.size).toBe(0);
    expect(onClosed).not.toHaveBeenCalled();
  });

  it("reports an unexpected close once, however many tables drop together", () => {
    const server = liveServer(["tickets"]);
    const web = server.connect();
    const onClosed = vi.fn();
    signInLive(web, "token");
    watchTables(web, tables([]), onClosed);
    for (const c of server.channels) c.status?.("CHANNEL_ERROR");
    expect(onClosed).not.toHaveBeenCalled(); // the client retries these itself
    for (const c of server.channels) c.status?.("CLOSED");
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("never reuses a topic, so a quick re-run can't join one twice", () => {
    const server = liveServer(["tickets"]);
    const web = server.connect();
    signInLive(web, "token");
    watchTables(web, tables([]))();
    watchTables(web, tables([]));
    expect(new Set(server.topics).size).toBe(6);
  });
});
