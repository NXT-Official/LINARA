import { CheckSquare, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { LearnMore } from "@/components/shared/help-tip";
import { ListRows } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAppStores } from "@/features/dashboard/app-store-context";
import type { PayPeriodStore } from "@/features/pay/hooks/use-pay-periods";
import { formatCutoffDay } from "@/features/pay/pay.utils";
import { LimitNotice } from "@/features/plan/components/plan-gate";
import { useCanAdd } from "@/features/plan/hooks/use-can-add";
import { BulkStaffBar } from "@/features/teams/components/bulk-staff-bar";
import { EditTeamLabelsModal } from "@/features/teams/components/edit-team-labels-modal";
import { StaffScopeBar } from "@/features/teams/components/staff-scope-bar";
import { useStaffScope } from "@/features/teams/hooks/use-staff-scope";
import { LARGE_STAFF } from "@/features/teams/teams.constants";

import type { Helper, Invite, PantryRole } from "../people.types";
import { findHelper } from "../people.utils";
import { EditWageModal } from "./edit-wage-modal";
import { EndEmploymentModal } from "./end-employment-modal";
import { HelperRow } from "./helper-row";
import { InviteCodeScreen } from "./invite-code-screen";
import { InviteHelperModal } from "./invite-helper-modal";
import { SectionTitle } from "./people-ui";
import { useT } from "@/lib/i18n/locale-context";

