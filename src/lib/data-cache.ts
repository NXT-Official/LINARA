import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * The manager app's stale-while-revalidate memory: the last good answer per
 * key, kept for the life of the tab, so a page the manager comes back to
 * shows what it showed last time on its first frame while a fresh read runs
 * behind it (the owner's rule, 2 December 2026: past content first, a
 * skeleton only when there is none, a spinner last).
 *
 * Household and pay data, so the rules are strict:
 * - Memory only. Nothing here touches localStorage, sessionStorage or
 *   IndexedDB.
 * - Every key starts with the household it belongs to (`cacheKey` refuses to
 *   build one without it), and the cache only ever holds the household this
 *   tab has loaded: entering another household, signing out, an expired
 *   session or another user empties it synchronously and totally.
 * - A read that started before such a change is thrown away when it lands
 *   (`generation`): it can never fill the next household's cache or screen.
 * - Once the page has said the account moved household (the reload notice),
 *   the cache is frozen: no reads, no writes, until the reload.
 * - It holds data, never permissions: role gating still comes from the
 *   session.
 */

type Entry = { value: unknown; at: number };

/** Most entries kept per household; the oldest-used go first (old months and days). */
export const MAX_ENTRIES = 80;

const store = new Map<string, Entry>();
let generation = 0;
let household: string | null = null;
let user: string | null = null;
let frozen = false;
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

const SEP = "␟"; // a character no id, date or name uses

/** The key for `namespace` and its parameters in `householdId`. Throws without a household. */
export function cacheKey(
  householdId: string | null | undefined,
  namespace: string,
  ...params: Array<string | number | boolean | null | undefined>
): string {
  if (!householdId) throw new Error("data-cache: a key needs its household");
  return [householdId, namespace, ...params.map((p) => (p == null ? "" : String(p)))].join(SEP);
}

/** The household a key belongs to. */
export function keyHousehold(key: string): string {
  return key.split(SEP)[0] ?? "";
}

/** Bumped by every clear; a read started under an older one is discarded. */
export function cacheGeneration(): number {
  return generation;
}

/** The household the cache holds, or null. */
export function cacheHousehold(): string | null {
  return household;
}

/** The last good value for `key`, or undefined. Synchronous: for a first render. */
export function readCache<T>(key: string | null | undefined): T | undefined {
  if (!key || frozen) return undefined;
  if (keyHousehold(key) !== household) return undefined;
  const e = store.get(key);
  if (!e) return undefined;
  // Most recently used last (the eviction order).
  store.delete(key);
  store.set(key, e);
  return e.value as T;
}

/**
 * Keeps `value` for `key` if it is still this tab's household and nothing has
 * been cleared since `gen` (the generation the read started under). Returns
 * whether it was kept.
 */
export function writeCache(key: string, value: unknown, gen: number = generation): boolean {
  if (frozen || gen !== generation || !household || keyHousehold(key) !== household) return false;
  store.delete(key);
  store.set(key, { value, at: Date.now() });
  while (store.size > MAX_ENTRIES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    store.delete(oldest);
  }
  return true;
}

/** Updates the kept value for `key` in place (an optimistic change or a realtime one). */
export function updateCache<T>(key: string, update: (prev: T | undefined) => T): boolean {
  return writeCache(key, update(readCache<T>(key)));
}

/** Drops one key. */
export function dropCache(key: string) {
  store.delete(key);
}

/** Empties everything now and makes every read in flight stale. */
export function clearDataCache() {
  store.clear();
  generation += 1;
  notify();
}

/**
 * The household this tab shows (from the session). A different one than the
 * cache holds empties it first. Null: signed out.
 */
export function setCacheHousehold(householdId: string | null) {
  if (householdId === household) return;
  clearDataCache();
  household = householdId;
}

/** The signed-in user (from the session). Another user empties the cache. */
export function setCacheUser(userId: string | null) {
  if (userId === user) return;
  if (user !== null || userId === null) clearDataCache();
  user = userId;
}

/** The account moved household and the page will reload: empty and stop. */
export function freezeDataCache() {
  frozen = true;
  clearDataCache();
}

export function subscribeDataCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** For tests: a fresh tab. */
export function resetDataCacheForTests() {
  store.clear();
  generation = 0;
  household = null;
  user = null;
  frozen = false;
  notify();
}

/** For tests and diagnostics: how many entries are kept. */
export function cacheSize(): number {
  return store.size;
}

/* ------------------------------------------------------------- Equality */

