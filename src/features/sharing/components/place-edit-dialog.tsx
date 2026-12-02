import { Loader2 } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/locale-context";

import type { SavedPlace } from "../sharing.types";
import { clip, PLACE_DETAIL_LIMIT, PLACE_NAME_LIMIT } from "../sharing.utils";

/**
 * The small edit sheet for a saved place (hm-36): name, detail (when the
 * database has the column), Save, and Remove with its confirm inside. A
 * failed save stays open and says why; a second tap while saving is ignored.
 */
export function PlaceEditDialog({
  place,
  detailAvailable,
  onSave,
  onRemove,
  onClose,
}: {
  place: SavedPlace;
  detailAvailable: boolean;
  /** `detail` is undefined when the field isn't offered. Rejects with a readable message. */
  onSave: (name: string, detail: string | undefined) => Promise<unknown>;
  onRemove: () => Promise<unknown>;
  onClose: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(place.name);
  const [detail, setDetail] = useState(place.detail ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const inFlight = useRef(false);

  const run = async (work: () => Promise<unknown>, fallback: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
      onClose();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : fallback);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const save = () => {
    if (!name.trim()) return;
    void run(() => onSave(name, detailAvailable ? detail : undefined), t("sharing.errSavePlace"));
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("sharing.editPlace")}</DialogTitle>
          <DialogDescription className="sr-only">{t("sharing.editPlaceHelp")}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
          className="flex flex-col gap-3"
        >
          <label className="flex flex-col gap-1 text-small font-semibold text-muted-ink">
            {t("sharing.placeName")}
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(clip(e.target.value, PLACE_NAME_LIMIT))}
              aria-invalid={!name.trim() ? true : undefined}
              className="text-item font-normal text-foreground"
            />
          </label>
          {detailAvailable && (
            <label className="flex flex-col gap-1 text-small font-semibold text-muted-ink">
              {t("sharing.placeDetail")}
              <Input
                value={detail}
                onChange={(e) => setDetail(clip(e.target.value, PLACE_DETAIL_LIMIT))}
                placeholder={t("sharing.placeDetailPlaceholder")}
                className="text-item font-normal text-foreground"
              />
              <span className="text-small font-normal tabular-nums text-muted-ink">
                {[...detail].length}/{PLACE_DETAIL_LIMIT}
              </span>
            </label>
          )}
          {error && (
            <p role="alert" className="text-small font-semibold text-destructive">
              {error}
            </p>
          )}
          <DialogFooter className="gap-2">
            <Button type="submit" disabled={busy || !name.trim()} className="min-h-11">
              {busy ? (
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
              ) : null}
              {t("sharing.save")}
            </Button>
          </DialogFooter>
        </form>

        <div className="border-t border-neutral-tint pt-3">
          {confirming ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <span className="min-w-0 flex-1 break-words text-body text-muted-ink">
                {t("sharing.removePlaceConfirm", { name: place.name })}
              </span>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="min-h-11"
                disabled={busy}
                onClick={() => void run(onRemove, t("common.couldntRemoveIt"))}
              >
                {t("sharing.remove")}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                {t("sharing.keep")}
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-11 text-rose-ink hover:bg-rose-chip"
              aria-label={t("sharing.removeItem", { name: place.name })}
              disabled={busy}
              onClick={() => setConfirming(true)}
            >
              {t("sharing.remove")}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
