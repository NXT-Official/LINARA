import { Briefcase, ChevronDown, Info, Loader2, LogOut, Package, Pencil, Tags } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Avatar } from "@/components/shared/avatar";
import { Field } from "@/components/shared/field";
import { ListRow } from "@/components/shared/list-row";
import { Modal } from "@/components/shared/modal";
import { StatusChip } from "@/components/shared/status-chip";
import { Button } from "@/components/ui/button";
import { LabelChips } from "@/features/teams/components/label-chip";
import type { Label } from "@/features/teams/teams.types";
import { PAY_HR_ENABLED } from "@/lib/pay-hr";

import { REGIONAL_MINIMUM_WAGE } from "../people.constants";
import type { Invite, PantryRole, Station } from "../people.types";
import { initialsOf } from "../people.utils";
import { LegalContributionSplitCard } from "./legal-contribution-split-card";
import { PANTRY_ROLE_LABEL, PantryRolePicker } from "./pantry-role-picker";
import { ROW_ACTION, SELECT_CLASS, SheetHeader } from "./people-ui";
import { useIntlLocale, useListText, useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * One member, or one pending invite, on People: a list row (avatar in their
 * own colour, name, a small line of who and where, a status chip) with the
 * rest underneath. In a large household (`compact`) the row is one line and
 * opens for the rest: terms, pantry role, contributions and actions. The
 * pantry role is a line of text with its picker one tap away (UX review
 * 2026-10-07).
 */
export function HelperRow({
  inv,
  canInvite,
  compact,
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
}: {
  inv: Invite;
  canInvite: boolean;
  compact: boolean;
  /** Shown when the list isn't already grouped by team. */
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
}) {
  const t = useT();
  const intl = useIntlLocale();
  const listText = useListText();
  const [open, setOpen] = useState(false);
  const [showContributions, setShowContributions] = useState(false);
  const [editingPantry, setEditingPantry] = useState(false);
  const [editingStation, setEditingStation] = useState(false);
  const [stationDraft, setStationDraft] = useState(inv.station);
  const [savingStation, setSavingStation] = useState(false);
  const displayName = inv.claimedName || inv.name;
  const isActive = inv.status === "active";
  const expanded = !compact || open;
  const belowMinimum = inv.wagePHP < REGIONAL_MINIMUM_WAGE;

  const meta = [
    inv.station,
    inv.employment === "live-in" ? t("people.liveIn") : t("people.liveOut"),
    inv.shift,
    t("people.restLabel", { day: inv.restDay }),
  ].join(" · ");

  const hasChips =
    (isActive && Boolean(inv.noticeLastDay)) || inv.flags.length > 0 || (compact && belowMinimum);

  return (
    <div className="py-1">
      <ListRow
        leading={
          <span className="flex items-center gap-2">
            {selectable && (
              <input
                type="checkbox"
                checked={selected}
                onChange={onSelect}
                aria-label={t("people.selectName", { name: displayName })}
                className="size-5 shrink-0 accent-header-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
              />
            )}
            <Avatar initials={initialsOf(displayName)} colorKey={inv.id} size="md" />
          </span>
        }
        title={displayName}
        meta={
          <>
            {meta}
            {expanded && (
              <span className="tabular-nums">
                {t("people.wageLabel", { amount: (inv.wagePHP || 0).toLocaleString() })}
              </span>
            )}
          </>
        }
        trailing={
          <span className="flex items-center gap-1">
            {isActive ? (
              <StatusChip status="done">{t("people.active")}</StatusChip>
            ) : (
              <StatusChip status="onit">{t("people.invitedPending")}</StatusChip>
            )}
            {compact && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setOpen((o) => !o)}
                aria-expanded={open}
                aria-label={
                  open
                    ? t("people.lessAbout", { name: displayName })
                    : t("people.moreAbout", { name: displayName })
                }
                className="-mr-2"
              >
                <ChevronDown
                  className={`transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${
                    open ? "rotate-180" : ""
                  }`}
                />
              </Button>
            )}
          </span>
        }
      />

      <div className="space-y-1.5 pb-1 pl-11">
        {hasChips && (
          <div className="flex flex-wrap items-center gap-1.5">
            {isActive && inv.noticeLastDay && (
              <StatusChip status="onit">
                {t("people.leavingOn", {
                  date: new Date(`${inv.noticeLastDay}T00:00:00`).toLocaleDateString(intl, {
                    month: "short",
                    day: "numeric",
                  }),
                })}
              </StatusChip>
            )}
            {inv.flags.length > 0 && (
              <StatusChip status="onhold">
                {t("people.flagsCount", { count: inv.flags.length })}
              </StatusChip>
            )}
            {compact && belowMinimum && (
              <StatusChip status="onhold">{t("people.belowMinimum")}</StatusChip>
            )}
          </div>
        )}
        {(teamName || labels.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {teamName && (
              <span className="text-small font-semibold text-muted-ink">{teamName}</span>
            )}
            <LabelChips labels={labels} max={compact ? 3 : 6} />
          </div>
        )}
        {alsoAt.length > 0 && (
          <div className="text-small text-muted-ink">
            {t("people.alsoWorksAt", { places: listText(alsoAt) })}
          </div>
        )}

        {expanded && (
          <>
            <div className="text-small text-muted-ink">
              {!isActive
                ? richText(t("people.codeInvitedBy", { name: inv.createdBy }), {
                    code: (
                      <span className="font-semibold tabular-nums tracking-wider text-foreground">
                        {inv.code}
                      </span>
                    ),
                  })
                : t("people.claimedOwn")}
              {inv.pantryRole &&
                richText(t("people.pantryLabel"), {
                  role: (
                    <span className="font-semibold text-foreground">
                      {PANTRY_ROLE_LABEL[inv.pantryRole]}
                    </span>
                  ),
                })}
            </div>

            {belowMinimum && (
              <AlertStrip tone="rose" className="mt-1">
                {richText(t("people.wageIsBelowTheRegional"), {
                  span: (
                    <span className="font-semibold">
                      {t("people.batasKasambahayComplianceWarning2")}
                    </span>
                  ),
                  span2: (
                    <span className="font-semibold tabular-nums">
                      ₱{REGIONAL_MINIMUM_WAGE.toLocaleString()}
                    </span>
                  ),
                })}
              </AlertStrip>
            )}

            {inv.flags.length > 0 && (
              <ul className="space-y-0.5 text-small text-rose-ink">
                {inv.flags.map((f) => (
                  <li key={f.id}>
                    {richText(t("people.flaggedField", { note: f.note ? `: "${f.note}"` : "" }), {
                      field: <span className="font-semibold">{f.field}</span>,
                    })}
                  </li>
                ))}
              </ul>
            )}

            <div className="-ml-3 flex flex-wrap items-center gap-x-1">
              {PAY_HR_ENABLED && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={ROW_ACTION}
                  aria-expanded={showContributions}
                  onClick={() => setShowContributions((v) => !v)}
                >
                  <Info />{" "}
                  {showContributions ? t("people.hideContributions") : t("people.contributions")}
                </Button>
              )}
              {canInvite && PAY_HR_ENABLED && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={ROW_ACTION}
                  onClick={onEditWage}
                >
                  <Pencil /> {t("people.editWage")}
                </Button>
              )}
              {canInvite && onEditTeam && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={ROW_ACTION}
                  onClick={onEditTeam}
                >
                  <Tags /> {t("people.teamsHouses")}
                </Button>
              )}
              {canInvite && onSetStation && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={ROW_ACTION}
                  onClick={() => {
                    setStationDraft(inv.station);
                    setEditingStation(true);
                  }}
                >
                  <Briefcase /> {t("people.station")}
                </Button>
              )}
              {canInvite && inv.pantryRole && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={ROW_ACTION}
                  onClick={() => setEditingPantry(true)}
                >
                  <Package /> {t("people.pantryRole")}
                </Button>
              )}
              {canInvite && isActive && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className={`${ROW_ACTION} ml-auto text-rose-ink hover:bg-rose-chip`}
                  onClick={onEnd}
                >
                  <LogOut /> {t("people.endEmployment")}
                </Button>
              )}
            </div>

            {showContributions && <LegalContributionSplitCard wagePHP={inv.wagePHP} />}
          </>
        )}

        {!isActive && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={onShowCode}
            >
              {t("people.showCode")}
            </Button>
            {canInvite && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className={`${ROW_ACTION} text-rose-ink hover:bg-rose-chip`}
                onClick={onCancelInvite}
              >
                {t("people.cancel")}
              </Button>
            )}
          </div>
        )}
      </div>

      {expanded && editingStation && onSetStation && (
        <Modal onClose={() => setEditingStation(false)}>
          <SheetHeader
            title={richText(t("people.sStation"), { displayName: displayName })}
            intro={t("people.theirColourOnThePass")}
            onClose={() => setEditingStation(false)}
          />
          <div className="mt-4">
            <Field label={t("people.station")}>
              <select
                value={stationDraft}
                onChange={(e) => setStationDraft(e.target.value)}
                aria-label={`${displayName}'s station`}
                className={SELECT_CLASS}
              >
                {(stations.includes(inv.station) ? stations : [inv.station, ...stations]).map(
                  (name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ),
                )}
              </select>
            </Field>
          </div>
          <div className="mt-5 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditingStation(false)}>
              {t("people.cancel")}
            </Button>
            <Button
              type="button"
              disabled={savingStation || stationDraft === inv.station}
              onClick={async () => {
                setSavingStation(true);
                try {
                  await onSetStation(stationDraft);
                  toast.success(
                    t("people.isOnStationNow", { name: displayName, station: stationDraft }),
                  );
                  setEditingStation(false);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : t("common.couldntSaveThat"));
                } finally {
                  setSavingStation(false);
                }
              }}
            >
              {richText(t("people.save"), {
                value: savingStation && (
                  <Loader2 className="animate-spin motion-reduce:animate-none" />
                ),
              })}
            </Button>
          </div>
        </Modal>
      )}
      {expanded && editingPantry && inv.pantryRole && (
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
