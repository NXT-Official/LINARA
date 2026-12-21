import { useEffect } from "react";

import { useAppStores } from "@/features/dashboard/app-store-context";
import { isDueForRenewal } from "@/features/people/people.utils";

import { connectPlan } from "../plan.store";

// The key use-session.ts keeps the signed-in account's id under (with the token).
const USER_ID_KEY = "linara_manager_user_id";

// Start fetching the server functions' module as this file loads, so the first
// plan read isn't waiting on it (in dev it is compiled on first use).
if (typeof window !== "undefined") void import("../plan.actions").catch(() => {});

/**
 * The account to ask for the plan as soon as a usable token exists. The
 * session only learns `userId` after its profile read; the id stored beside the
 * token is the same account's, so the plan read starts in parallel with it. A
 * token that is due for renewal waits for the session instead (it would be refused).
 */
function earlyUserId(token: string | null): string | null {
  if (!token) return null;
  try {
    if (isDueForRenewal(token)) return null;
    return window.localStorage.getItem(USER_ID_KEY);
  } catch {
    return null;
  }
}

/**
 * Loads the signed-in manager's plan: the real one where billing is set up
 * in the database, else the sample preview kept per account in this browser.
 */
export function usePlanAccount() {
  const { session } = useAppStores();
  const userId = session.userId ?? earlyUserId(session.token);
  // The session reads its saved token just after this hook first runs. Until
  // then a null token isn't a sign-out: treating it as one forgot the
  // remembered plan and showed the sample's Premium on every page load.
  const reading = session.status === "loading" && !session.token;
  useEffect(() => {
    if (reading) return;
    void connectPlan(userId, session.token);
  }, [reading, userId, session.token]);
}
