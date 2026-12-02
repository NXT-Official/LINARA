import { currentT } from "@/lib/i18n/current-t";
import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { PeoplePage } from "@/features/people/pages/people-page";
import { normalizePeopleTab, type PeopleTab } from "@/features/people/people-tabs";

type PeopleSearch = {
  /**
   * Which part of People is open. Shareable, so it lives in the URL. Older
   * values (staff, teams, past, places and so on) are folded onto the three
   * tabs: members, stations, leave.
   */
  tab?: PeopleTab;
};

export const Route = createFileRoute("/_app/manager/people")({
  validateSearch: (search: Record<string, unknown>): PeopleSearch => ({
    tab: normalizePeopleTab(search.tab),
  }),
  head: () => ({ meta: [{ title: currentT()("pages.titlePeople") }] }),
  component: ManagerPeopleRoute,
  errorComponent: RouteError,
});

function ManagerPeopleRoute() {
  const { tab } = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  return (
    <PeoplePage
      tab={tab ?? "members"}
      // A new history entry each way, so the browser's Back returns to the previous tab.
      onTabChange={(next) => navigate({ search: { tab: next === "members" ? undefined : next } })}
    />
  );
}
