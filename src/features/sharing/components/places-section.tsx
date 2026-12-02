import { Home, Loader2, MapPin, Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { SectionHeading } from "@/features/people/components/people-ui";
import { useT } from "@/lib/i18n/locale-context";

/** One drawn row (hm-36): a grey rounded square with an icon, the name Bold, a muted line. */
function PlaceRow({
  icon,
  name,
  line,
  action,
}: {
  icon: ReactNode;
  name: string;
  line?: string;
  action?: ReactNode;
}) {
  return (
    <li className="flex min-h-14 items-center gap-3 px-3 py-2">
      <span
        aria-hidden
        className="grid size-9 shrink-0 place-items-center rounded-field bg-grey-chip text-muted-ink [&>svg]:size-4"
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="block truncate text-card-title font-bold text-foreground">{name}</span>
        {line ? <span className="text-body text-muted-ink">{line}</span> : null}
      </span>
      {action}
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
  const [busy, setBusy] = useState(false);
  if (!sharing.available) return null;

  const own = sharing.family.find((h) => h.id === session.householdId);
  const houses = sharing.family.filter((h) => h.id !== session.householdId);

  const add = async () => {
    if (!draft?.trim()) return;
    setBusy(true);
    try {
      await sharing.createPlace(draft);
      setDraft(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("sharing.couldntAddPlace"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <SectionHeading title={t("sharing.places")} sub={t("sharing.placesIntro")} className="pt-4" />

      <Card className="px-0 py-0">
        <ul className="divide-y divide-neutral-tint">
          {own && <PlaceRow icon={<Home />} name={own.name} line={t("sharing.yourHouse")} />}
          {houses.map((h) => (
            <PlaceRow key={h.id} icon={<Home />} name={h.name} line={t("sharing.yourOtherHouse")} />
          ))}
          {sharing.places.map((p) => (
            <PlaceRow
              key={p.id}
              icon={<MapPin />}
              name={p.name}
              action={
                canEdit ? (
                  <button
                    type="button"
                    aria-label={t("sharing.removeItem", { name: p.name })}
                    onClick={() =>
                      sharing
                        .deletePlace(p.id)
                        .catch((err) =>
                          toast.error(
                            err instanceof Error ? err.message : t("common.couldntRemoveIt"),
                          ),
                        )
                    }
                    className="grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted-ink transition-[color,background-color,transform] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-grey-chip hover:text-foreground active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                ) : null
              }
            />
          ))}
          {!own && houses.length === 0 && sharing.places.length === 0 && (
            <li className="px-3 py-3 text-body text-muted-ink">{t("sharing.noSavedPlacesYet")}</li>
          )}
          {canEdit && (
            <li>
              {draft === null ? (
                <button
                  type="button"
                  onClick={() => setDraft("")}
                  className="flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-b-card px-3 text-left text-item font-bold text-header-green transition-colors duration-200 hover:bg-background motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-header-green"
                >
                  <span aria-hidden className="grid size-9 place-items-center">
                    <Plus className="size-4" />
                  </span>
                  {t("sharing.newPlace")}
                </button>
              ) : (
                <div className="flex items-center gap-2 px-3 py-2">
                  <Input
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void add();
                      if (e.key === "Escape") setDraft(null);
                    }}
                    maxLength={40}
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
              )}
            </li>
          )}
        </ul>
      </Card>
    </div>
  );
}
