import { createSerializationAdapter } from "@tanstack/react-router";
import { createMiddleware } from "@tanstack/react-start";

import {
  HOUSEHOLD_CHANGED,
  HouseholdChangedError,
  SHOWN_HOUSEHOLD_FIELD,
  announceHouseholdChange,
  getLoadedHousehold,
  householdChangeOf,
} from "./household-scope";

/**
 * Carries HouseholdChangedError from the server function to the browser with
 * its code and household (registered in start.ts). Without it TanStack sends
 * an Error's `message` alone, and the browser can't tell the refusal from any
 * other failure.
 */
export const householdChangedAdapter = createSerializationAdapter({
  key: "linara-household-changed",
  test: (value: unknown): value is HouseholdChangedError =>
    value instanceof Error && (value as { code?: unknown }).code === HOUSEHOLD_CHANGED,
  toSerializable: (e: HouseholdChangedError) => ({
    message: e.message,
    householdId: e.householdId,
    householdName: e.householdName,
  }),
  fromSerializable: (v: {
    message: string;
    householdId: string | null;
    householdName: string | null;
  }) => new HouseholdChangedError(v.message, v.householdId, v.householdName),
});

type Next = (ctx?: { sendContext?: Record<string, string> }) => Promise<unknown>;

/**
 * The browser side of every server function call (registered globally in
 * start.ts, so no call site changes): it sends the household this tab loaded,
 * and when the server refuses because the account is in another household now
 * (HOUSEHOLD_CHANGED) it shows the one notice and reloads into it. The error
 * still reaches the caller, so nothing is kept as if it had saved.
 */
export async function sendShownHousehold<T>({ next }: { next: Next }): Promise<T> {
  const shown = getLoadedHousehold();
  try {
    return (await next(
      shown ? { sendContext: { [SHOWN_HOUSEHOLD_FIELD]: shown } } : undefined,
    )) as T;
  } catch (err) {
    const change = householdChangeOf(err);
    if (change) announceHouseholdChange(change);
    throw err;
  }
}

export const householdScopeMiddleware = createMiddleware({ type: "function" }).client(({ next }) =>
  sendShownHousehold<Awaited<ReturnType<typeof next>>>({ next: next as Next }),
);
