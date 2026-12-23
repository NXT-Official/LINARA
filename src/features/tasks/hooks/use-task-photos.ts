import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useT } from "@/lib/i18n/locale-context";
import { shrinkPhoto } from "@/lib/shrink-photo";

import {
  addTaskPhotoFn,
  deleteTaskPhotoFn,
  getTaskPhotoRuleFn,
  listTaskPhotosFn,
  type TaskPhoto,
} from "../task-photos.actions";
import { canAddPhoto, DEFAULT_PHOTO_RULE, type PhotoRule } from "../task-photos.logic";

/** While the dialog is open, look for new or removed photos this often. */
export const TASK_PHOTOS_POLL_MS = 30_000;

export type TaskPhotos = {
  /** null until the first answer. */
  photos: TaskPhoto[] | null;
  /** What the plan allows; null until the first answer. */
  rule: PhotoRule | null;
  /** Why the last load failed (the photos already on screen stay); null when it worked. */
  loadError: string | null;
  uploading: boolean;
  deletingId: string | null;
  /** Photos people added (the completion photo is not counted). */
  addedCount: number;
  canAdd: boolean;
  add: (file: File | undefined) => Promise<void>;
  remove: (id: string) => Promise<boolean>;
  reload: () => Promise<void>;
};

/**
 * One task's photos for an open dialog: loaded when it opens, checked again
 * every 30 seconds, refreshed after an add or a delete.
 *
 * An answer is used only if it is the newest asked for AND nothing was added
 * or deleted since it was asked: a list that left the server before a delete
 * and arrives after it must not bring the photo back. Nothing is set after
 * the dialog closed, whatever is still in flight.
 */
export function useTaskPhotos({
  token,
  ticketId,
  online,
}: {
  token: string;
  ticketId: string;
  online: boolean;
}): TaskPhotos {
  const t = useT();
  const tRef = useRef(t);
  tRef.current = t;

  const [photos, setPhotos] = useState<TaskPhoto[] | null>(null);
  const [rule, setRule] = useState<PhotoRule | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const mounted = useRef(false);
  const asked = useRef(0);
  const applied = useRef(0);
  /** Bumped when a write starts and when it ends: an older answer is stale. */
  const epoch = useRef(0);
  /** Writes in flight: an answer that arrives meanwhile may predate them. */
  const writing = useRef(0);
  const uploadingNow = useRef(false);
  const deletingNow = useRef<string | null>(null);
  const photosRef = useRef<TaskPhoto[] | null>(null);

  const addedCount = (photos ?? []).filter((p) => p.source === "added").length;
  photosRef.current = photos;
  const ruleRef = useRef<PhotoRule | null>(null);
  ruleRef.current = rule;
  const ruleAsked = useRef(0);

  // Asked with every look at the photos, so a plan bought (or run out) while
  // the dialog is open shows. The newest answer wins; a failed one changes nothing.
  const loadRule = useCallback(async () => {
    const mine = ++ruleAsked.current;
    let next: PhotoRule | null = null;
    try {
      next = await getTaskPhotoRuleFn({ data: { token, ticketId } });
    } catch (err) {
      console.error("[useTaskPhotos] Failed to load the plan's photo rule:", err);
    }
    if (!mounted.current || mine !== ruleAsked.current) return;
    setRule((prev) => next ?? prev ?? DEFAULT_PHOTO_RULE);
  }, [token, ticketId]);

  const load = useCallback(async () => {
    void loadRule();
    const mine = ++asked.current;
    const startedAt = epoch.current;
    try {
      const rows = await listTaskPhotosFn({ data: { token, ticketId } });
      if (!mounted.current || mine < applied.current) return;
      if (startedAt !== epoch.current || writing.current > 0) return;
      applied.current = mine;
      setPhotos(rows);
      setLoadError(null);
    } catch (err) {
      console.error("[useTaskPhotos] Failed to load photos:", err);
      if (!mounted.current || mine < applied.current) return;
      if (startedAt !== epoch.current || writing.current > 0) return;
      setLoadError(
        err instanceof Error && err.message ? err.message : tRef.current("tasks.photosLoadFailed"),
      );
    }
  }, [token, ticketId, loadRule]);

  useEffect(() => {
    mounted.current = true;
    void load();
    const timer = window.setInterval(() => {
      // Nobody is looking, or there is no way to ask: wait for the next one.
      if (document.visibilityState === "hidden" || !online) return;
      void load();
    }, TASK_PHOTOS_POLL_MS);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, [load, online]);

  const beginWrite = () => {
    writing.current += 1;
    epoch.current += 1;
  };
  const endWrite = () => {
    writing.current -= 1;
    epoch.current += 1;
  };

  const canAdd = canAddPhoto(addedCount, online, uploading, rule?.perTask ?? 0);

  const add = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      // One at a time, and never past the limit or offline, whatever the screen
      // allowed a moment ago: a double tap or a stale button sends nothing.
      const added = (photosRef.current ?? []).filter((p) => p.source === "added").length;
      const max = ruleRef.current?.perTask ?? 0;
      if (uploadingNow.current || !canAddPhoto(added, online, false, max)) return;
      uploadingNow.current = true;
      beginWrite();
      setUploading(true);
      try {
        let shrunk: Awaited<ReturnType<typeof shrinkPhoto>>;
        try {
          shrunk = await shrinkPhoto(file);
        } catch (err) {
          console.error("[useTaskPhotos] Couldn't read the photo:", err);
          throw new Error(tRef.current("common.errors.readPhoto"));
        }
        await addTaskPhotoFn({
          data: { token, ticketId, photo: shrunk.photo, thumb: shrunk.thumb },
        });
        toast.success(tRef.current("tasks.photoAddedToast"));
      } catch (err) {
        console.error("[useTaskPhotos] Failed to add the photo:", err);
        toast.error(
          err instanceof Error && err.message ? err.message : tRef.current("tasks.couldntAddPhoto"),
        );
      } finally {
        uploadingNow.current = false;
        endWrite();
        if (mounted.current) setUploading(false);
      }
      // Win or lose, look again: a failed add may still have been stored.
      if (mounted.current) await load();
    },
    [token, ticketId, online, load],
  );

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      if (deletingNow.current) return false;
      deletingNow.current = id;
      beginWrite();
      if (mounted.current) setDeletingId(id);
      let ok = false;
      try {
        await deleteTaskPhotoFn({ data: { token, id } });
        ok = true;
        if (mounted.current) setPhotos((prev) => (prev ?? []).filter((p) => p.id !== id));
        toast.success(tRef.current("tasks.photoDeletedToast"));
      } catch (err) {
        console.error("[useTaskPhotos] Failed to delete the photo:", err);
        toast.error(
          err instanceof Error && err.message
            ? err.message
            : tRef.current("tasks.couldntDeletePhoto"),
        );
      } finally {
        deletingNow.current = null;
        endWrite();
        if (mounted.current) setDeletingId(null);
      }
      if (mounted.current) await load();
      return ok;
    },
    [token, load],
  );

  return {
    photos,
    rule,
    loadError,
    uploading,
    deletingId,
    addedCount,
    canAdd,
    add,
    remove,
    reload: load,
  };
}
