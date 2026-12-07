import { ChevronRight, Home, Loader2, MapPin, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { SectionBody, SectionShell } from "@/features/people/components/people-ui";
import { useT } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";

import type { SavedPlace } from "../sharing.types";
import { clip, PLACE_DETAIL_LIMIT, PLACE_NAME_LIMIT } from "../sharing.utils";
import { PlaceEditDialog } from "./place-edit-dialog";

/**
 * One drawn row (hm-36): a grey rounded square with an icon, the name Bold, a
 * muted line. With `onOpen` the whole row is a button with a chevron.
 */
function PlaceRow({
  icon,
  name,
  line,
  onOpen,
  openLabel,
  home,
}: {
  /** The household's own house: a sage tile on desktop (hm-36). */
  home?: boolean;
  icon: ReactNode;
  name: string;
  line?: string;
  onOpen?: () => void;
  openLabel?: string;
}) {
  const body = (
    <>
      <span
        aria-hidden
        className={cn(
          "grid size-9 shrink-0 place-items-center rounded-field bg-grey-chip text-muted-ink lg:size-10 lg:rounded-[10px] [&>svg]:size-4",
          home && "lg:bg-sage-tint lg:text-header-green",
        )}
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="block truncate text-card-title font-bold text-foreground">{name}</span>
        {line ? <span className="break-words text-body text-muted-ink">{line}</span> : null}
      </span>
    </>
  );
  if (!onOpen)
    return (
      <li className="flex min-h-14 items-center gap-3 px-3 py-2 lg:min-h-16 lg:px-0">{body}</li>
    );
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-label={openLabel}
        className="flex min-h-14 w-full cursor-pointer items-center gap-3 px-3 py-2 text-left lg:min-h-16 lg:px-0 transition-colors duration-200 hover:bg-background active:bg-grey-chip motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green"
      >
        {body}
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-ink" />
      </button>
    </li>
  );
}

/**
 * Where trips go, besides the family's houses: School, Office, Lola's. A
 * task's trip picks from these and the houses. Removing one keeps the trips
 * that went there, without that end. Drawn as one card of rows (hm-36): the
 * household's own house first with a house icon, the family's other houses
 * the same, then saved places with a pin.
 */
export function PlacesSection({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  const { sharing, session } = useAppStores();
  const [draft, setDraft] = useState<string | null>(null);
  const [draftDetail, setDraftDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<SavedPlace | null>(null);
  if (!sharing.available) return null;

  const own = sharing.family.find((h) => h.id === session.householdId);
  const houses = sharing.family.filter((h) => h.id !== session.householdId);

  const add = async () => {
    if (!draft?.trim() || busy) return;
    setBusy(true);
    try {
      await sharing.createPlace(draft, sharing.placeDetailAvailable ? draftDetail : undefined);
      setDraft(null);
      setDraftDetail("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("sharing.couldntAddPlace"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionShell
      title={t("sharing.places")}
      sub={t("sharing.placesIntro")}
      headingClassName="pt-4"
    >
      <SectionBody className="px-0 py-0">
        <ul className="divide-y divide-neutral-tint">
          {own && <PlaceRow home icon={<Home />} name={own.name} line={t("sharing.yourHouse")} />}
          {houses.map((h) => (
            <PlaceRow key={h.id} icon={<Home />} name={h.name} line={t("sharing.yourOtherHouse")} />
          ))}
          {sharing.places.map((p) => (
            <PlaceRow
              key={p.id}
              icon={<MapPin />}
              name={p.name}
              line={p.detail ?? undefined}
              onOpen={canEdit ? () => setEditing(p) : undefined}
              openLabel={canEdit ? t("sharing.editItem", { name: p.name }) : undefined}
            />
          ))}
          {!own && houses.length === 0 && sharing.places.length === 0 && (
            <li className="px-3 py-3 text-body text-muted-ink lg:px-0">
              {t("sharing.noSavedPlacesYet")}
            </li>
          )}
          {canEdit && (
            <li>
              {draft === null ? (
                <button
                  type="button"
                  onClick={() => {
                    setDraft("");
                    setDraftDetail("");
                  }}
                  className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-b-card px-3 text-left text-item font-bold text-header-green transition-colors duration-200 hover:bg-background motion-reduce:transition-none lg:rounded-field lg:px-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green"
                >
                  <span aria-hidden className="grid size-9 place-items-center">
                    <Plus className="size-4" />
                  </span>
                  {t("sharing.newPlace")}
                </button>
              ) : (
                <div className="flex flex-col gap-2 px-3 py-2 lg:px-0">
                  <div className="flex items-center gap-2">
                    <Input
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(clip(e.target.value, PLACE_NAME_LIMIT))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void add();
                        if (e.key === "Escape") setDraft(null);
                      }}
                      placeholder={t("sharing.eGSchoolOfficeLola")}
                      aria-label={t("sharing.newPlaceSName")}
                      className="min-w-0 flex-1"
                    />
                    <Button
                      type="button"
                      onClick={add}
                      disabled={!draft.trim() || busy}
                      className="shrink-0"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                      ) : (
                        t("sharing.add")
                      )}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setDraft(null)}
                      className="shrink-0"
                    >
                      {t("sharing.cancel")}
                    </Button>
                  </div>
                  {sharing.placeDetailAvailable && (
                    <Input
                      value={draftDetail}
                      onChange={(e) => setDraftDetail(clip(e.target.value, PLACE_DETAIL_LIMIT))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void add();
                        if (e.key === "Escape") setDraft(null);
                      }}
                      placeholder={t("sharing.placeDetailPlaceholder")}
                      aria-label={t("sharing.placeDetail")}
                      className="min-w-0"
                    />
                  )}
                </div>
              )}
            </li>
          )}
        </ul>
      </SectionBody>
      {editing && (
        <PlaceEditDialog
          key={editing.id}
          place={editing}
          detailAvailable={sharing.placeDetailAvailable}
          onSave={(name, detail) => sharing.updatePlace(editing.id, name, detail)}
          onRemove={() => sharing.deletePlace(editing.id)}
          onClose={() => setEditing(null)}
        />
      )}
    </SectionShell>
  );
}
