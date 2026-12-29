import { currentT } from "@/lib/i18n/current-t";
import { useState } from "react";
import { toast } from "sonner";

import { Col, PageColumns } from "@/components/shared/desktop-layout";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { ScreenHeaderTabs, ScreenHeaderTitle } from "@/components/shared/screen-header";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { LeaveSection } from "@/features/leave/components/leave-section";
import { setPayDaysPerYearFn } from "@/features/leave/leave.actions";
import { PlanSummary } from "@/features/plan/components/plan-summary";
import { usePlan } from "@/features/plan/plan.store";
import { PlacesSection } from "@/features/sharing/components/places-section";
import { SharedStaffSection } from "@/features/sharing/components/shared-staff-section";
import { TeamsLabelsSection } from "@/features/teams/components/teams-labels-section";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { toHouseholdClock, toISODate } from "@/lib/time";

import { PeopleSkeleton } from "../components/people-skeleton";

import { AccountSection } from "../components/account-section";
import { ManagersSection } from "../components/managers-section";
import { PastStaffSection } from "../components/past-staff-section";
import { PeopleSection } from "../components/people-section";
import { StationsSection } from "../components/stations-section";
import { useT } from "@/lib/i18n/locale-context";

import { normalizePeopleTab, type PeopleTab } from "../people-tabs";

const PANEL_ID = "people-panel";

/**
 * The household roster, in three tabs: Members (managers, members and unused
 * invite codes, then past members), Stations and teams (stations, places, then
 * teams and labels and shared members), and Leave (the rules and each member's
 * balance). The plan summary and your account sit under every tab. The title
 * and the tabs live in the green header (ScreenHeaderTitle, ScreenHeaderTabs).
 */
