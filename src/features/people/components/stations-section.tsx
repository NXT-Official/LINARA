import { currentT } from "@/lib/i18n/current-t";
import { Check, ChevronRight, Info, Loader2, Plus, UserPlus, X } from "lucide-react";
import { useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { LearnMore } from "@/components/shared/help-tip";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";

import type { StationRow } from "../stations.actions";
import { SectionBody, SectionShell } from "./people-ui";
import { inviteExpiry, stationDot } from "./people-ui.utils";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const ROW_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green";

/**
 * The household's stations, on People (hm-36): one card with a row per
 * station, "+ New station" and "Assign member to station" last. The second
 * goes to Members (`onAssign`), where a member's station is set. Tapping a row opens it to rename or
 * remove (KNOWN_GAPS O37, add-household-stations.sql). Renaming one renames
 * it on everyone who has it. A station anyone is on can't be removed until
 * they're given another (Station in Edit member). Read-only for a remote
 * admin, and until the SQL is applied, when it shows the five.
 */
export function StationsSection({
  canEdit,
  onAssign,
}: {
  canEdit: boolean;
  /** Opens Members with the list marked. */
  onAssign?: () => void;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const { stations, invites } = useAppStores();
  const editable = canEdit && stations.available;
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // A ref, not `busy`: two taps in one frame both see the old state.
  const inFlight = useRef(false);

  const run = async (fn: () => Promise<unknown>) => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("common.couldntSaveThat"));
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const taken = (name: string, exceptId?: string) => {
    const key = normaliseName(name);
    return stations.stations.some((x) => x.id !== exceptId && normaliseName(x.name) === key);
  };

  const add = async () => {
    if (!draft.trim()) return;
    if (taken(draft)) {
      setAddError(currentT()("people.errStationExists"));
      return;
    }
    setAddError(null);
    if (await run(() => stations.create(draft))) {
      setDraft("");
      setAdding(false);
    }
  };

  // Members who have been invited and haven't accepted yet, per station.
  const invitedOn = (name: string) => {
    const open = invites.invites.filter((i) => i.status === "pending" && i.station === name);
    const expired = open.filter((i) => inviteExpiry(i.expiresAt)?.kind === "expired").length;
    return { pending: open.length - expired, expired };
  };

  return (
    <SectionShell title={t("people.stations")} sub={t("people.stationsIntro")} reserveSub>
      <SectionBody className="px-0 py-0">
        <ul className="divide-y divide-neutral-tint">
          {stations.stations.map((s) => (
            <StationItem
              key={s.id}
              station={s}
              {...invitedOn(s.name)}
              canEdit={editable}
              busy={busy}
              onlyOne={stations.stations.length === 1}
              isTaken={(name) => taken(name, s.id)}
              onRename={(name) => run(() => stations.rename(s.id, name))}
              onDelete={() => run(() => stations.remove(s.id))}
            />
          ))}
          {editable && (
            <li>
              {adding ? (
                <form
                  noValidate
                  className="px-3 py-2 lg:px-0"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void add();
                  }}
                >
                  <div className="flex items-center gap-2">
                    <Input
                      autoFocus
                      value={draft}
                      onChange={(e) => {
                        setDraft(e.target.value);
                        setAddError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setAdding(false);
                      }}
                      maxLength={30}
                      placeholder={t("people.eGGardener")}
                      aria-label={t("people.newStationSName")}
                      aria-invalid={!!addError}
                      className="min-w-0 flex-1"
                    />
                    <Button type="submit" disabled={!draft.trim() || busy}>
                      {busy ? (
                        <Loader2 className="animate-spin motion-reduce:animate-none" />
                      ) : (
                        t("people.add")
                      )}
                    </Button>
                    <Button type="button" variant="outline" onClick={() => setAdding(false)}>
                      {t("people.cancel")}
                    </Button>
                  </div>
                  {addError && (
                    <p role="alert" className="mt-1 text-small font-semibold text-rose-ink">
                      {addError}
                    </p>
                  )}
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDraft("");
                    setAdding(true);
                  }}
                  className={`flex min-h-14 w-full cursor-pointer items-center gap-3 px-3 text-left text-item font-bold text-header-green transition-colors duration-200 hover:bg-background active:bg-grey-chip motion-reduce:transition-none lg:rounded-field lg:px-0 ${onAssign ? "" : "rounded-b-card"} ${ROW_FOCUS}`}
                >
                  <span aria-hidden className="grid size-9 place-items-center">
                    <Plus className="size-4" />
                  </span>
                  {t("people.newStation")}
                </button>
              )}
            </li>
          )}
          {editable && onAssign && (
            <li>
              <button
                type="button"
                onClick={onAssign}
                className={`flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-b-card px-3 text-left text-item font-bold text-header-green transition-colors duration-200 hover:bg-background active:bg-grey-chip motion-reduce:transition-none lg:rounded-field lg:px-0 ${ROW_FOCUS}`}
              >
                <span aria-hidden className="grid size-9 place-items-center">
                  <UserPlus className="size-4" />
                </span>
                {t("people.assignToStation")}
              </button>
            </li>
          )}
        </ul>
      </SectionBody>

      {desktop ? (
        <LearnMore
          linkLabel={t("people.learnMore")}
          body={t("people.stationsNote")}
          className="self-start"
        />
      ) : (
        <p className="flex items-start gap-2 px-1 text-body text-muted-ink">
          <Info aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>{t("people.stationsNote")}</span>
        </p>
      )}
    </SectionShell>
  );
}