/** The household's members and pending invites, from the database. Managers: ManagersSection. */
export function PeopleSection({
  invites,
  canInvite,
  onInvite,
  onCancelInvite,
  onUpdateWage,
  payPeriods,
  onSetPantryRole,
  helpers,
  activeHelpers,
  token,
  onEndEmployment,
}: {
  /** Pending and current helpers; people who have left are in PastStaffSection. */
  invites: Invite[];
  canInvite: boolean;
  onInvite: (
    data: Omit<Invite, "id" | "code" | "createdAt" | "createdBy" | "status" | "flags" | "shift"> & {
      paydayInterval: "semi_monthly" | "monthly";
      labelIds?: string[];
    },
  ) => Promise<Invite>;
  onCancelInvite: (id: string) => void;
  onUpdateWage: (id: string, wagePHP: number, effectiveFrom?: string) => Promise<void>;
  /** For the cutoff a new wage can start in. */
  payPeriods: PayPeriodStore;
  onSetPantryRole: (id: string, role: PantryRole) => Promise<void>;
  /** Every helper row, for the pay figures the end-employment preview needs. */
  helpers: Helper[];
  activeHelpers: Helper[];
  token: string | null;
  onEndEmployment: (id: string, lastDay: string, reassignTo: string | null) => Promise<void>;
}) {
  const t = useT();
  const [inviteOpen, setInviteOpen] = useState(false);
  const kasambahayCheck = useCanAdd("kasambahay");
  const [issued, setIssued] = useState<Invite | null>(null);
  const [editingWage, setEditingWage] = useState<Invite | null>(null);
  const [editingTeam, setEditingTeam] = useState<Invite | null>(null);
  const [ending, setEnding] = useState<Invite | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const { teams, sharing, stations } = useAppStores();
  const staff = useStaffScope();

  // Search, team and labels narrow the list; pending invites stay on top,
  // and the rest group by team when the household has teams. A large staff
  // gets one-line rows that open for the details.
  const current = invites;
  const shown = staff.apply(current.map((i) => ({ ...i, name: i.claimedName || i.name })));
  const pending = shown.filter((i) => i.status !== "active");
  const active = shown.filter((i) => i.status === "active");
  const groups = staff.group(active);
  const compact = current.length > LARGE_STAFF;

  const row = (inv: Invite) => (
    <HelperRow
      key={inv.id}
      inv={inv}
      canInvite={canInvite}
      compact={compact}
      teamName={groups || !inv.teamId ? null : (teams.teamById.get(inv.teamId)?.name ?? null)}
      labels={teams.labelsOf(inv.id)}
      alsoAt={sharing
        .householdsOf(inv.id)
        .map((id) => sharing.family.find((h) => h.id === id)?.name)
        .filter((n): n is string => !!n)}
      selectable={selecting}
      selected={selected.includes(inv.id)}
      onSelect={() =>
        setSelected((prev) =>
          prev.includes(inv.id) ? prev.filter((x) => x !== inv.id) : [...prev, inv.id],
        )
      }
      onShowCode={() => setIssued(inv)}
      onCancelInvite={() => onCancelInvite(inv.id)}
      onEditWage={() => setEditingWage(inv)}
      onEditTeam={teams.available ? () => setEditingTeam(inv) : undefined}
      onEnd={() => setEnding(inv)}
      onSetPantryRole={(role) => onSetPantryRole(inv.id, role)}
      stations={stations.names}
      onSetStation={
        stations.available ? (station) => stations.setHelperStation(inv.id, station) : undefined
      }
    />
  );

  return (
    <>
      <Card>
        <SectionTitle
          title={t("people.helpers")}
          tip={
            teams.teams.length > 0
              ? t("people.yourHouseholdStaffByTeam")
              : t("people.yourHouseholdTeamByStation")
          }
          count={invites.length}
        />

        {canInvite && (
          <div className="mb-2 mt-2 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={() => setInviteOpen(true)}
              disabled={!kasambahayCheck.ok}
            >
              <Plus /> {t("people.inviteAHelper")}
            </Button>
            {teams.available && current.length > 1 && !selecting && (
              <Button type="button" variant="outline" onClick={() => setSelecting(true)}>
                <CheckSquare /> {t("people.chooseSeveral")}
              </Button>
            )}
          </div>
        )}
        {canInvite && <LimitNotice check={kasambahayCheck} className="mb-2" />}

        {staff.show && (
          <div className="mb-2">
            <StaffScopeBar api={staff} shown={shown.length} total={current.length} />
          </div>
        )}

        {current.length === 0 && (
          <p className="py-3 text-center text-body text-muted-ink">{t("people.noMembersYet")}</p>
        )}

        {shown.length === 0 && current.length > 0 && (
          <p className="py-3 text-center text-body text-muted-ink">
            {t("people.nobodyMatchesTryAnotherName")}
          </p>
        )}

        {pending.length > 0 && (
          <RosterGroup title={t("people.waitingToJoin")} count={pending.length} grouped={!!groups}>
            {pending.map(row)}
          </RosterGroup>
        )}
        {groups
          ? groups.map((g) => (
              <RosterGroup key={g.key} title={g.title} count={g.items.length} grouped>
                {g.items.map(row)}
              </RosterGroup>
            ))
          : active.length > 0 && (
              <RosterGroup title="" count={active.length} grouped={false}>
                {active.map(row)}
              </RosterGroup>
            )}

        {selecting && (
          <div className="mt-3">
            <BulkStaffBar
              selectedIds={selected}
              shownIds={shown.map((i) => i.id)}
              onSelectAll={setSelected}
              onDone={() => {
                setSelecting(false);
                setSelected([]);
              }}
            />
          </div>
        )}

        <LearnMore
          linkLabel={t("people.learnMore")}
          body={t("people.youReEnteringTheHousehold2")}
          className="mt-1"
        />
      </Card>

      {inviteOpen && (
        <InviteHelperModal
          onClose={() => setInviteOpen(false)}
          onSubmit={async (data) => {
            const inv = await onInvite(data);
            setInviteOpen(false);
            setIssued(inv);
            toast.success(t("people.nagawaNaAngInviteCode"));
          }}
        />
      )}
      {issued && <InviteCodeScreen invite={issued} onClose={() => setIssued(null)} />}
      {ending && token && (
        <EndEmploymentModal
          helper={findHelper(ending.id, helpers)}
          otherHelpers={activeHelpers.filter((h) => h.id !== ending.id)}
          token={token}
          initialLastDay={ending.noticeLastDay}
          onClose={() => setEnding(null)}
          onConfirm={async (lastDay, reassignTo) => {
            await onEndEmployment(ending.id, lastDay, reassignTo);
            toast.success(
              t("people.isNowInPastStaff", { name: ending.claimedName || ending.name }),
            );
          }}
        />
      )}
      {editingTeam && (
        <EditTeamLabelsModal
          helperId={editingTeam.id}
          name={editingTeam.claimedName || editingTeam.name}
          initialTeamId={editingTeam.teamId ?? null}
          onClose={() => setEditingTeam(null)}
        />
      )}
      {editingWage && (
        <EditWageModal
          name={editingWage.claimedName || editingWage.name}
          initialWagePHP={editingWage.wagePHP}
          // Periods carry their wage once add-wage-history.sql is in; before
          // that a wage can only change outright, so there's no start to pick.
          currentPeriod={(payPeriods.byHelper[editingWage.id] ?? []).find(
            (p) => p.isCurrent && p.monthlyRate !== null,
          )}
          onClose={() => setEditingWage(null)}
          onSubmit={async (wagePHP, effectiveFrom) => {
            await onUpdateWage(editingWage.id, wagePHP, effectiveFrom);
            const who = editingWage.claimedName || editingWage.name;
            toast.success(
              effectiveFrom
                ? t("people.newWageStarts", { name: who, day: formatCutoffDay(effectiveFrom) })
                : t("people.wageSaved", { name: who }),
            );
          }}
        />
      )}
    </>
  );
}

/** A titled block of roster rows: one team, or the invites still waiting. */
function RosterGroup({
  title,
  count,
  grouped,
  children,
}: {
  title: string;
  count: number;
  /** Other groups sit beside it, so it carries a heading. */
  grouped: boolean;
  children: ReactNode;
}) {
  return (
    <div className="mb-2 last:mb-0">
      {grouped && title && (
        <h3 className="mb-1 mt-2 flex items-baseline gap-2 text-small font-semibold text-muted-ink">
          {title}
          <span className="tabular-nums">{count}</span>
        </h3>
      )}
      <ListRows>{children}</ListRows>
    </div>
  );
}
