import {
  Check,
  ChevronRight,
  Info,
  ChevronDown,
  KeyRound,
  Loader2,
  Package,
  Pencil,
  Plus,
  Tags,
  UserMinus,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Avatar } from "@/components/shared/avatar";
import { BottomSheet } from "@/components/shared/bottom-sheet";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LabelChips } from "@/features/teams/components/label-chip";
import type { Label } from "@/features/teams/teams.types";
import { useIntlLocale, useListText, useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { PAY_HR_ENABLED } from "@/lib/pay-hr";
import { cn } from "@/lib/utils";

import { REGIONAL_MINIMUM_WAGE, stationTone } from "../people.constants";
import type { Employment, Invite, Station } from "../people.types";
import { initialsOf } from "../people.utils";
import { LegalContributionSplitCard } from "./legal-contribution-split-card";
import { PANTRY_ROLE_LABEL } from "./pantry-role-picker";
import { RenewCodeButton, SheetSelect } from "./people-ui";
import { flagFieldLabel, inviteExpiry, inviteExpiryText } from "./people-ui.utils";
import { shownTime, weekdayFullName } from "@/lib/time";
import { SHIFT_SECTION_ENABLED } from "@/lib/shift-section";

/** Matches LIMITS.extraStations and the database's cap (add-extra-stations.sql). */
const MAX_EXTRA_STATIONS = 4;

/** The status line under a member's name: a tick and "Account has been set-up", or "Invited". */
export function MemberStatusLine({
  active,
  pending,
}: {
  active: boolean;
  /**
   * Desktop (hm-47): an invite's line reads "Has not accepted yet" in apricot (or the
   * rose "Invite expired") instead of "Invited" with a pill beside it; "Invited" stays
   * for screen readers.
   */
  pending?: { text: string; lapsed: boolean };
}) {
  const t = useT();
  if (!active && pending) {
    return (
      <span
        className={cn(
          "mt-[3px] flex items-center gap-1.5 text-[10.5px] leading-[1.5] lg:text-[0.8125rem]",
          pending.lapsed ? "text-rose-ink" : "text-apricot-deep",
        )}
      >
        <span className="sr-only">{t("people.invitedStatus")}</span>
        {pending.text}
      </span>
    );
  }
  return (
    <span className="mt-[3px] flex items-center gap-1.5 text-[10.5px] leading-[1.5] text-muted-ink lg:text-[0.8125rem]">
      {active ? <Check aria-hidden className="size-[11px] shrink-0 lg:size-3" /> : null}
      {active ? t("people.accountSetUp") : t("people.invitedStatus")}
    </span>
  );
}

/** A drawn row in the sheet: icon, words and a chevron, in the same soft fill as the selects. */
function ActionRow({
  icon,
  children,
  onClick,
  expanded,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  expanded?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={expanded}
      className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-button border border-neutral-tint bg-background px-3 text-left text-item font-semibold text-foreground transition-[background-color,transform] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-grey-chip press-row motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 [&_svg]:size-4 [&_svg]:shrink-0"
    >
      <span aria-hidden className="text-muted-ink">
        {icon}
      </span>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
      <ChevronRight aria-hidden className="text-muted-ink" />
    </button>
  );
}

/**
 * Tapping a member opens this (hm-35): their station and living arrangement
 * as selects, Save at the top right, and under them everything else a member
 * row used to carry: wage, contributions, teams, pantry role, the invite's
 * code. "Remove from household" ends the employment through the existing
 * confirm. Anything that opens its own dialog runs after this sheet has
 * closed (`onClosed`), so focus is never fought over.
 */
export function EditMemberSheet({
  open,
  onOpenChange,
  inv,
  canInvite,
  stations,
  onSetStation,
  onAddStation,
  onSetExtraStations,
  onSetEmployment,
  teamName,
  labels,
  alsoAt,
  onShowCode,
  onCancelInvite,
  onEditWage,
  onEditTeam,
  onEditPantry,
  onEnd,
  onRenewInvite,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inv: Invite;
  canInvite: boolean;
  stations: Station[];
  onSetStation?: (station: Station) => Promise<void>;
  /** Absent until add-household-stations.sql is applied, and for roles that cannot edit stations. */
  onAddStation?: (name: string) => Promise<void>;
  /** Her extra role tags. Absent until add-extra-stations.sql is applied, and for roles that cannot edit stations. */
  onSetExtraStations?: (extraStations: Station[]) => Promise<void>;
  /** Where she lives. Absent for roles that cannot edit it. */
  onSetEmployment?: (employment: Employment) => Promise<void>;
  teamName: string | null;
  labels: Label[];
  alsoAt: string[];
  onShowCode: () => void;
  onCancelInvite: () => void;
  onEditWage: () => void;
  onEditTeam?: () => void;
  onEditPantry: () => void;
  onEnd: () => void;
  /** A new code for an invite that ran out; absent for roles that cannot, or before the SQL is applied. */
  onRenewInvite?: () => Promise<unknown>;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const listText = useListText();
  const intl = useIntlLocale();
  const displayName = inv.claimedName || inv.name;
  const isActive = inv.status === "active";
  const belowMinimum = HR_SECTION_ENABLED && inv.wagePHP < REGIONAL_MINIMUM_WAGE;
  const expiry = inv.status === "pending" ? inviteExpiry(inv.expiresAt) : null;
  const lapsed = expiry?.kind === "expired";
  const [draft, setDraft] = useState<Station>(inv.station);
  const [draftExtras, setDraftExtras] = useState<Station[]>(inv.extraStations ?? []);
  const [draftLives, setDraftLives] = useState<Employment>(inv.employment);
  const [confirmingLives, setConfirmingLives] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showContributions, setShowContributions] = useState(false);
  const saveInFlight = useRef(false);
  // What to open once the sheet is gone.
  const next = useRef<(() => void) | null>(null);

  const extrasKey = (inv.extraStations ?? []).join("\u0000");
  useEffect(() => {
    if (open) {
      setDraft(inv.station);
      setDraftExtras(inv.extraStations ?? []);
      setDraftLives(inv.employment);
      setConfirmingLives(false);
      setConfirmingCancel(false);
      setSaveError(null);
      setShowContributions(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- extrasKey stands for inv.extraStations, so a refetch with the same tags doesn't wipe a draft
  }, [open, inv.station, inv.employment, extrasKey]);

  const then = (fn: () => void) => () => {
    next.current = fn;
    onOpenChange(false);
  };

  const canEditStation = canInvite && Boolean(onSetStation);
  const canEditLives = canInvite && Boolean(onSetEmployment);
  const stationOptions = stations.includes(inv.station) ? stations : [inv.station, ...stations];
  const stationChanged = canEditStation && draft !== inv.station;
  const livesChanged = canEditLives && draftLives !== inv.employment;
  // Extra role tags: a visual tag only. The main station is never one of them.
  const canEditExtras =
    canEditStation && Boolean(onSetExtraStations) && inv.extraStations !== undefined;
  const extraOptions = stationOptions.filter((name) => name !== draft);
  const chosenExtras = draftExtras.filter((name) => name !== draft);
  const extrasChanged =
    canEditExtras &&
    (chosenExtras.length !== (inv.extraStations ?? []).length ||
      chosenExtras.some((name) => !(inv.extraStations ?? []).includes(name)));
  const toggleExtra = (name: Station) =>
    setDraftExtras((prev) => {
      const current = prev.filter((x) => x !== draft);
      if (current.includes(name)) return current.filter((x) => x !== name);
      return current.length >= MAX_EXTRA_STATIONS ? current : [...current, name];
    });

  // Save. A change to where an accepted member lives is one of the terms she
  // reviewed, so it asks first (she sees it in her app); an invite's terms
  // are just edited. Station first, then where she lives, one at a time.
  const save = async (confirmed = false) => {
    if (saveInFlight.current || (!stationChanged && !livesChanged && !extrasChanged)) return;
    if (livesChanged && isActive && !confirmed) {
      setConfirmingLives(true);
      return;
    }
    saveInFlight.current = true;
    setSaving(true);
    setConfirmingLives(false);
    setSaveError(null);
    try {
      if (stationChanged && onSetStation) {
        await onSetStation(draft);
        toast.success(t("people.isOnStationNow", { name: displayName, station: draft }));
      }
      if (extrasChanged && onSetExtraStations) {
        await onSetExtraStations(chosenExtras);
      }
      if (livesChanged && onSetEmployment) {
        try {
          await onSetEmployment(draftLives);
        } catch (err) {
          setDraftLives(inv.employment);
          throw err;
        }
      }
      // A new station has its own message above.
      if (!stationChanged) toast.success(t("common.saved"));
      onOpenChange(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : t("common.couldntSaveThat");
      setSaveError(message);
      toast.error(message);
    } finally {
      saveInFlight.current = false;
      setSaving(false);
    }
  };

  const facts =
    (SHIFT_SECTION_ENABLED ? shownTime(inv.shift) : "") +
    (HR_SECTION_ENABLED
      ? `${SHIFT_SECTION_ENABLED ? " · " : ""}${t("people.restLabel", { day: weekdayFullName(inv.restDay) })}${t("people.wageLabel", { amount: (inv.wagePHP || 0).toLocaleString() })}`
      : "");

  // Cancel invite (pending) or Remove from household (claimed). On a phone it sits under the
  // station field, centred; on desktop it is the dialog's last row, bottom right. Rendered
  // once, in one place, so the tree never holds two copies.
  const destructive = (
    <>
      {!isActive && canInvite && !confirmingCancel && (
        <div className={desktop ? "flex justify-center" : "mt-2 flex justify-center"}>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 font-bold text-rose-ink hover:bg-rose-chip"
            onClick={() => setConfirmingCancel(true)}
          >
            <UserMinus /> {t("people.cancelInvite")}
          </Button>
        </div>
      )}
      {!isActive && canInvite && confirmingCancel && (
        <div
          role="alert"
          aria-label={t("people.cancelInviteConfirmLabel")}
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 rounded-field bg-rose-chip px-3 py-2 text-body text-rose-ink",
            !desktop && "mt-3",
          )}
        >
          <span className="min-w-0 break-words">
            {t("people.cancelInviteConfirm", { name: displayName })}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="min-h-11"
              onClick={then(onCancelInvite)}
            >
              {t("people.cancelInvite")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11"
              onClick={() => setConfirmingCancel(false)}
            >
              {t("people.keep")}
            </Button>
          </span>
        </div>
      )}
      {isActive && canInvite && (
        <div className={desktop ? "flex justify-center" : "mt-2 flex justify-center"}>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 font-bold text-rose-ink hover:bg-rose-chip"
            onClick={then(onEnd)}
          >
            <UserMinus /> {t("people.removeFromHousehold")}
          </Button>
        </div>
      )}
    </>
  );

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t("people.editMember")}
      closeLabel={t("people.close")}
      onClosed={() => {
        const fn = next.current;
        next.current = null;
        fn?.();
      }}
      // Desktop (hm-35): a 520px dialog, 28px sides, the title at 19px.
      className="lg:max-w-[520px] lg:rounded-[22px] lg:px-7 lg:py-[26px] lg:[&>[data-sheet-drag-zone]:not([aria-hidden])]:mb-5 lg:[&_h2]:text-[1.1875rem]"
      headerAction={
        <Button
          type="button"
          variant="ghost"
          className="px-2 font-bold"
          disabled={
            saving || confirmingLives || (!stationChanged && !livesChanged && !extrasChanged)
          }
          onClick={() => void save()}
        >
          {saving && <Loader2 className="animate-spin motion-reduce:animate-none" />}
          {richText(t("people.save"), { value: "" })}
        </Button>
      }
    >
      <div className="mt-4 flex items-center gap-3 lg:mt-0 lg:rounded-[14px] lg:bg-background lg:p-3.5">
        <Avatar single initials={initialsOf(displayName)} colorKey={inv.id} size="lg" />
        <div className="min-w-0">
          <div className="text-card-title font-bold text-foreground [overflow-wrap:anywhere]">
            {displayName}
          </div>
          <MemberStatusLine active={isActive} />
        </div>
      </div>

      <div className="mt-4 flex gap-3 lg:gap-3.5">
        <SheetSelect
          label={t("people.station")}
          value={draft}
          disabled={!canEditStation || saving}
          onChange={(e) => setDraft(e.target.value)}
        >
          {stationOptions.map((name) => (
            <option key={name} value={name}>
              {name || t("people.unassigned")}
            </option>
          ))}
        </SheetSelect>
        <SheetSelect
          label={t("people.lives")}
          value={draftLives}
          disabled={!canEditLives || saving}
          onChange={(e) => {
            setDraftLives(e.target.value as Employment);
            setConfirmingLives(false);
          }}
        >
          <option value="live-in">{t("people.liveIn")}</option>
          <option value="live-out">{t("people.liveOut")}</option>
        </SheetSelect>
      </div>

      {canEditExtras && (
        <fieldset className="mt-3 min-w-0" disabled={saving}>
          <legend className="text-small font-bold text-muted-ink">
            {t("people.extraStations")}
          </legend>
          <p className="mt-0.5 text-small text-muted-ink">{t("people.extraStationsHint")}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {extraOptions.map((name) => {
              const on = chosenExtras.includes(name);
              const full = !on && chosenExtras.length >= MAX_EXTRA_STATIONS;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={on}
                  disabled={full}
                  onClick={() => toggleExtra(name)}
                  className={cn(
                    "inline-flex min-h-9 max-w-full cursor-pointer items-center gap-1 rounded-full border px-3 text-small font-semibold transition-[background-color,transform,opacity] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
                    on
                      ? `border-transparent ${stationTone(name)}`
                      : "border-neutral-tint bg-background text-foreground hover:bg-grey-chip",
                  )}
                >
                  {on && <Check aria-hidden className="size-3.5 shrink-0" />}
                  <span className="min-w-0 truncate">{name}</span>
                </button>
              );
            })}
          </div>
          {chosenExtras.length >= MAX_EXTRA_STATIONS && (
            <p className="mt-1.5 text-small text-muted-ink">{t("people.extraStationsFull")}</p>
          )}
        </fieldset>
      )}

      {confirmingLives && (
        <div
          role="group"
          aria-label={t("people.livesConfirmLabel")}
          className="mt-3 rounded-field bg-apricot-tint p-3 text-body text-apricot-deep"
        >
          <p>{t("people.livesConfirm", { name: displayName })}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" className="min-h-11" onClick={() => void save(true)}>
              {t("people.livesConfirmYes")}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              onClick={() => {
                setDraftLives(inv.employment);
                setConfirmingLives(false);
              }}
            >
              {t("people.cancel")}
            </Button>
          </div>
        </div>
      )}

      {saveError && (
        <AlertStrip tone="rose" className="mt-3">
          <span role="alert">{saveError}</span>
        </AlertStrip>
      )}

      {canEditStation && onAddStation && (
        <AddStationField
          onAdd={async (name) => {
            await onAddStation(name);
            setDraft(name);
          }}
        />
      )}

      {!desktop && destructive}

      <div className="mt-5 flex items-center gap-3" role="separator">
        <span className="text-small font-bold uppercase tracking-wide text-muted-ink">
          {t("people.more")}
        </span>
        <span aria-hidden className="h-px flex-1 bg-neutral-tint" />
      </div>

      <div className="mt-3 space-y-1.5 text-small text-muted-ink">
        {facts && <div className="tabular-nums">{facts}</div>}
        {isActive && inv.noticeLastDay && (
          <div className="font-semibold text-foreground">
            {t("people.leavingOn", {
              date: new Date(`${inv.noticeLastDay}T00:00:00`).toLocaleDateString(intl, {
                month: "short",
                day: "numeric",
              }),
            })}
          </div>
        )}
        {(teamName || labels.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {teamName && <span className="font-semibold">{teamName}</span>}
            <LabelChips labels={labels} max={6} />
          </div>
        )}
        {alsoAt.length > 0 && <div>{t("people.alsoWorksAt", { places: listText(alsoAt) })}</div>}
        <div>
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
        {expiry && (
          <div className={lapsed ? "font-semibold text-rose-ink" : undefined}>
            {lapsed
              ? t("people.codeExpiredLine")
              : t("people.codeExpiryLine", { when: inviteExpiryText(expiry, t) })}
          </div>
        )}
        {lapsed && <div>{t("people.expiredStillCounts")}</div>}
      </div>

      {belowMinimum && (
        <AlertStrip tone="rose" className="mt-3">
          {richText(t("people.wageIsBelowTheRegional"), {
            span: (
              <span className="font-semibold">{t("people.batasKasambahayComplianceWarning2")}</span>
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
        <ul className="mt-3 space-y-0.5 text-small text-rose-ink">
          {inv.flags.map((f) => (
            <li key={f.id}>
              {richText(t("people.flaggedField", { note: f.note ? `: "${f.note}"` : "" }), {
                field: <span className="font-semibold">{flagFieldLabel(f.field, t)}</span>,
              })}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-col gap-2">
        {canInvite && PAY_HR_ENABLED && (
          <ActionRow icon={<Pencil />} onClick={then(onEditWage)}>
            {t("people.editWage")}
          </ActionRow>
        )}
        {PAY_HR_ENABLED && (
          <ActionRow
            icon={<Info />}
            expanded={showContributions}
            onClick={() => setShowContributions((v) => !v)}
          >
            {showContributions ? t("people.hideContributions") : t("people.contributions")}
          </ActionRow>
        )}
        {showContributions && PAY_HR_ENABLED && (
          <LegalContributionSplitCard wagePHP={inv.wagePHP} />
        )}
        {canInvite && onEditTeam && (
          <ActionRow icon={<Tags />} onClick={then(onEditTeam)}>
            {t("people.teamsHouses")}
          </ActionRow>
        )}
        {canInvite && inv.pantryRole && (
          <ActionRow icon={<Package />} onClick={then(onEditPantry)}>
            {t("people.pantryRole")}
          </ActionRow>
        )}
        {!isActive && (
          <ActionRow icon={<KeyRound />} onClick={then(onShowCode)}>
            {t("people.showCode")}
          </ActionRow>
        )}
        {!isActive && canInvite && lapsed && onRenewInvite && (
          <RenewCodeButton
            onRenew={onRenewInvite}
            className="h-11 w-full justify-start gap-3 rounded-button border-neutral-tint bg-background px-3 text-item font-semibold text-foreground hover:bg-grey-chip [&_svg]:size-4"
          >
            {t("people.renewInviteCode")}
          </RenewCodeButton>
        )}
      </div>

      {desktop && canInvite && (
        <div
          data-testid="edit-member-footer"
          className="mt-4 flex flex-col gap-2 border-t border-neutral-tint pt-4"
        >
          {destructive}
        </div>
      )}
    </BottomSheet>
  );
}

/**
 * "Add station" as drawn under the Station select (hm-35): looks like a select,
 * opens a name field. The new station is picked for this member (Save assigns it).
 */
function AddStationField({ onAdd }: { onAdd: (name: string) => Promise<void> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const add = async () => {
    const clean = name.trim();
    if (!clean || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await onAdd(clean);
      setName("");
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("common.couldntSaveThat"));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-3 flex h-11 w-[calc(50%-0.375rem)] lg:w-[calc(50%-0.4375rem)] shrink-0 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-button border border-neutral-tint bg-background pl-3 pr-3 text-left text-item text-foreground transition-[background-color,transform] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-grey-chip press-row motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
      >
        <span className="min-w-0 truncate">{t("people.addStation")}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-ink" />
      </button>
    );
  }
  return (
    <div className="mt-3 flex items-center gap-2">
      <Input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void add();
          if (e.key === "Escape") setOpen(false);
        }}
        maxLength={30}
        placeholder={t("people.eGGardener")}
        aria-label={t("people.newStationSName")}
        className="min-w-0 flex-1"
      />
      <Button type="button" onClick={add} disabled={!name.trim() || busy}>
        {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <Plus />}
        {t("people.add")}
      </Button>
    </div>
  );
}