function StationItem({
  station,
  pending,
  expired,
  canEdit,
  busy,
  onlyOne,
  isTaken,
  onRename,
  onDelete,
}: {
  station: StationRow;
  pending: number;
  /** Invites whose code ran out before anyone used it. */
  expired: number;
  canEdit: boolean;
  busy: boolean;
  onlyOne: boolean;
  isTaken: (name: string) => boolean;
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(station.name);
  const [confirming, setConfirming] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const count = station.inUse;
  const hex = stationDot(station.name);

  if (editing) {
    // Why it can't go, said rather than a dead button.
    const blocked =
      count > 0
        ? currentT()(count === 1 ? "people.stationOnePerson" : "people.stationPeople", { count })
        : onlyOne
          ? currentT()("people.stationNeedOne")
          : null;

    return (
      <li className="space-y-2 px-3 py-2 lg:px-0">
        <form
          noValidate
          className="flex items-center gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || !name.trim()) return;
            if (isTaken(name)) {
              setNameError(currentT()("people.errStationExists"));
              return;
            }
            setNameError(null);
            if (await onRename(name)) setEditing(false);
          }}
        >
          <Input
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameError(null);
            }}
            maxLength={30}
            aria-label={t("people.renameStation", { name: station.name })}
            aria-invalid={!!nameError}
            className="min-w-0 flex-1"
          />
          <Button
            type="submit"
            variant="ghost"
            size="icon"
            aria-label={t("people.saveName")}
            disabled={busy || !name.trim()}
          >
            <Check />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("people.cancel")}
            onClick={() => {
              setName(station.name);
              setNameError(null);
              setConfirming(false);
              setEditing(false);
            }}
          >
            <X />
          </Button>
        </form>
        {nameError && (
          <p role="alert" className="text-small font-semibold text-rose-ink">
            {nameError}
          </p>
        )}
        {confirming ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {blocked ? (
              <>
                <span className="text-body text-muted-ink">{blocked}</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  onClick={() => setConfirming(false)}
                >
                  {t("people.ok")}
                </Button>
              </>
            ) : (
              <>
                <span className="text-body text-muted-ink">
                  {richText(t("people.remove2"), { name: station.name })}
                </span>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="min-h-11"
                  disabled={busy}
                  onClick={onDelete}
                >
                  {t("people.remove")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11"
                  onClick={() => setConfirming(false)}
                >
                  {t("people.keep")}
                </Button>
              </>
            )}
          </div>
        ) : (
          <div className="flex justify-end">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11 text-rose-ink hover:bg-rose-chip"
              aria-label={t("people.removeStation", { name: station.name })}
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              {t("people.remove")}
            </Button>
          </div>
        )}
      </li>
    );
  }

  const body = (
    <>
      <span
        aria-hidden
        className="grid size-9 shrink-0 place-items-center rounded-field bg-[var(--station-soft)] lg:rounded-full lg:border lg:border-neutral-tint lg:bg-card"
        style={{ "--station-soft": hex.soft } as CSSProperties}
      >
        <span className="size-3 rounded-full lg:size-3.5" style={{ backgroundColor: hex.solid }} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="block truncate text-card-title font-bold text-foreground">
          {station.name}
        </span>
        {count > 0 && (
          <span className="flex flex-wrap items-center gap-x-2 text-body tabular-nums text-muted-ink">
            {t("people.memberCount", { count })}
            {pending > 0 && (
              <span className="font-bold text-accent-word">{t("people.pendingWord")}</span>
            )}
            {expired > 0 && (
              <span className="font-bold text-rose-ink">{t("people.inviteExpiredPill")}</span>
            )}
          </span>
        )}
      </span>
    </>
  );

  if (!canEdit) {
    return (
      <li className="flex min-h-14 items-center gap-3 px-3 py-2 lg:min-h-16 lg:px-0">{body}</li>
    );
  }
  return (
    <li>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setName(station.name);
          setEditing(true);
        }}
        className={`flex min-h-14 lg:min-h-16 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left transition-colors duration-200 hover:bg-background active:bg-grey-chip motion-reduce:transition-none lg:px-0 disabled:cursor-not-allowed disabled:opacity-60 ${ROW_FOCUS}`}
      >
        {body}
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-ink" />
      </button>
    </li>
  );
}

/** Names clash whatever the case or spacing, as the database's index does. */
const normaliseName = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
