import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Live database changes (Supabase Realtime) for the manager's screens.
 *
 * Two things were wrong until 2026-12-14, and either one silences it:
 * - All tables shared one channel. Realtime refuses a whole channel when one
 *   of its tables isn't in the `supabase_realtime` publication, so task
 *   changes never arrived where pantry_items wasn't added. Each table now has
 *   a channel of its own.
 * - The connection wasn't signed in. The tables' policies call functions a
 *   signed-out reader may not run, and Realtime then drops the change for
 *   every listener, the members' phones included.
 */
export type LiveClient = Pick<SupabaseClient, "realtime" | "channel" | "removeChannel">;

export type LiveTable = {
  table: string;
  /** Realtime's filter, e.g. `household_id=eq.<id>`. */
  filter: string;
  onChange: () => void;
};

/**
 * Signs the live connection in (again, with a renewed token: open channels
 * carry on with it). False without a token: then nothing may be watched.
 */
export function signInLive(client: LiveClient, token: string | null | undefined): boolean {
  if (!token) return false;
  client.realtime.setAuth(token).catch((err) => {
    console.error("[Realtime] Couldn't sign the live connection in:", err);
  });
  return true;
}

/**
 * Calls `onChange` on any change to a table's matching rows. `onClosed` runs
 * once if a channel closes by itself: it's gone from the socket then and has
 * to be built again (errors and timeouts are retried by the client). Returns
 * what takes it all down.
 */
export function watchTables(
  client: LiveClient,
  tables: LiveTable[],
  onClosed?: () => void,
): () => void {
  // removeChannel() reports CLOSED too; that is no outage.
  let over = false;
  const closed = () => {
    if (over) return;
    over = true;
    onClosed?.();
  };
  // A fresh topic per run: removeChannel() is async, and channel(name) hands
  // back any not-yet-removed channel with that name, already joined.
  const run = crypto.randomUUID();
  const channels = tables.map(({ table, filter, onChange }) =>
    client
      .channel(`live-${table}:${run}`)
      .on("postgres_changes", { event: "*", schema: "public", table, filter }, onChange)
      .subscribe((status) => {
        if (status === "CLOSED") closed();
      }),
  );
  return () => {
    over = true;
    for (const channel of channels) void client.removeChannel(channel);
  };
}
