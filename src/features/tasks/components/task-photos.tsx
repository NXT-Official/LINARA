import { Camera, Loader2, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Modal } from "@/components/shared/modal";
import { SavePhotoButton } from "@/components/shared/save-photo-button";
import { SkeletonRegion } from "@/components/shared/skeletons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";

import { useTaskPhotos } from "../hooks/use-task-photos";
import type { TaskPhoto } from "../task-photos.actions";
import { countdownKey, daysLeft, DEFAULT_PHOTO_RULE, keptDays } from "../task-photos.logic";
import { PhotosPlanNote } from "./photos-plan-note";

const FOCUS_RING =
  "outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";
// Colour and press only (transform, opacity), 200ms, the app's own easing.
const EASE =
  "transition-[color,background-color,border-color,transform,opacity] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none";

/**
 * A task's photos in its dialog, at every status: the manager's own, the
 * member's and the one the task was finished with, each deleted on its own date
 * (documentation/specs/task-photos-contract.md). Add (camera or gallery on a
 * phone), open one full size, save it, delete it. How many fit is the plan's
 * rule; on a plan with no photos a note takes the add tile's place, and photos
 * already there can still be opened, saved and deleted.
 */
export function TaskPhotos({
  token,
  ticketId,
  title,
  online,
  myUserId,
  canDeleteAny,
}: {
  token: string;
  ticketId: string;
  /** The task's title, for the saved file's name. */
  title: string;
  online: boolean;
  myUserId: string | null;
  /** A main or co-manager may delete anyone's photo; others only their own. */
  canDeleteAny: boolean;
}) {
  const t = useT();
  const store = useTaskPhotos({ token, ticketId, online });
  const { photos, loadError, uploading, addedCount, canAdd } = store;
  const loading = store.rule === null || (photos === null && !loadError);
  const { perTask, keepDays } = store.rule ?? DEFAULT_PHOTO_RULE;
  const locked = store.rule !== null && perTask === 0;

  const fileInput = useRef<HTMLInputElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const tiles = useRef(new Map<string, HTMLButtonElement>());
  const [openId, setOpenId] = useState<string | null>(null);
  const lastOpened = useRef<string | null>(null);

  const open = photos?.find((p) => p.id === openId) ?? null;
  // The open photo went away (deleted, or purged under her): close the viewer.
  useEffect(() => {
    if (openId && photos && !open) setOpenId(null);
  }, [openId, photos, open]);

  // Back on the tile it was opened from (or the add button if that is gone).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (openId) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    const tile = lastOpened.current ? tiles.current.get(lastOpened.current) : undefined;
    (tile ?? addButton.current)?.focus({ preventScroll: true });
  }, [openId]);

  const hint =
    locked || loading
      ? null
      : !online
        ? t("tasks.photosOffline")
        : addedCount >= perTask
          ? t("tasks.photosLimitReached", { max: perTask })
          : null;
  const hintId = `task-photos-hint-${ticketId}`;
  const now = Date.now();

  const caption = (p: TaskPhoto) => {
    if (p.source === "completion") return t("tasks.photoFromFinishing");
    return p.uploaderName
      ? t("tasks.photoAddedBy", { name: p.uploaderName })
      : t("tasks.photoAddedBySomeone");
  };
  const countdown = (p: TaskPhoto) => {
    const days = daysLeft(p.createdAt, now, p.expiresAt);
    return t(countdownKey(days), { days });
  };
  const canDelete = (p: TaskPhoto) => canDeleteAny || (!!myUserId && p.uploadedBy === myUserId);

  return (
    <section aria-label={t("tasks.photosTitle")}>
      <div className="flex items-baseline justify-between gap-2">
        <h4 className="text-body font-semibold text-foreground">{t("tasks.photosTitle")}</h4>
        {!locked && !loading && (
          <span className="text-small text-muted-ink">
            {t("tasks.photosCount", { added: addedCount, max: perTask })}
          </span>
        )}
      </div>
      {locked ? (
        <PhotosPlanNote />
      ) : loading ? null : (
        <p className="mt-0.5 text-small text-muted-ink">
          {t("tasks.photosKeptLine", { days: keepDays })}
        </p>
      )}

      {loadError && (
        <AlertStrip tone="rose" className="mt-2">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0">{loadError}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void store.reload()}>
              {t("common.tryAgain")}
            </Button>
          </span>
        </AlertStrip>
      )}

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid="task-photo-input"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          void store.add(file);
        }}
      />

      {loading ? (
        <SkeletonRegion
          label={t("common.loadingScreen")}
          className="mt-2 grid grid-cols-2 gap-x-2 gap-y-3"
        >
          <Skeleton className="aspect-[4/3] w-full rounded-field" />
          <Skeleton className="aspect-[4/3] w-full rounded-field" />
        </SkeletonRegion>
      ) : (
        <ul className="mt-2 grid grid-cols-2 gap-x-2 gap-y-3">
          {!locked && (
            <li>
              <button
                ref={addButton}
                type="button"
                disabled={!canAdd}
                aria-describedby={hint ? hintId : undefined}
                onClick={() => fileInput.current?.click()}
                className={cn(
                  "flex aspect-[4/3] w-full flex-col items-center justify-center gap-1 rounded-field border-[1.5px] border-dashed border-neutral-tint bg-card text-item font-semibold text-header-green hover:border-header-green/40 hover:bg-grey-chip disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-5",
                  FOCUS_RING,
                  EASE,
                )}
              >
                <Camera aria-hidden />
                {t("tasks.addPhoto")}
              </button>
            </li>
          )}
          {uploading && (
            <li>
              <div
                role="status"
                aria-label={t("tasks.photoUploading")}
                className="relative aspect-[4/3] w-full overflow-hidden rounded-field"
              >
                <Skeleton className="size-full rounded-field" />
                <span className="absolute inset-0 flex items-center justify-center text-header-green">
                  <Loader2 aria-hidden className="size-5 animate-spin motion-reduce:animate-none" />
                </span>
              </div>
              <p className="mt-1 text-small text-muted-ink">{t("tasks.addingPhoto")}</p>
            </li>
          )}
          {(photos ?? []).map((p, i) => (
            <li key={p.id} className="min-w-0">
              <button
                type="button"
                ref={(el) => {
                  if (el) tiles.current.set(p.id, el);
                  else tiles.current.delete(p.id);
                }}
                aria-label={t("tasks.openPhotoNumber", { n: i + 1 })}
                onClick={() => {
                  lastOpened.current = p.id;
                  setOpenId(p.id);
                }}
                className={cn(
                  "block aspect-[4/3] w-full overflow-hidden rounded-field bg-grey-chip hover:opacity-90",
                  FOCUS_RING,
                  EASE,
                )}
              >
                <img
                  src={p.thumbUrl ?? p.url}
                  alt=""
                  loading="lazy"
                  className="size-full object-cover"
                />
              </button>
              <p className="mt-1 break-words text-small font-semibold text-foreground">
                {caption(p)}
              </p>
              <p className="break-words text-small text-muted-ink">{countdown(p)}</p>
            </li>
          ))}
        </ul>
      )}

      {hint && (
        <p id={hintId} className="mt-2 text-small text-muted-ink">
          {hint}
        </p>
      )}
      {!loading && !locked && photos?.length === 0 && !uploading && (
        <p className="mt-2 text-body text-muted-ink">{t("tasks.noPhotosYet")}</p>
      )}

      {open && (
        <PhotoViewer
          photo={open}
          title={title}
          caption={caption(open)}
          countdown={countdown(open)}
          canDelete={canDelete(open)}
          deleting={store.deletingId === open.id}
          onClose={() => setOpenId(null)}
          onDelete={async () => {
            if (await store.remove(open.id)) setOpenId(null);
          }}
        />
      )}
    </section>
  );
}

