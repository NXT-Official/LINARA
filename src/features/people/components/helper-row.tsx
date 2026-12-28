import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { Modal } from "@/components/shared/modal";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Button } from "@/components/ui/button";
import type { Label } from "@/features/teams/teams.types";
import { useIntlLocale, useT } from "@/lib/i18n/locale-context";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { cn } from "@/lib/utils";
import { richText } from "@/lib/i18n/rich-text";

import { REGIONAL_MINIMUM_WAGE, stationTone } from "../people.constants";
import type { Employment, Invite, PantryRole, Station } from "../people.types";
import { initialsOf } from "../people.utils";
import { inviteExpiry } from "./people-ui.utils";
import { EditMemberSheet, MemberStatusLine } from "./edit-member-sheet";
import { PantryRolePicker } from "./pantry-role-picker";
import { Pill, SheetHeader } from "./people-ui";

/**
 * One member, or one pending invite, on People (hm-47): a row with their
 * avatar in their own colour, their name, a status line ("Account has been
 * set-up", or "Invited" with a "Has not accepted yet" pill) and a chevron.
 * Tapping it opens the Edit member sheet (hm-35), which holds everything the
 * old row carried. Only things a manager must not miss stay on the row: a
 * notice of leaving, flags on their record, a wage under the minimum.
 */
export function HelperRow({
  inv,
  canInvite,
  teamName,
  labels,
  alsoAt = [],
  selectable,
  selected,
  onSelect,
  onShowCode,
  onCancelInvite,
  onEditWage,
  onEditTeam,
  onEnd,
  onSetPantryRole,
  stations = [],
  onSetStation,
  onAddStation,
  onSetExtraStations,
  onSetEmployment,
  onRenewInvite,
}: {
  inv: Invite;
  canInvite: boolean;
  /** Their team, shown in the sheet. */
  teamName: string | null;
  labels: Label[];
  /** The household's other places they also work in. */
  alsoAt?: string[];
  /** Bulk selection is on. */
  selectable: boolean;
  selected: boolean;
  onSelect: () => void;
  onShowCode: () => void;
  onCancelInvite: () => void;
  onEditWage: () => void;
  /** Absent until add-teams-and-labels.sql is applied. */
  onEditTeam?: () => void;
  onEnd: () => void;
  onSetPantryRole: (role: PantryRole) => Promise<void>;
  /** The household's stations, for the Station picker. */
  stations?: Station[];
  /** Absent until add-household-stations.sql is applied. */
  onSetStation?: (station: Station) => Promise<void>;
  /** Absent until add-household-stations.sql is applied. */
  onAddStation?: (name: string) => Promise<void>;
  /** Absent until add-extra-stations.sql is applied, and for roles that cannot edit stations. */
  onSetExtraStations?: (extraStations: Station[]) => Promise<void>;
  /** Where they live; absent for roles that cannot edit it. */
  onSetEmployment?: (employment: Employment) => Promise<void>;
  /** A new code for an invite that ran out; absent for roles that cannot, or before the SQL is applied. */
  onRenewInvite?: () => Promise<unknown>;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const intl = useIntlLocale();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingPantry, setEditingPantry] = useState(false);
  const displayName = inv.claimedName || inv.name;
  const isActive = inv.status === "active";
  const inviteLapsed = inv.status === "pending" && inviteExpiry(inv.expiresAt)?.kind === "expired";
  const belowMinimum = HR_SECTION_ENABLED && inv.wagePHP < REGIONAL_MINIMUM_WAGE;
  const notes = [
    ...(isActive && inv.noticeLastDay
      ? [
          t("people.leavingOn", {
            date: new Date(`${inv.noticeLastDay}T00:00:00`).toLocaleDateString(intl, {
              month: "short",
              day: "numeric",
            }),
          }),
        ]
      : []),
    ...(inv.flags.length > 0 ? [t("people.flagsCount", { count: inv.flags.length })] : []),
    ...(belowMinimum ? [t("people.belowMinimum")] : []),
  ];
  const hasChips = notes.length > 0;
  const extraStations = inv.extraStations ?? [];

  return (
    <div className="flex items-center gap-1">
      {selectable && (
        <input
          type="checkbox"
          checked={selected}
          onChange={onSelect}
          aria-label={t("people.selectName", { name: displayName })}
          className="size-5 shrink-0 accent-header-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
        />
      )}
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setSheetOpen(true)}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-field py-[13px] text-left lg:py-3 transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] press-row motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
      >
        <Avatar single initials={initialsOf(displayName)} colorKey={inv.id} size="row" />
        <span className="min-w-[3.2rem] shrink">
          <span className="block min-w-0 truncate text-[13.5px] font-bold leading-[1.4] text-foreground lg:text-[0.9375rem] lg:font-semibold lg:leading-[1.3]">
            {displayName}
          </span>
          <MemberStatusLine
            active={isActive}
            pending={
              desktop
                ? {
                    text: inviteLapsed ? t("people.inviteExpiredPill") : t("people.notAcceptedYet"),
                    lapsed: inviteLapsed,
                  }
                : undefined
            }
          />
          {extraStations.length > 0 && (
            <span data-testid="extra-stations" className="mt-1 flex flex-wrap gap-1">
              <span className="sr-only">{t("people.extraStations")}</span>
              {extraStations.map((name) => (
                <span
                  key={name}
                  className={cn(
                    "max-w-full truncate rounded-full px-1.5 py-px text-[10px] font-semibold leading-[1.5] lg:text-[0.6875rem]",
                    stationTone(name),
                  )}
                >
                  {name}
                </span>
              ))}
            </span>
          )}
        </span>
        {!isActive && !desktop && (
          <span className="shrink-0 whitespace-nowrap">
            {inviteLapsed ? (
              <Pill tone="rose">{t("people.inviteExpiredPill")}</Pill>
            ) : (
              <Pill tone="apricot">{t("people.notAcceptedYet")}</Pill>
            )}
          </span>
        )}
        {/* Not drawn: things a manager must not miss stay reachable as a dot on the
            row (the words are read out, and the sheet carries the detail). */}
        {hasChips && (
          <span
            role="img"
            aria-label={notes.join(", ")}
            title={notes.join(", ")}
            className="size-2.5 shrink-0 rounded-full bg-rose-ink"
          />
        )}
        <ChevronRight aria-hidden className="ml-auto size-4 shrink-0 text-muted-ink" />
      </button>

      <EditMemberSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        inv={inv}
        canInvite={canInvite}
        stations={stations}
        onSetStation={onSetStation}
        onAddStation={onAddStation}
        onSetExtraStations={onSetExtraStations}
        onSetEmployment={onSetEmployment}
        teamName={teamName}
        labels={labels}
        alsoAt={alsoAt}
        onShowCode={onShowCode}
        onCancelInvite={onCancelInvite}
        onEditWage={onEditWage}
        onEditTeam={onEditTeam}
        onEditPantry={() => setEditingPantry(true)}
        onEnd={onEnd}
        onRenewInvite={onRenewInvite}
      />

      {editingPantry && inv.pantryRole && (
        <Modal onClose={() => setEditingPantry(false)}>
          <SheetHeader
            title={richText(t("people.sPantryRole"), { displayName: displayName })}
            onClose={() => setEditingPantry(false)}
          />
          <PantryRolePicker
            name={displayName}
            role={inv.pantryRole}
            canChange={canInvite}
            onChange={onSetPantryRole}
          />
          <div className="mt-5 flex justify-end">
            <Button type="button" onClick={() => setEditingPantry(false)}>
              {t("people.done")}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
