import { currentT } from "@/lib/i18n/current-t";
import { Check, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";

import type { StationRow } from "../stations.actions";
import { SectionTitle } from "./people-ui";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * The household's stations, on People: add, rename, remove (KNOWN_GAPS O37,
 * add-household-stations.sql). Renaming one renames it on everyone who has
 * it. A station anyone is on can't be removed until they're given another
 * (Station on their card). Read-only for a remote admin, and until the SQL is
 * applied, when it shows the five.
 */
export function StationsSection({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  const { stations } = useAppStores();
  const editable = canEdit && stations.available;
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);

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

  const add = async () => {
    if (!draft.trim()) return;
    if (await run(() => stations.create(draft))) {
      setDraft("");
      setAdding(false);
    }
  };

  return (
    <Card>
      <SectionTitle title={t("people.stations")} tip={t("people.whatEachPersonDoesTheir")} />

      <ul className="divide-y divide-neutral-tint">
        {stations.stations.map((s) => (
          <StationItem
            key={s.id}
            station={s}
            canEdit={editable}
            busy={busy}
            onlyOne={stations.stations.length === 1}
            onRename={(name) => run(() => stations.rename(s.id, name))}
            onDelete={() => run(() => stations.remove(s.id))}
          />
        ))}
      </ul>

      {editable &&
        (adding ? (
          <div className="mt-3 flex items-center gap-2">
            <Input
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void add();
                if (e.key === "Escape") setAdding(false);
              }}
              maxLength={30}
              placeholder={t("people.eGGardener")}
              aria-label={t("people.newStationSName")}
              className="min-w-0 flex-1"
            />
            <Button type="button" onClick={add} disabled={!draft.trim() || busy}>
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
        ) : (
          <Button
            type="button"
            className="mt-3"
            onClick={() => {
              setDraft("");
              setAdding(true);
            }}
          >
            <Plus /> {t("people.newStation")}
          </Button>
        ))}
    </Card>
  );
}

function StationItem({
  station,
  canEdit,
  busy,
  onlyOne,
  onRename,
  onDelete,
}: {
  station: StationRow;
  canEdit: boolean;
  busy: boolean;
  onlyOne: boolean;
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(station.name);
  const [confirming, setConfirming] = useState(false);
  const count = station.inUse;

  if (editing) {
    return (
      <li className="flex items-center gap-2 py-2">
        <Input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={30}
          aria-label={`Rename ${station.name}`}
          className="min-w-0 flex-1"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("people.saveName")}
          disabled={busy || !name.trim()}
          onClick={async () => {
            if (await onRename(name)) setEditing(false);
          }}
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
            setEditing(false);
          }}
        >
          <X />
        </Button>
      </li>
    );
  }

  // Why it can't go, said rather than a dead button.
  const blocked =
    count > 0
      ? currentT()(count === 1 ? "people.stationOnePerson" : "people.stationPeople", { count })
      : onlyOne
        ? currentT()("people.stationNeedOne")
        : null;

  return (
    <li className="flex min-h-11 flex-wrap items-center gap-x-2 py-1">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="block truncate text-item font-semibold text-foreground">
          {station.name}
        </span>
        <span className="text-small tabular-nums text-muted-ink">
          {t("people.peopleCount", { count })}
        </span>
      </span>
      {canEdit &&
        (confirming ? (
          <span className="flex basis-full flex-wrap items-center justify-end gap-2 pb-1">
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
          </span>
        ) : (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Rename ${station.name}`}
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              <Pencil />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove ${station.name}`}
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              <Trash2 />
            </Button>
          </>
        ))}
    </li>
  );
}