export function PeoplePage({
  tab,
  onTabChange,
}: {
  tab: PeopleTab;
  onTabChange: (tab: PeopleTab) => void;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const {
    session,
    invites,
    teams,
    stations,
    sharing,
    helpers,
    activeHelpers,
    employedHelpers,
    payslips,
    payPeriods,
    vales,
    board,
    timeOff,
    clock,
  } = useAppStores();
  const tabs: { key: PeopleTab; label: string; controls: string }[] = [
    { key: "members", label: t("people.tabStaff"), controls: PANEL_ID },
    { key: "stations", label: t("people.tabStations"), controls: PANEL_ID },
    // Hidden for now (lib/hr-section.ts).
    ...(HR_SECTION_ENABLED
      ? [{ key: "leave" as const, label: t("people.tabLeave"), controls: PANEL_ID }]
      : []),
  ];
  const shown: PeopleTab = normalizePeopleTab(tab) ?? "members";
  // "Assign member to station" opens Members with the list marked, until another tab is opened.
  const [assigning, setAssigning] = useState(false);
  const assignToStation = () => {
    setAssigning(true);
    onTabChange("members");
  };
  // The Stations and teams layout depends on the plan (Teams and labels is a
  // plan feature), so that tab waits for it; the other tabs don't draw
  // anything from the plan, and the plan card under them holds its own place.
  const { known: planKnown, owner: planOwner, live: planLive } = usePlan();
  const { currentAdmin, adminType } = session;
  // The side menu always shows the plan on desktop, for the accounts it shows it to (the
  // same rule as its plan block): for them the "Your plan" card is a second copy there.
  const menuShowsPlan = planLive ? planOwner : adminType === "primary";
  const canInvite = adminType === "primary" || adminType === "co";
  const authorName = currentAdmin?.name ?? currentT()("common.manager");

  // What the open tab reads has arrived: until then a skeleton stands in for
  // the tab, and the plan and account cards under it wait too, so they never
  // jump down when the list lands (layout shift, owner's review 2026-12-02).
  const panelReady =
    shown === "stations"
      ? stations?.loaded !== false &&
        teams?.loaded !== false &&
        sharing?.loaded !== false &&
        planKnown
      : // The managers card reads the roster with the household list.
        invites.loaded !== false && session.householdsLoaded !== false;
  const current = invites.invites.filter((i) => i.status !== "ended");
  const past = invites.invites.filter((i) => i.status === "ended");

  // The plan card and your account. Members and Leave hand them to the tab, which puts them
  // in its right column on desktop (one copy; a phone still reads them last). Stations and
  // teams keeps them in a row under the tab.
  const planAndAccount = (
    <>
      {!(desktop && menuShowsPlan) && (
        <div>
          <PlanSummary />
        </div>
      )}
      <div>
        <AccountSection
          token={session.token}
          activeHelperCount={employedHelpers.length}
          confirmName={session.currentAdmin?.name ?? ""}
        />
      </div>
    </>
  );

  return (
    <div className="flex flex-col gap-2 lg:gap-4">
      <ScreenHeaderTitle
        title={t("dashboard.screenPeople")}
        help={{
          title: t("dashboard.screenPeople"),
          body: t("dashboard.tipPeople"),
          label: t("dashboard.aboutScreen", { title: t("dashboard.screenPeople") }),
        }}
      />
      <ScreenHeaderTabs
        label={t("people.peopleSection")}
        tabs={tabs}
        value={shown}
        onChange={(next) => {
          setAssigning(false);
          onTabChange(next);
        }}
      />

      <div
        id={PANEL_ID}
        role="tabpanel"
        aria-label={tabs.find((x) => x.key === shown)?.label}
        className="flex flex-col gap-2 lg:gap-4"
      >
        {/* Members and leave are read from the roster: until it has loaded, say nothing about who is (not) there. */}
        {!panelReady && <PeopleSkeleton tab={shown} />}
        {shown === "members" && panelReady && (
          <>
            <div>
              <PeopleSection
                pickForStation={assigning}
                aside={<ManagersSection />}
                footer={
                  <PastStaffSection
                    pastStaff={past}
                    helpers={helpers}
                    payslips={payslips.payslips}
                    payPeriods={payPeriods}
                    vales={vales.vales}
                    token={session.token}
                    canPay={adminType !== null}
                    onPayNow={payslips.payNow}
                    onReconcile={payslips.reconcile}
                    onRecordOffApp={payslips.recordOffApp}
                    onWithdrawOffApp={payslips.withdrawOffApp}
                  />
                }
                sideEnd={planAndAccount}
                invites={current}
                canInvite={canInvite}
                onInvite={async (data) => {
                  const invite = await invites.create(data, authorName);
                  // The labels chosen in the form were written with the invite.
                  if (data.labelIds?.length) teams.refresh().catch(() => {});
                  return invite;
                }}
                onCancelInvite={invites.cancel}
                onRenewInvite={invites.renewAvailable ? invites.renew : undefined}
                onUpdateWage={async (id, wage, effectiveFrom) => {
                  await invites.updateWage(id, wage, effectiveFrom);
                  // Each period's wage comes with the periods.
                  await payPeriods.refresh();
                }}
                payPeriods={payPeriods}
                onSetPantryRole={invites.setPantryRole}
                helpers={helpers}
                activeHelpers={activeHelpers}
                token={session.token}
                onEndEmployment={async (id, lastDay, reassignTo) => {
                  await invites.endEmployment(id, lastDay, reassignTo);
                  // Her open tasks moved or went, and pending vales were declined.
                  await Promise.all([
                    board.refresh(),
                    vales.refresh(),
                    payslips.refresh(),
                    payPeriods.refresh(),
                  ]);
                }}
              />
            </div>
          </>
        )}

        {shown === "stations" && panelReady && desktop && (
          // Desktop (hm-36): two equal columns, 22px apart. Stations, then your account, on
          // the left; Places, then Teams and labels and shared members, on the right.
          <div className="grid grid-cols-2 items-start gap-x-[22px]">
            <div className="flex min-w-0 flex-col gap-[22px]">
              <StationsSection canEdit={canInvite} onAssign={assignToStation} />
              {planAndAccount}
            </div>
            <div className="hidden min-w-0 flex-col gap-[22px] has-[>div:not(:empty)]:flex">
              <div className="empty:hidden">
                <PlacesSection canEdit={canInvite} />
              </div>
              {teams.available && (
                <div>
                  <TeamsLabelsSection canEdit={canInvite} />
                </div>
              )}
              <div className="empty:hidden">
                <SharedStaffSection canEdit={canInvite} />
              </div>
            </div>
          </div>
        )}

        {shown === "stations" && panelReady && !desktop && (
          <PageColumns>
            {/* Two equal columns, 32px between sections. The phone reads stations, places,
                teams and labels, shared members, and that DOM order is kept. On desktop the
                left column is Stations; the right is Teams and labels, then Places, then
                shared members (flex `order` puts Teams above Places). */}
            <Col span={6} className="lg:gap-8">
              <StationsSection canEdit={canInvite} onAssign={assignToStation} />
            </Col>
            <Col span={6} className="hidden has-[>div:not(:empty)]:flex lg:gap-8">
              <div className="empty:hidden lg:order-2">
                <PlacesSection canEdit={canInvite} />
              </div>
              {teams.available && (
                <div className="lg:order-1">
                  <TeamsLabelsSection canEdit={canInvite} />
                </div>
              )}
              <div className="empty:hidden lg:order-3">
                <SharedStaffSection canEdit={canInvite} />
              </div>
            </Col>
          </PageColumns>
        )}

        {shown === "leave" && panelReady && (
          <div>
            <LeaveSection
              sideEnd={planAndAccount}
              helpers={employedHelpers}
              leave={timeOff.leave}
              token={session.token}
              todayIso={toISODate(toHouseholdClock(clock.nowTs))}
              canManage={canInvite}
              payDaysFor={(id) =>
                invites.helperProfiles.find((p) => p.id === id)?.pay_days_per_year ?? 365
              }
              onSetPayDays={(helperId, payDaysPerYear) => {
                if (!session.token) return;
                setPayDaysPerYearFn({ data: { token: session.token, helperId, payDaysPerYear } })
                  .then(() => invites.refresh())
                  .catch((err) => {
                    console.error("[PeoplePage] Failed to save pay days:", err);
                    toast.error(t("people.couldnTSaveThatSetting"));
                  });
              }}
              onRecord={timeOff.recordLeave}
              onCancel={(id) => void timeOff.cancelLeave(id)}
              invitedCount={current.filter((i) => i.status === "pending").length}
            />
          </div>
        )}
      </div>

      {panelReady && shown === "stations" && !desktop && (
        <PageColumns>
          <Col span={6}>
            <div>
              <PlanSummary />
            </div>
          </Col>
          <Col span={6}>
            <div>
              <AccountSection
                token={session.token}
                activeHelperCount={employedHelpers.length}
                confirmName={session.currentAdmin?.name ?? ""}
              />
            </div>
          </Col>
        </PageColumns>
      )}
    </div>
  );
}
