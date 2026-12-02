import {
  clearDataCache,
  freezeDataCache,
  resetDataCacheForTests,
  setCacheHousehold,
} from "@/lib/data-cache";
import { currentT } from "@/lib/i18n/current-t";

/**
 * Which household a manager write is for (the stale-tab fix).
 *
 * The account's active household is `user_profiles.household_id`, one per
 * account, not per tab: switching on the phone moves the PC's tab too. Every
 * manager write therefore says which household its screen was showing (the one
 * this tab loaded), and the server refuses with HOUSEHOLD_CHANGED when the
 * account is in another one now (household-scope.server.ts). This file is the
 * browser's half: what the tab loaded, and what happens when the server says
 * the account moved. The global function middleware (household-scope.middleware.ts)
 * sends the id with every server function call and hands a refusal to
 * `announceHouseholdChange`.
 */

/** The stable code a refused write carries. */
export const HOUSEHOLD_CHANGED = "HOUSEHOLD_CHANGED";

/** Where the shown household travels: the server function's context. */
export const SHOWN_HOUSEHOLD_FIELD = "shownHouseholdId";

/**
 * The household the dashboard last entered. Read by LINARA_MOBILE's WebView
 * too (AGENTS.md): don't rename it.
 */
export const HOUSEHOLD_ID_KEY = "linara_manager_household_id";

export const HOUSEHOLD_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How long the notice stays up before the page reloads. */
export const RELOAD_DELAY_MS = 2500;

/** The account's household now, as a refused write reports it. */
export type HouseholdChange = { householdId: string | null; householdName: string | null };

/**
 * The refusal: the account moved to another household than the screen shows.
 * Thrown by the server (household-scope.server.ts) and rebuilt with its fields
 * in the browser by `householdChangedAdapter` (household-scope.middleware.ts):
 * TanStack's default error serialisation keeps only `message`.
 */
export class HouseholdChangedError extends Error {
  readonly code = HOUSEHOLD_CHANGED;
  readonly householdId: string | null;
  readonly householdName: string | null;

  constructor(message: string, householdId: string | null, householdName: string | null) {
    super(message);
    this.name = "HouseholdChangedError";
    this.householdId = householdId;
    this.householdName = householdName;
  }
}

let loadedHousehold: string | null = null;

/** Set by useSession whenever this tab enters a household (null when signed out). */
export function setLoadedHousehold(householdId: string | null) {
  loadedHousehold = householdId;
  // The data cache holds this household only: another one (or none) empties it.
  setCacheHousehold(householdId);
}

/** The household this tab loaded and shows, or null before it has loaded one. */
export function getLoadedHousehold(): string | null {
  return loadedHousehold;
}

/** The household a refusal names, or null when `err` isn't HOUSEHOLD_CHANGED. */
export function householdChangeOf(err: unknown): HouseholdChange | null {
  if (!err || typeof err !== "object") return null;
  const e = err as { code?: unknown; householdId?: unknown; householdName?: unknown };
  if (e.code !== HOUSEHOLD_CHANGED) return null;
  return {
    householdId: typeof e.householdId === "string" ? e.householdId : null,
    householdName: typeof e.householdName === "string" ? e.householdName : null,
  };
}

/** "You switched to {household} on another device. This page will reload." */
export function householdChangedMessage(householdName: string | null): string {
  const t = currentT();
  return householdName
    ? t("common.householdChanged", { household: householdName })
    : t("common.householdChangedNoName");
}

/**
 * Into the household the account is in now: the whole dashboard loads again
 * for it. The same move a switch, a new household or a claimed code makes.
 */
export function enterHousehold(householdId: string | null) {
  // Nothing from the household being left survives, even before the reload.
  clearDataCache();
  if (householdId) window.localStorage.setItem(HOUSEHOLD_ID_KEY, householdId);
  else window.localStorage.removeItem(HOUSEHOLD_ID_KEY);
  window.location.assign("/manager/pass");
}

let announced = false;

/** True once this page has said it's reloading; nothing more should be written from it. */
export function isHouseholdChangePending(): boolean {
  return announced;
}

/**
 * The account is in another household than this tab shows: say so once, then
 * reload into it. Called by every path that notices (a refused write, the
 * focus and poll checks, another tab's switch); only the first one counts, so
 * a burst of refused writes, or a refused automatic write on load, shows one
 * message and reloads once. `go` is how to reload (into the household by
 * default).
 */
export function announceHouseholdChange(
  change: HouseholdChange,
  go: () => void = () => enterHousehold(change.householdId),
) {
  if (announced) return;
  announced = true;
  // The screen is about to reload into another household: nothing more is
  // kept or shown from the cache, and reads still in flight are discarded.
  freezeDataCache();
  showReloadNotice(householdChangedMessage(change.householdName));
  window.setTimeout(go, RELOAD_DELAY_MS);
}

/**
 * The notice: a modal dialog in the browser's top layer, above the page and
 * its toasts, so it is the one message on screen and nothing behind it can be
 * pressed (another stale write) while the page reloads. Escape doesn't close
 * it: the reload is coming either way.
 */
function showReloadNotice(message: string) {
  if (typeof document === "undefined") return;
  // The screen's own "couldn't save" toasts for the refused write would still
  // show through the backdrop: hide the toaster until the page reloads.
  const quiet = document.createElement("style");
  quiet.dataset.householdChanged = "true";
  quiet.textContent = "[data-sonner-toaster]{display:none !important}";
  document.head.append(quiet);
  const dialog = document.createElement("dialog");
  dialog.setAttribute("role", "alertdialog");
  dialog.setAttribute("aria-live", "assertive");
  dialog.setAttribute("aria-labelledby", "household-changed-message");
  dialog.dataset.householdChanged = "true";
  dialog.className =
    "m-auto max-w-[min(22rem,calc(100vw-2rem))] rounded-[12px] border-0 bg-foreground px-4 py-3.5 text-body text-white shadow-lift backdrop:bg-black/40 animate-in fade-in-0 zoom-in-95 duration-[200ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:animate-none";
  const text = document.createElement("p");
  text.id = "household-changed-message";
  text.className = "m-0 font-semibold";
  text.textContent = message;
  dialog.append(text);
  dialog.addEventListener("cancel", (e) => e.preventDefault());
  document.body.append(dialog);
  if (typeof dialog.showModal === "function") {
    try {
      dialog.showModal();
      return;
    } catch {
      // Not connected or already open: fall back to the plain open state.
    }
  }
  dialog.setAttribute("open", "");
}

/** For tests: a fresh page. */
export function resetHouseholdScopeForTests() {
  loadedHousehold = null;
  announced = false;
  resetDataCacheForTests();
}
