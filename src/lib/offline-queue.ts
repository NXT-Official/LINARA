/**
 * Offline-First IndexedDB Synchronization Queue
 *
 * Manages cached actions (such as completing tasks, capturing receipt photos,
 * and checking off grocery runs) during network disruptions.
 */

import { getLoadedHousehold } from "./household-scope";

export interface OfflineQueueItem {
  id: string;
  action: "complete_ticket" | "buy_grocery" | "toggle_bought" | "update_status";
  payload: unknown; // Changed from any to unknown
  binaryPhoto?: string | null;
  timestamp: number;
  /**
   * The household the screen showed when the change was made. Absent on
   * items queued before this was recorded. A change is only ever replayed
   * into that household (replayQueue).
   */
  householdId?: string | null;
}

/** A new queue item, stamped with the household this tab shows. */
export function newQueueItem(
  action: OfflineQueueItem["action"],
  payload: unknown,
  binaryPhoto?: string | null,
): OfflineQueueItem {
  return {
    id: `off-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    action,
    payload,
    binaryPhoto: binaryPhoto || null,
    timestamp: Date.now(),
    householdId: getLoadedHousehold(),
  };
}

/**
 * Replays queued changes after reconnecting, oldest first. A change made in
 * another household than this tab shows is dropped, never sent here. Once
 * the server says the account moved household (`stopped`, the page is about
 * to reload) the rest are dropped too, so none of them is replayed into the
 * household the account is in now after the reload. Each item leaves the
 * queue either way, as before. Only `replayed` counts as done.
 */
export async function replayQueue(opts: {
  items: OfflineQueueItem[];
  householdId: string | null;
  replay: (item: OfflineQueueItem) => Promise<boolean>;
  remove: (id: string) => Promise<void>;
  stopped: () => boolean;
}): Promise<{ replayed: number; dropped: number; elsewhere: number }> {
  let replayed = 0;
  let dropped = 0;
  let elsewhere = 0;
  for (const item of opts.items) {
    if (opts.stopped()) {
      await opts.remove(item.id);
      dropped++;
      continue;
    }
    if (item.householdId && opts.householdId && item.householdId !== opts.householdId) {
      await opts.remove(item.id);
      elsewhere++;
      continue;
    }
    const ok = await opts.replay(item);
    await opts.remove(item.id);
    if (ok) replayed++;
    else if (opts.stopped()) dropped++;
  }
  return { replayed, dropped, elsewhere };
}

const DB_NAME = "linara_offline_db";
const STORE_NAME = "offline_queue";
const DB_VERSION = 1;

function getDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("IndexedDB is not supported or not running in a browser environment"));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
  });
}

/**
 * Adds an item to the offline sync queue.
 */
export async function addToQueue(
  action: OfflineQueueItem["action"],
  payload: unknown, // Changed from any to unknown
  binaryPhoto?: string | null,
): Promise<OfflineQueueItem> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);

    const newItem = newQueueItem(action, payload, binaryPhoto);

    const request = store.add(newItem);
    request.onsuccess = () => resolve(newItem);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Retrieves all items in the offline queue, sorted by timestamp.
 */
export async function getQueue(): Promise<OfflineQueueItem[]> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readonly");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();

    request.onsuccess = () => {
      const items = request.result as OfflineQueueItem[];
      resolve(items.sort((a, b) => a.timestamp - b.timestamp));
    };
    request.onerror = () => reject(request.error);
  });
}

/**
 * Removes an item from the queue by its ID.
 */
export async function removeFromQueue(id: string): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete(id);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

/**
 * Clears the entire offline sync queue.
 */
export async function clearQueue(): Promise<void> {
  const db = await getDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    const request = store.clear();

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
