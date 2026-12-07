import { useRouter, type AnyRoute, type AnyRouter, type BlockerFn } from "@tanstack/react-router";
import { useEffect } from "react";
import { toast } from "sonner";

import { currentT } from "@/lib/i18n/current-t";

/**
 * Pages whose code is not in the tab yet, offline (F1, QA 2026-12).
 *
 * Every page is its own chunk, wrapped by the router in `lazyRouteComponent`.
 * When that import fails with "Failed to fetch dynamically imported module"
 * the router assumes a newer deployment replaced the file and calls
 * `location.reload()` (@tanstack/react-router lazyRouteComponent.tsx), after
 * the new URL is already in the address bar. Offline, that reload is the
 * browser's "no internet" page and the manager's unsaved input is gone.
 *
 * Two layers here:
 * - `installOfflineNavigationGuard`: a history blocker that holds a
 *   navigation until the destination's code is in, and refuses it with one
 *   toast when the code cannot be fetched because the network is down. A
 *   server that answers means the chunk itself is gone (a new deployment):
 *   the navigation goes ahead and the router's own single reload recovers.
 * - `scheduleRouteWarmup` / `useRouteWarmup`: load the main pages' code when
 *   the browser is idle, so they open offline at all.
 *
 * Both ask our server first (`serverAnswers`) and import only when it
 * answers: Chromium remembers a failed module fetch for the rest of the
 * document (checked with Playwright, 2026-12-03), so an import tried on a
 * dead network keeps failing after the network is back, until a reload.
 */

export const OFFLINE_NAV_TOAST_ID = "offline-navigation";

/**
 * How long a click waits for its page's code before the router takes over as
 * it would without this guard (a slow line must not make a click look dead).
 */
export const CODE_WAIT_MS = 4000;

type CodeRoute = AnyRoute & { _lazy?: Promise<void> | true };

/** True while this route still has code to fetch before it can render. */
function codeMissing(route: CodeRoute): boolean {
  if (route.lazyFn && route._lazy !== true) return true;
  // lazyRouteComponent drops `preload` once its import has resolved.
  const component = route.options.component as { preload?: unknown } | undefined;
  return typeof component?.preload === "function";
}

function routesMissingCode(router: AnyRouter, pathname: string): CodeRoute[] {
  const [routes] = router.getMatchedRoutes(pathname);
  return (routes as CodeRoute[]).filter(codeMissing);
}

/**
 * Loads the routes' code; true when all of it is in. Never rejects:
 * lazyRouteComponent keeps a failed import as an error only until the next
 * attempt, so a later call simply tries again.
 */
async function loadCode(router: AnyRouter, routes: CodeRoute[]): Promise<boolean> {
  await Promise.all(
    routes.map((route) =>
      Promise.resolve()
        .then(() => router.loadRouteChunk(route))
        .catch(() => {}),
    ),
  );
  return routes.every((route) => !codeMissing(route));
}

/** Whether our own server answers at all (any status). A thrown fetch is no network. */
async function serverAnswers(): Promise<boolean> {
  try {
    const signal =
      typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(CODE_WAIT_MS)
        : undefined;
    await fetch("/manifest.json", { method: "HEAD", cache: "no-store", signal });
    return true;
  } catch {
    return false;
  }
}

const browserOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

function tellOffline() {
  // One id: repeated clicks refresh the same toast instead of stacking new ones.
  toast.warning(currentT()("dashboard.offlinePageUnavailable"), { id: OFFLINE_NAV_TOAST_ID });
}

/**
 * Keeps the manager on the current page when the next page's code cannot be
 * fetched offline. Browser only; returns the uninstaller.
 */
export function installOfflineNavigationGuard(router: AnyRouter): () => void {
  if (typeof window === "undefined") return () => {};
  // The latest navigation wins: one still waiting for its code is dropped
  // when a newer one starts, so a slow chunk never lands on top of a later click.
  let latest = 0;
  return router.history.block({
    // Not a "leave site?" prompt: this blocker has no say in unloading.
    enableBeforeUnload: false,
    blockerFn: (async ({ nextLocation }) => {
      const mine = ++latest;
      const missing = routesMissingCode(router, nextLocation.pathname);
      if (missing.length === 0) return false;
      // Offline, or online by the browser's account but nothing answers: no
      // import is tried, so none is remembered as failed.
      if (!browserOnline() || !(await serverAnswers())) {
        if (mine !== latest) return true;
        tellOffline();
        return true;
      }
      if (mine !== latest) return true;
      let slow: ReturnType<typeof setTimeout> | undefined;
      const loaded = await Promise.race([
        loadCode(router, missing),
        new Promise<"slow">((resolve) => (slow = setTimeout(() => resolve("slow"), CODE_WAIT_MS))),
      ]);
      clearTimeout(slow);
      if (mine !== latest) return true;
      // In, or still coming after CODE_WAIT_MS: the router takes it from here.
      if (loaded !== false) return false;
      // The import failed although the server answered a moment ago: tell a
      // network that just dropped (stay, toast) from a chunk a new deployment
      // removed (go on, and the router's reload, once per tab, fetches the
      // new version).
      const answers = await serverAnswers();
      if (mine !== latest) return true;
      if (answers) return false;
      tellOffline();
      return true;
    }) satisfies BlockerFn,
  });
}

/**
 * Loads the code of `paths` one at a time once the browser is idle. Silent:
 * a failure (the network dropped) just leaves that page to load on click.
 * Skipped on the server, offline and with Data Saver on. Returns a cancel
 * that also stops a warm-up already under way before its next page.
 */
export function scheduleRouteWarmup(router: AnyRouter, paths: readonly string[]): () => void {
  if (typeof window === "undefined") return () => {};
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData === true || !browserOnline()) return () => {};

  let cancelled = false;
  const run = async () => {
    if (!paths.some((path) => routesMissingCode(router, path).length > 0)) return;
    // Nothing is imported unless the server answers (see the top of this file).
    if (!(await serverAnswers())) return;
    for (const path of paths) {
      if (cancelled || !browserOnline()) return;
      // Never rejects; a page that fails here loads on click, or explains offline.
      await loadCode(router, routesMissingCode(router, path));
    }
  };

  if (typeof window.requestIdleCallback === "function") {
    const handle = window.requestIdleCallback(() => void run(), { timeout: 5000 });
    return () => {
      cancelled = true;
      window.cancelIdleCallback?.(handle);
    };
  }
  const timer = window.setTimeout(() => void run(), 2000);
  return () => {
    cancelled = true;
    window.clearTimeout(timer);
  };
}

/** `scheduleRouteWarmup` for the current router while `enabled` holds. */
export function useRouteWarmup(paths: readonly string[], enabled: boolean): void {
  const router = useRouter();
  const key = paths.join("\n");
  useEffect(() => {
    if (!enabled) return;
    return scheduleRouteWarmup(router, key.split("\n"));
  }, [router, key, enabled]);
}
