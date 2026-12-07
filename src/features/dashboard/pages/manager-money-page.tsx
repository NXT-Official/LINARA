import { useEffect, useMemo, useRef } from "react";

import { ScreenHeaderTitle } from "@/components/shared/screen-header";
import { Card } from "@/components/ui/card";
import { MemberMoney } from "@/features/pay/components/member-money";
import { MoneyMemberList } from "@/features/pay/components/money-member-list";
import { PayrollSummary } from "@/features/pay/components/payroll-summary";
import { useMoneyOverview } from "@/features/pay/hooks/use-money-overview";
import { initialsOf } from "@/features/people/people.utils";
import { useT } from "@/lib/i18n/locale-context";
import { PAY_HR_ENABLED } from "@/lib/pay-hr";

import { useAppStores } from "../app-store-context";

/**
 * Money (hm-32 to hm-46): the member list, and one member's page.
 *
 * Which member is a search param (`?helper=<id>`), so Back, reload and links
 * (Needs You names the member it is about) all land on the right person
 * (MULTI_HELPER_HANDLING.md). An id that is not an employed member of this
 * household (gone, shared in from elsewhere, or another household's) shows the
 * list, with no error. Only staff this household pays are listed: shared staff
 * are paid at home.
 */
export function ManagerMoneyPage({
  focusHelperId,
  onOpenMember,
  onCloseMember,
  onUnknownMember,
}: {
  focusHelperId?: string;
  /** Open this member's money page (adds `?helper=` to the URL). */
  onOpenMember: (helperId: string) => void;
  /** Back to the list (drops `?helper=`). */
  onCloseMember: () => void;
  /**
   * The id in the link is no member of this household: the list is shown, and
   * this takes the bad id out of the URL (replacing the entry, so Back does
   * not return to it).
   */
  onUnknownMember?: () => void;
}) {
  const t = useT();
  const { employedHelpers: employed, invites, session } = useAppStores();
  // The name the household uses for each member, as People shows it
  // (`claimedName || name`), not the first word of it.
  const members = useMemo(
    () =>
      employed.map((h) => {
        const invite = invites.invites.find((i) => i.id === h.id);
        const display = invite?.claimedName || invite?.name || h.name;
        return { ...h, short: display, initials: initialsOf(display) };
      }),
    [employed, invites.invites],
  );
  const opened = focusHelperId ? members.find((h) => h.id === focusHelperId) : undefined;
  // Only once members have loaded: before that, every id looks unknown.
  const unknown = Boolean(focusHelperId) && invites.loaded && !opened;
  const dropBadId = useRef(onUnknownMember);
  dropBadId.current = onUnknownMember;
  useEffect(() => {
    if (unknown) dropBadId.current?.();
  }, [unknown, focusHelperId]);
  // A tap on a list row is not "opened from a link about unpaid pay".
  const tapped = useRef(false);

  const overview = useMoneyOverview({
    token: session.token,
    ready: session.status === "authed" && !opened,
    helperIds: members.map((m) => m.id),
  });

  if (opened) {
    return (
      <MemberMoney
        key={opened.id}
        helper={opened}
        onBack={onCloseMember}
        scrollToOwed={!tapped.current}
      />
    );
  }

  return (
    <div className="space-y-2">
      <ScreenHeaderTitle title={t("dashboard.screenMoney")} overlap={false} />
      {!invites.loaded && members.length === 0 ? (
        // Members have not loaded yet: not "no members".
        <Card aria-busy="true" aria-label={t("pay.money.loading")}>
          <div className="h-4 w-32 animate-pulse rounded bg-grey-chip motion-reduce:animate-none" />
        </Card>
      ) : (
        <MoneyMemberList
          members={members}
          overview={overview}
          onOpen={(id) => {
            tapped.current = true;
            onOpenMember(id);
          }}
        />
      )}
      {/* Pay and HR on: the household-wide payroll, under the list. A row opens
          that member's page, where their payslips and pay buttons are. */}
      {PAY_HR_ENABLED && <PayrollSummary selectedId={null} onSelect={onOpenMember} />}
    </div>
  );
}