/**
 * The photo full size, over the dialog. Escape closes only this (not the task
 * dialog under it), Tab stays inside, and closing hands focus back to the tile.
 */
function PhotoViewer({
  photo,
  title,
  caption,
  countdown,
  canDelete,
  deleting,
  onClose,
  onDelete,
}: {
  photo: TaskPhoto;
  title: string;
  caption: string;
  countdown: string;
  canDelete: boolean;
  deleting: boolean;
  onClose: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const frame = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Captured on the window, ahead of the dialog under this one.
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const panel = frame.current?.closest<HTMLElement>('[role="dialog"]');
      if (!panel) return;
      const items = Array.from(
        panel.querySelectorAll<HTMLElement>("button:not(:disabled), a[href]"),
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel || !panel.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <Modal onClose={onClose} bare closeOnBackdrop>
      <figure ref={frame} className="flex flex-col items-center gap-2">
        <h3 className="sr-only">{t("tasks.photoAlt")}</h3>
        <img
          src={photo.url}
          alt={t("tasks.photoAlt")}
          className="max-h-[70dvh] max-w-full rounded-card object-contain shadow-lift"
        />
        <figcaption className="flex w-full flex-col gap-2 rounded-card bg-card px-3 py-2 text-small text-muted-ink shadow-lift">
          <span>
            <span className="block font-semibold text-foreground">{caption}</span>
            <span className="block">{countdown}</span>
          </span>
          {confirming ? (
            <span className="flex flex-wrap items-center gap-2 text-body text-foreground">
              {t("tasks.photoDeleteConfirm")}
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={deleting}
                aria-busy={deleting}
                onClick={onDelete}
              >
                {deleting && (
                  <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" />
                )}
                {t("tasks.photoDeleteYes")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={deleting}
                onClick={() => setConfirming(false)}
              >
                {t("tasks.photoKeep")}
              </Button>
            </span>
          ) : (
            <span className="flex flex-wrap items-center gap-2">
              <SavePhotoButton
                photoUrl={photo.url}
                kind="task"
                when={photo.createdAt}
                label={title}
                days={keptDays(photo.createdAt, photo.expiresAt)}
              />
              {canDelete && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-11 text-rose-ink"
                  onClick={() => setConfirming(true)}
                >
                  <Trash2 aria-hidden />
                  {t("tasks.deletePhoto")}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-11"
                onClick={onClose}
              >
                <X aria-hidden />
                {t("tasks.closePhoto")}
              </Button>
            </span>
          )}
        </figcaption>
      </figure>
    </Modal>
  );
}
