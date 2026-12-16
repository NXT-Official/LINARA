import { useEffect, useState } from "react";

import { householdNow } from "@/lib/time";

/**
 * Today's household date, kept current: it recomputes when the page becomes
 * visible again (a phone asleep past midnight) and at the household's next
 * midnight (one timeout, cleared on unmount). Moved out of the top bar when
 * the date line moved into the Today screen's header (`ScreenHeaderDay`).
 */
export function useHouseholdToday(): Date {
  const [now, setNow] = useState(householdNow);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      const n = householdNow();
      const midnight = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
      // A second past midnight, so the clock has certainly rolled over.
      timer = setTimeout(refresh, Math.max(1000, midnight.getTime() - n.getTime() + 1000));
    };
    const refresh = () => {
      setNow(householdNow());
      arm();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    arm();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return now;
}
