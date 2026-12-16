import { describe, expect, it } from "vitest";
import { defaultSerovalPlugins, makeSerovalPlugin } from "@tanstack/router-core/ssr/client";
import { fromCrossJSON, toCrossJSONAsync } from "seroval";

import { HouseholdChangedError, householdChangeOf } from "./household-scope";
import { householdChangedAdapter } from "./household-scope.middleware";

/**
 * A server function's error crosses to the browser through seroval with
 * TanStack's plugins (start-server-core's handler serialises it, the client
 * fetcher deserialises it). Run that same round trip: the refusal must arrive
 * with its code and household, or the browser can't tell it from any failure.
 */
async function overTheWire(value: unknown, withAdapter: boolean) {
  const plugins = withAdapter
    ? [makeSerovalPlugin(householdChangedAdapter), ...defaultSerovalPlugins]
    : [...defaultSerovalPlugins];
  const json = JSON.parse(
    JSON.stringify(await toCrossJSONAsync(value, { refs: new Map(), plugins })),
  );
  return fromCrossJSON(json, { refs: new Map(), plugins });
}

const refusal = () =>
  new HouseholdChangedError(
    "You switched to QA Test Household on another device. This page will reload.",
    "10000000-0000-4000-8000-000000000002",
    "QA Test Household",
  );

describe("the refusal on the wire", () => {
  it("without the adapter only the message survives (why the adapter exists)", async () => {
    const got = await overTheWire({ error: refusal() }, false);
    expect(householdChangeOf((got as { error: unknown }).error)).toBeNull();
  });

  it("with it the browser gets the code, the household and the message", async () => {
    const got = (await overTheWire({ error: refusal() }, true)) as { error: unknown };
    expect(got.error).toBeInstanceOf(Error);
    expect(got.error).toMatchObject({
      code: "HOUSEHOLD_CHANGED",
      householdId: "10000000-0000-4000-8000-000000000002",
      householdName: "QA Test Household",
      message: "You switched to QA Test Household on another device. This page will reload.",
    });
    expect(householdChangeOf(got.error)).toEqual({
      householdId: "10000000-0000-4000-8000-000000000002",
      householdName: "QA Test Household",
    });
  });

  it("an account left with no household arrives as such", async () => {
    const got = (await overTheWire(new HouseholdChangedError("x", null, null), true)) as Error;
    expect(householdChangeOf(got)).toEqual({ householdId: null, householdName: null });
  });

  it("every other error still crosses as before: a plain Error with its message", async () => {
    const plain = Object.assign(new Error("Couldn't save that."), { code: "23505" });
    const got = (await overTheWire(plain, true)) as Error;
    expect(got).toBeInstanceOf(Error);
    expect(got.message).toBe("Couldn't save that.");
    expect(householdChangeOf(got)).toBeNull();
    expect((got as { code?: unknown }).code).toBeUndefined();
  });

  it("a look-alike without the code isn't taken for the refusal", () => {
    expect(householdChangedAdapter.test(new Error("HOUSEHOLD_CHANGED"))).toBe(false);
    expect(householdChangedAdapter.test({ code: "HOUSEHOLD_CHANGED" })).toBe(false);
    expect(householdChangedAdapter.test(refusal())).toBe(true);
  });
});
