import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import {
  deletePantryItemFn,
  insertPantryItemFn,
  listPantryItemsFn,
  updatePantryItemFn,
  updatePantryItemQtyFn,
  type PantryItemRow,
} from "../pantry.actions";
import type { PantryItem } from "../pantry.types";
import { useT } from "@/lib/i18n/locale-context";

export type PantryStore = {
  items: PantryItem[];
  /** False until the first load has finished (either way): an empty list before that is not "nothing". */
  loaded: boolean;
  adjust: (id: string, delta: number) => void;
  setQty: (id: string, qty: number) => void;
  add: (item: Omit<PantryItem, "id">) => void;
  /** Adds a batch (the starter list); false if nothing was saved. */
  /** Name, unit, par and shelf. Stock goes through setQty. */
  edit: (id: string, patch: Omit<PantryItem, "id" | "qty">) => void;
  remove: (id: string) => void;
  refresh: () => Promise<void>;
};

function toPantryItem(row: PantryItemRow): PantryItem {
  return {
    id: row.id,
    name: row.name,
    qty: Number(row.qty),
    unit: row.unit,
    par: Number(row.par),
    category: row.category as PantryItem["category"],
  };
}

/** One item's stock save: what the server has confirmed, and what the person last saw. */
type QtySync = { confirmed: number; desired: number; inFlight: boolean };

/**
 * Household stock levels -- real Supabase-backed as of KNOWN_GAPS.md Closed
 * Gap C23. `items` is fetched on mount/token change and refetched after every
 * write, same "write then refresh" pattern as useVales/useLedger/useUtos/
 * useGroceryList. Quantities still round to 2dp and never go below zero,
 * same invariant the old local-only mock enforced.
 */
export function usePantry({ token, ready }: { token: string | null; ready: boolean }): PantryStore {
  const t = useT();
  const [items, setItems] = useState<PantryItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  // The same list as `items`, readable between renders: several taps can land
  // before React renders once, and each must build on the one before.
  const itemsRef = useRef<PantryItem[]>([]);
  // An item with a count save under way or waiting. One save per item is in
  // flight at a time; taps meanwhile only move `desired`, and the latest value
  // goes out after the one in flight (so responses can never land out of order).
  const sync = useRef(new Map<string, QtySync>());
  // Bumped by every tap; a refresh that began before a tap must not undo it.
  const version = useRef(0);
  const touched = useRef(new Map<string, number>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const applyItems = (next: PantryItem[]) => {
    itemsRef.current = next;
    if (mounted.current) setItems(next);
  };

  const refresh = useCallback(async () => {
    if (!token) return;
    const startedAt = version.current;
    const rows = await listPantryItemsFn({ data: { token } });
    applyItems(
      rows.map(toPantryItem).map((fresh) => {
        const busy = sync.current.has(fresh.id) || (touched.current.get(fresh.id) ?? 0) > startedAt;
        if (!busy) return fresh;
        const local = itemsRef.current.find((p) => p.id === fresh.id);
        return local ? { ...fresh, qty: local.qty } : fresh;
      }),
    );
  }, [token]);

  useEffect(() => {
    if (!ready || !token) return;
    refresh()
      .catch((err) => {
        console.error("[usePantry] Failed to load pantry:", err);
      })
      .finally(() => setLoaded(true));
  }, [ready, token, refresh]);

  const flush = async (id: string, entry: QtySync, authToken: string) => {
    entry.inFlight = true;
    let sentAny = false;
    try {
      while (entry.desired !== entry.confirmed) {
        const sent = entry.desired;
        await updatePantryItemQtyFn({ data: { token: authToken, itemId: id, qty: sent } });
        sentAny = true;
        if (sync.current.get(id) !== entry) return; // the item was removed meanwhile
        entry.confirmed = sent;
      }
    } catch (err) {
      if (sync.current.get(id) !== entry) return;
      console.error("[usePantry] Failed to update pantry qty:", err);
      // Back to the last count the server confirmed, and say so.
      entry.desired = entry.confirmed;
      applyItems(itemsRef.current.map((p) => (p.id === id ? { ...p, qty: entry.confirmed } : p)));
      if (mounted.current) toast.error(t("pantry.hindiNaSaveAngPantry"));
      sentAny = true;
    } finally {
      if (sync.current.get(id) === entry) sync.current.delete(id);
      entry.inFlight = false;
    }
    if (sentAny && mounted.current) refresh().catch(() => {});
  };

  const setQty = (id: string, qty: number) => {
    if (!token) return;
    const current = itemsRef.current.find((p) => p.id === id);
    if (!current) return;
    const clamped = Math.max(0, Math.round(qty * 100) / 100);
    let entry = sync.current.get(id);
    if (entry) {
      entry.desired = clamped;
    } else {
      entry = { confirmed: current.qty, desired: clamped, inFlight: false };
      sync.current.set(id, entry);
    }
    touched.current.set(id, ++version.current);
    applyItems(itemsRef.current.map((p) => (p.id === id ? { ...p, qty: clamped } : p)));
    if (!entry.inFlight) void flush(id, entry, token);
  };

  const adjust = (id: string, delta: number) => {
    const base = sync.current.get(id)?.desired ?? itemsRef.current.find((p) => p.id === id)?.qty;
    if (base === undefined) return;
    setQty(id, base + delta);
  };

  const add = (item: Omit<PantryItem, "id">) => {
    if (!token || !item.name.trim()) return;
    insertPantryItemFn({
      data: {
        token,
        name: item.name.trim(),
        qty: item.qty,
        unit: item.unit.trim() || "pcs",
        par: item.par,
        category: item.category,
      },
    })
      .then(() => refresh())
      .catch((err) => {
        console.error("[usePantry] Failed to add pantry item:", err);
        toast.error(t("pantry.hindiNaAddAngPantry"));
      });
  };

  /** Adds a batch (the starter list). Resolves false if nothing was saved. */
  const edit = (id: string, patch: Omit<PantryItem, "id" | "qty">) => {
    if (!token || !patch.name.trim()) return;
    updatePantryItemFn({
      data: {
        token,
        itemId: id,
        name: patch.name.trim(),
        unit: patch.unit.trim() || "pcs",
        par: patch.par,
        category: patch.category,
      },
    })
      .then(() => refresh())
      .catch((err) => {
        console.error("[usePantry] Failed to edit pantry item:", err);
        toast.error(t("pantry.hindiNaSaveAngPantry"));
      });
  };

  const remove = (id: string) => {
    if (!token) return;
    sync.current.delete(id);
    applyItems(itemsRef.current.filter((p) => p.id !== id));
    deletePantryItemFn({ data: { token, itemId: id } })
      .then(() => refresh())
      .catch((err) => {
        console.error("[usePantry] Failed to remove pantry item:", err);
        toast.error(t("pantry.hindiNaRemoveAngPantry"));
        refresh().catch(() => {});
      });
  };

  return { items, loaded, adjust, setQty, add, edit, remove, refresh };
}
