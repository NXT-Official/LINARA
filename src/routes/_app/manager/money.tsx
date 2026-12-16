import { currentT } from "@/lib/i18n/current-t";
import { createFileRoute, redirect } from "@tanstack/react-router";

import { RouteError } from "@/components/shared/route-error";
import { ManagerMoneyPage } from "@/features/dashboard/pages/manager-money-page";
import { MONEY_SECTION_ENABLED } from "@/lib/money-section";

type MoneySearch = {
  /**
   * The member whose money page is open: the member's id. Absent is the member
   * list. Links about one member (Needs You) carry it, so they never open on
   * the wrong person in a multi-member household (MULTI_HELPER_HANDLING.md).
   */
  helper?: string;
};

export const Route = createFileRoute("/_app/manager/money")({
  validateSearch: (search: Record<string, unknown>): MoneySearch => ({
    helper: typeof search.helper === "string" && search.helper ? search.helper : undefined,
  }),
  // Hidden for now (lib/money-section.ts): an old link or bookmark lands on Today.
  beforeLoad: () => {
    if (!MONEY_SECTION_ENABLED) throw redirect({ to: "/manager/pass", replace: true });
  },
  head: () => ({ meta: [{ title: currentT()("pages.titleMoney") }] }),
  component: ManagerMoneyRoute,
  errorComponent: RouteError,
});

function ManagerMoneyRoute() {
  const { helper } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <ManagerMoneyPage
      focusHelperId={helper}
      // A new history entry each way, so the browser's Back also returns to the list.
      onOpenMember={(id) => void navigate({ search: { helper: id } })}
      onCloseMember={() => void navigate({ search: {} })}
      // A link with an id that is no member: show the list and drop the id, without a history entry.
      onUnknownMember={() => void navigate({ search: {}, replace: true })}
    />
  );
}
