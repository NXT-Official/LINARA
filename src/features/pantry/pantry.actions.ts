import { currentT } from "@/lib/i18n/current-t";
import { createServerFn } from "@tanstack/react-start";

import { createAuthedClient } from "@/lib/supabase";
import { assertChanged, requireShownHousehold } from "@/lib/household-scope.server";

// --------------------------------------------------------------------------
// Pantry stock levels (`pantry_items`) -- closes KNOWN_GAPS.md Open Gap #23.
// `pantry_items` was already part of the original Story_3 core schema (see
// architecture.md Section 8, item 8) with household-scoped RLS
// (`pantry_items_isolation`) already live -- this file is purely the missing
// application layer, no migration needed. Mirrors grocery.actions.ts's shape
// exactly: no manager-only role check beyond what RLS already enforces,
// since stock-taking is "shared with the Cook" (see pantry-section.tsx's own
// copy), not a manager-sensitive action like wage or budget.
// --------------------------------------------------------------------------

export interface PantryItemRow {
  id: string;
  name: string;
  qty: number;
  unit: string;
  par: number;
  category: string;
  updated_at: string;
}

/** Lists every pantry item in the caller's household. */
export const listPantryItemsFn = createServerFn({ method: "POST" })
  .validator((data: { token: string }) => data)
  .handler(async ({ data }) => {
    const { token } = data;

    const authedClient = createAuthedClient(token);
    const { data: rows, error } = await authedClient
      .from("pantry_items")
      .select("*")
      .order("name", { ascending: true });

    if (error) {
      throw new Error(error.message);
    }

    return (rows ?? []) as PantryItemRow[];
  });

/** Adds a new pantry item, stocked at the given starting quantity/par. */
export const insertPantryItemFn = createServerFn({ method: "POST" })
  .validator(
    (data: {
      token: string;
      name: string;
      qty: number;
      unit: string;
      par: number;
      category: string;
    }) => data,
  )
  .handler(async ({ data, context }) => {
    const { token, name, qty, unit, par, category } = data;

    const authedClient = createAuthedClient(token);
    const scope = await requireShownHousehold(authedClient, context);

    const { data: row, error } = await authedClient
      .from("pantry_items")
      .insert({ household_id: scope.householdId, name, qty, unit, par, category })
      .select("id")
      .single();

    if (error || !row) {
      throw new Error(error?.message || currentT()("pantry.errAddItem"));
    }

    return { id: row.id as string };
  });

/** Sets a pantry item's current quantity -- powers both the +/- adjust
 * buttons and the direct qty edit, which both resolve to an absolute qty
 * client-side before calling this (same "single mutator, callers compute
 * the delta" shape the old local-only mock already had). */
export const updatePantryItemQtyFn = createServerFn({ method: "POST" })
  .validator((data: { token: string; itemId: string; qty: number }) => data)
  .handler(async ({ data, context }) => {
    const { token, itemId, qty } = data;

    const authedClient = createAuthedClient(token);
    await requireShownHousehold(authedClient, context);
    const { data: changed, error } = await authedClient
      .from("pantry_items")
      .update({ qty, updated_at: new Date().toISOString() })
      .eq("id", itemId)
      .select("id");

    if (error) {
      throw new Error(error.message);
    }
    assertChanged(changed);

    return { itemId, qty };
  });

/** Changes an item's details (name, unit, par, shelf). Stock goes through updatePantryItemQtyFn. */
export const updatePantryItemFn = createServerFn({ method: "POST" })
  .validator(
    (data: {
      token: string;
      itemId: string;
      name: string;
      unit: string;
      par: number;
      category: string;
    }) => data,
  )
  .handler(async ({ data, context }) => {
    const { token, itemId, name, unit, par, category } = data;

    const authedClient = createAuthedClient(token);
    await requireShownHousehold(authedClient, context);
    const { data: changed, error } = await authedClient
      .from("pantry_items")
      .update({ name, unit, par, category, updated_at: new Date().toISOString() })
      .eq("id", itemId)
      .select("id");

    if (error) {
      throw new Error(error.message);
    }
    assertChanged(changed);

    return { itemId };
  });

/** Removes a pantry item entirely. */
export const deletePantryItemFn = createServerFn({ method: "POST" })
  .validator((data: { token: string; itemId: string }) => data)
  .handler(async ({ data, context }) => {
    const { token, itemId } = data;

    const authedClient = createAuthedClient(token);
    await requireShownHousehold(authedClient, context);
    const { data: gone, error } = await authedClient
      .from("pantry_items")
      .delete()
      .eq("id", itemId)
      .select("id");

    if (error) {
      throw new Error(error.message);
    }
    assertChanged(gone);

    return { itemId };
  });
