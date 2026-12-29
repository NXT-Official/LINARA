import { CheckSquare, Plus, UserPlus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Avatar } from "@/components/shared/avatar";
import { EmptyState } from "@/components/shared/empty-state";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { LearnMore } from "@/components/shared/help-tip";
import { Button } from "@/components/ui/button";
import { useAppStores } from "@/features/dashboard/app-store-context";
import type { PayPeriodStore } from "@/features/pay/hooks/use-pay-periods";
import { formatCutoffDay } from "@/features/pay/pay.utils";
import { LimitNotice } from "@/features/plan/components/plan-gate";
import { useCanAdd } from "@/features/plan/hooks/use-can-add";
import { BulkStaffBar } from "@/features/teams/components/bulk-staff-bar";
import { EditTeamLabelsModal } from "@/features/teams/components/edit-team-labels-modal";
import { StaffScopeBar } from "@/features/teams/components/staff-scope-bar";
import { useStaffScope } from "@/features/teams/hooks/use-staff-scope";

import { UNASSIGNED_HEX } from "../people.constants";
import type { Helper, Invite, PantryRole } from "../people.types";
import { groupByStation } from "../people-tabs";
import { findHelper, initialsOf } from "../people.utils";
import { EditWageModal } from "./edit-wage-modal";
import { EndEmploymentModal } from "./end-employment-modal";
import { HelperRow } from "./helper-row";
import { InviteCodeScreen } from "./invite-code-screen";
import { InviteHelperModal } from "./invite-helper-modal";
import {
  HEADING_BUTTON,
  InviteCodeRow,
  RenewCodeButton,
  SectionBody,
  SectionShell,
} from "./people-ui";
import { inviteExpiry, inviteExpiryText, stationDot } from "./people-ui.utils";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { cn } from "@/lib/utils";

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
  onRenewInvite,
  aside,
  footer,
  sideEnd,
  pickForStation = false,
}: {
  /** Opened from "Assign member to station": mark the list and say what to tap. */
  pickForStation?: boolean;
  /** The plan card and your account: after everything on a phone, in the right column on desktop. */
  sideEnd?: ReactNode;
  /** Shown above the members on the phone and in the side column on desktop (the managers). */
  aside?: ReactNode;
  /** Shown under the members and codes (past members). */
  footer?: ReactNode;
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
  /** A new code for an invite that ran out. Left out for a role that cannot renew, and
   * once the database is known to have no renew function. */
  onRenewInvite?: (id: string) => Promise<unknown>;
}) {
  const t = useT();
  const desktop = useIsDesktop();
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

  // Search, team and labels narrow the list. Members group by station (hm-47),
  // in the order the household keeps its stations; people on no station go last.
  const current = invites;
  const shown = staff.apply(current.map((i) => ({ ...i, name: i.claimedName || i.name })));
  const groups = groupByStation(shown, stations.names);

  // Sent here to give someone a station: the list is marked and brought into view.
  const picking = pickForStation && canInvite && groups.length > 0;
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (picking) listRef.current?.scrollIntoView?.({ block: "center" });
  }, [picking]);

  const row = (inv: Invite) => (
    <HelperRow
      key={inv.id}
      inv={inv}
      canInvite={canInvite}
      teamName={inv.teamId ? (teams.teamById.get(inv.teamId)?.name ?? null) : null}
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
      onAddStation={stations.available ? (name) => stations.create(name) : undefined}
      onSetExtraStations={
        stations.available && inv.extraStations !== undefined
          ? (extras) => stations.setHelperExtraStations(inv.id, extras)
          : undefined
      }
      onSetEmployment={(employment) => stations.setHelperEmployment(inv.id, employment)}
      onRenewInvite={canInvite && onRenewInvite ? () => onRenewInvite(inv.id) : undefined}
    />
  );

  const inviteButton = (
    <Button
      type="button"
      className={HEADING_BUTTON}
      onClick={() => setInviteOpen(true)}
      disabled={!kasambahayCheck.ok}
    >
      <Plus /> {t("people.inviteAHelper")}
    </Button>
  );

  // Desktop: the members card carries its invite button in the heading, except when it
  // is empty, where the button sits in the dashed block (hm-37).
  const membersBlock = (
    <SectionShell
      title={t("people.helpers")}
      sub={t("people.membersSub")}
      action={canInvite && !(desktop && current.length === 0) ? inviteButton : null}
      headingClassName="pt-[11px]"
      className="min-w-0"
    >
      {canInvite && <LimitNotice check={kasambahayCheck} />}

      {staff.show && (
        <StaffScopeBar api={staff} shown={shown.length} total={current.length} grouping={false} />
      )}

      {current.length === 0 && (
        <EmptyState
          icon={<UserPlus />}
          heading={richText(t("people.noMembersHeading"), {
            word: <span className="text-accent-word">{t("people.noMembersWord")}</span>,
          })}
          body={
            canInvite
              ? richText(t("people.noMembersBody"), {
                  button: <strong>{t("people.inviteAHelper")}</strong>,
                  code: <strong>{t("people.noMembersCode")}</strong>,
                  account: <strong>{t("people.noMembersAccount")}</strong>,
                })
              : undefined
          }
          action={canInvite ? inviteButton : undefined}
          className="lg:mt-1 lg:rounded-[16px] lg:py-9"
        />
      )}

      {shown.length === 0 && current.length > 0 && (
        <p className="py-3 text-center text-body text-muted-ink">
          {t("people.nobodyMatchesTryAnotherName")}
        </p>
      )}

      <div
        ref={listRef}
        data-pick-for-station={picking || undefined}
        className={cn(
          "flex flex-col gap-2 empty:hidden lg:gap-2.5",
          picking && "rounded-card p-2 ring-2 ring-header-green",
        )}
      >
        {picking && <AlertStrip>{t("people.pickForStation")}</AlertStrip>}
        {groups.map((g, index) => (
          <section key={g.station || "none"} className="flex flex-col gap-1.5 lg:gap-1">
            <div
              className={`flex items-center justify-between gap-2 px-1 ${index === 0 ? "pt-0" : "pt-[7px] lg:pt-4"}`}
            >
              <h3 className="flex min-w-0 items-center gap-1.5 text-[12px] font-bold text-muted-ink lg:text-[13px]">
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full"
                  style={{
                    backgroundColor: (g.station ? stationDot(g.station) : UNASSIGNED_HEX).solid,
                  }}
                />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {g.station || t("people.unassigned")}
                </span>
              </h3>
              {/* Not drawn: kept reachable as a quiet action on the first station's line. */}
              {index === 0 && canInvite && teams.available && current.length > 1 && !selecting && (
                <button
                  type="button"
                  onClick={() => setSelecting(true)}
                  className="-my-2 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-button px-2 text-[11.5px] font-bold text-header-green transition-opacity duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:opacity-75 active:opacity-60 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 lg:-my-3 lg:min-h-8"
                >
                  <CheckSquare aria-hidden className="size-3.5" /> {t("people.chooseSeveral")}
                </button>
              )}
            </div>
            <SectionBody
              className="flex flex-col px-[14.5px] py-0"
              desktopClassName="flex flex-col [&>*]:border-b [&>*]:border-neutral-tint"
            >
              {g.items.map(row)}
            </SectionBody>
          </section>
        ))}
      </div>

      {selecting && (
        <div className="mt-1">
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
    </SectionShell>
  );

  const codesBlock = (
    <UnusedInviteCodes invites={current} canInvite={canInvite} onRenewInvite={onRenewInvite} />
  );

  return (
    <>
      {/* Phone: one stack (managers, members, codes, past members, then the plan and account).
          Desktop (hm-47): two equal columns, 22px apart. Left: the managers card, the unused
          codes card, then your account. Right: the members card, then past members. */}
      {desktop ? (
        <div className="grid grid-cols-2 items-start gap-x-[22px]">
          <div className="flex min-w-0 flex-col gap-[22px]">
            {aside && <div className="min-w-0">{aside}</div>}
            {codesBlock}
            {sideEnd && (
              <div data-testid="people-side-end" className="flex min-w-0 flex-col gap-4">
                {sideEnd}
              </div>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-[22px]">
            {membersBlock}
            {footer && <div className="min-w-0 empty:hidden">{footer}</div>}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {aside && <div className="min-w-0">{aside}</div>}
          {membersBlock}
          {codesBlock}
          {footer && <div className="min-w-0 empty:hidden">{footer}</div>}
          {sideEnd && (
            <div data-testid="people-side-end" className="flex min-w-0 flex-col gap-2">
              {sideEnd}
            </div>
          )}
        </div>
      )}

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

/**
 * Invite codes not used yet, with their expiry and Renew / Copy. Its own block so
 * it can sit in the side column on desktop; on the phone it follows the members.
 * Renders nothing when no invite has a code.
 */
function UnusedInviteCodes({
  invites,
  canInvite,
  onRenewInvite,
  className,
}: {
  className?: string;
  /** Pending and current helpers (the same list PeopleSection gets). */
  invites: Invite[];
  canInvite: boolean;
  onRenewInvite?: (id: string) => Promise<unknown>;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const withCode = invites.filter((i) => i.status === "pending" && i.code);
  if (withCode.length === 0) return null;
  return (
    <SectionShell
      title={t("people.unusedInviteCodes")}
      sub={t("people.unusedInviteCodesTip")}
      small
      headingClassName="pt-3"
      className={className}
    >
      <SectionBody
        className="divide-y divide-neutral-tint px-[14.5px] py-0"
        desktopClassName="divide-y divide-neutral-tint"
      >
        {withCode.map((inv) => {
          const who = inv.claimedName || inv.name;
          const expiry = inviteExpiry(inv.expiresAt);
          const lapsed = expiry?.kind === "expired";
          return (
            <div key={inv.id} className="py-[13px] lg:first:pt-1 lg:last:pb-1">
              <InviteCodeRow
                leading={
                  desktop ? (
                    <Avatar single initials={initialsOf(who)} colorKey={inv.id} size="row" />
                  ) : undefined
                }
                title={
                  inv.station ? (
                    <>
                      {who} <span className="lg:font-normal lg:text-muted-ink">{inv.station}</span>
                    </>
                  ) : (
                    who
                  )
                }
                code={inv.code}
                copyName={who}
                expires={
                  expiry ? (
                    <span className={lapsed ? "font-semibold text-rose-ink" : undefined}>
                      {inviteExpiryText(expiry, t)}
                    </span>
                  ) : undefined
                }
                action={
                  lapsed && canInvite && onRenewInvite ? (
                    <RenewCodeButton name={who} onRenew={() => onRenewInvite(inv.id)} />
                  ) : undefined
                }
              />
            </div>
          );
        })}
      </SectionBody>
      <LearnMore
        linkLabel={t("people.learnMore")}
        body={t("people.inviteLearnMore")}
        className="self-start"
      />
    </SectionShell>
  );
}