/**
 * Structural equality for normalised results (plain objects, arrays, Sets,
 * Maps, Dates, primitives): an identical refetch must not re-render.
 */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameData(a[i], b[i])) return false;
    return true;
  }
  if (a instanceof Set || b instanceof Set) {
    if (!(a instanceof Set) || !(b instanceof Set) || a.size !== b.size) return false;
    for (const v of a) if (!b.has(v)) return false;
    return true;
  }
  if (a instanceof Map || b instanceof Map) {
    if (!(a instanceof Map) || !(b instanceof Map) || a.size !== b.size) return false;
    for (const [k, v] of a) if (!b.has(k) || !sameData(v, b.get(k))) return false;
    return true;
  }
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
      return false;
  }
  return true;
}

/* ---------------------------------------------------------------- Hook */

/** The cache generation as React state: a clear re-renders every reader. */
export function useCacheGeneration(): number {
  return useSyncExternalStore(subscribeDataCache, cacheGeneration, cacheGeneration);
}

export type CachedQuery<T> = {
  /** What to show: fresh, or the last good value while a new read runs. Undefined: nothing yet. */
  data: T | undefined;
  /** Nothing to show yet and a read is due or running: the skeleton's cue. */
  loading: boolean;
  /** A read is running behind content already on screen. */
  revalidating: boolean;
  /** The last read failed (stale content, if any, stays). */
  error: boolean;
  /** Reads again now. Resolves when it has landed (or been discarded). */
  refresh: () => Promise<void>;
  /** Changes the shown value now and writes it through to the cache. Returns the previous value. */
  mutate: (update: (prev: T | undefined) => T | undefined) => T | undefined;
};

type State<T> = { scope: string | null; gen: number; data: T | undefined; error: boolean };

/** The cache key for `scope` in the household the cache holds, or null when none is loaded. */
function keyFor(scope: string | null): string | null {
  return scope && household && !frozen ? cacheKey(household, scope) : null;
}

/**
 * Stale-while-revalidate for one read. `scope` names the answer without the
 * household (for example `"plan|2026-12-01|2026-12-08"`; null when the read
 * cannot run yet); the key adds the household this tab has loaded. The first
 * render takes the cached value, a read runs on mount and when `scope` or
 * `deps` change, and the state is replaced only when the answer actually
 * changed (`sameData`). A read that lands after its scope changed, or after
 * the cache was cleared, is discarded. With no household loaded (tests, the
 * first moments of a session) it still reads, it only keeps nothing.
 */
export function useCachedQuery<T>(
  scope: string | null,
  fetcher: () => Promise<T>,
  { deps = [] as unknown[], enabled = true }: { deps?: unknown[]; enabled?: boolean } = {},
): CachedQuery<T> {
  const gen = useCacheGeneration();
  const [state, setState] = useState<State<T>>(() => ({
    scope,
    gen,
    data: readCache<T>(keyFor(scope)),
    error: false,
  }));
  const [inFlight, setInFlight] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  // The state belongs to another scope or an emptied cache: start from the cache.
  let current = state;
  if (state.scope !== scope || state.gen !== gen) {
    current = { scope, gen, data: readCache<T>(keyFor(scope)), error: false };
    setState(current);
  }
  const dataRef = useRef<T | undefined>(current.data);
  dataRef.current = current.data;

  const run = useCallback(async () => {
    const s = scopeRef.current;
    if (!s) return;
    const startGen = cacheGeneration();
    const key = keyFor(s);
    setInFlight((n) => n + 1);
    try {
      const value = await fetcherRef.current();
      if (startGen !== cacheGeneration() || scopeRef.current !== s) return;
      if (key && !writeCache(key, value, startGen)) return;
      setState((prev) => {
        if (prev.scope !== s || prev.gen !== startGen) return prev;
        if (!prev.error && sameData(prev.data, value)) return prev;
        return { scope: s, gen: startGen, data: value, error: false };
      });
    } catch (err) {
      if (startGen !== cacheGeneration() || scopeRef.current !== s) return;
      console.error(`[data-cache] Read failed for ${s}:`, err);
      setState((prev) => (prev.scope === s && !prev.error ? { ...prev, error: true } : prev));
    } finally {
      setInFlight((n) => n - 1);
    }
  }, []);

  useEffect(() => {
    if (!scope || !enabled) return;
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, enabled, run, ...deps]);

  const mutate = useCallback((update: (prev: T | undefined) => T | undefined) => {
    const s = scopeRef.current;
    const prev = dataRef.current;
    const next = update(prev);
    dataRef.current = next;
    const key = keyFor(s);
    if (key) {
      if (next === undefined) dropCache(key);
      else writeCache(key, next);
    }
    setState((p) => (p.scope === s ? { ...p, data: next } : p));
    return prev;
  }, []);

  const data = current.data;
  return {
    data,
    loading: data === undefined && !!scope && enabled && !current.error,
    revalidating: data !== undefined && inFlight > 0,
    error: current.error,
    refresh: run,
    mutate,
  };
}
