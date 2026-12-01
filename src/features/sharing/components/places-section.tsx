import { Loader2, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { HelpTip } from "@/components/shared/help-tip";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * Where trips go, besides the family's houses: School, Office, Lola's. A
 * task's trip picks from these and the houses. Removing one keeps the trips
 * that went there, without that end.
 */
export function PlacesSection({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  const { sharing, session } = useAppStores();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!sharing.available) return null;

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
    <Card>
      <CardTitle className="flex min-w-0 items-center gap-2">
        <h2 className="min-w-0 truncate">{t("sharing.places")}</h2>
        <HelpTip
          title={t("sharing.aboutPlaces")}
          body={t("sharing.whereATripCanStart")}
          label={t("sharing.aboutPlaces")}
        />
      </CardTitle>

      {houses.length > 0 && (
        <p className="mt-2 text-small text-muted-ink">
          {richText(t("sharing.yourOtherHouses"), {
            houses: (
              <span className="font-semibold text-foreground">
                {houses.map((h) => h.name).join(", ")}
              </span>
            ),
          })}
        </p>
      )}

      {sharing.places.length === 0 ? (
        <p className="mt-2 text-body text-muted-ink">{t("sharing.noSavedPlacesYet")}</p>
      ) : (
        <ul className="mt-1 divide-y divide-neutral-tint">
          {sharing.places.map((p) => (
            <li key={p.id} className="flex min-h-11 items-center gap-2 py-1">
              <span className="min-w-0 flex-1 truncate text-item font-semibold text-foreground">
                {p.name}
              </span>
              {canEdit && (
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
              )}
            </li>
          ))}
        </ul>
      )}

      {canEdit &&
        (draft === null ? (
          <Button type="button" variant="outline" className="mt-3" onClick={() => setDraft("")}>
            <Plus aria-hidden /> {t("sharing.newPlace")}
          </Button>
        ) : (
          <div className="mt-3 flex items-center gap-2">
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
        ))}
    </Card>
  );
}
