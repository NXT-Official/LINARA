import { currentT } from "@/lib/i18n/current-t";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import {
  ManagerSchedulePage,
  SCHEDULE_TABS,
  type ScheduleTab,
} from "@/features/dashboard/pages/manager-schedule-page";

type ScheduleSearch = {
  /** Which part of Schedule is open: plan, events, shifts or routines. Shareable, so it lives in the URL. */
  tab?: ScheduleTab;
  /** YYYY-MM-DD the planner opens on (from the Pass's "Coming up"). */
  day?: string;
};

export const Route = createFileRoute("/_app/manager/schedule")({
  validateSearch: (search: Record<string, unknown>): ScheduleSearch => ({
    // "appointments" is what old links say for Events.
    tab: SCHEDULE_TABS.some((t) => t.key === search.tab)
      ? (search.tab as ScheduleTab)
      : search.tab === "appointments"
        ? "events"
        : undefined,
    day:
      typeof search.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.day)
        ? search.day
        : undefined,
  }),
  head: () => ({ meta: [{ title: currentT()("pages.titleSchedule") }] }),
  component: ManagerScheduleRoute,
  errorComponent: RouteError,
});

function ManagerScheduleRoute() {
  const { tab, day } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

  return (
    <ManagerSchedulePage
      tab={tab ?? "plan"}
      day={day}
      onGoToPeople={() => navigate({ to: "/manager/people" })}
      // A new history entry each way, so the browser's Back returns to the previous tab.
      onTabChange={(next) => navigate({ search: { tab: next === "plan" ? undefined : next } })}
    />
  );
}
