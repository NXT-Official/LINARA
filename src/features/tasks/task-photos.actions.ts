import { currentT } from "@/lib/i18n/current-t";
import { createServerFn } from "@tanstack/react-start";

import { createAuthedClient } from "@/lib/supabase";
import { assertChanged, requireShownHousehold } from "@/lib/household-scope.server";
import {
  evidenceThumbPath,
  HOUSEHOLD_EVIDENCE_BUCKET,
  signEvidencePhotos,
} from "@/lib/evidence-photo";
import { R } from "@/lib/input-rules";
import { input } from "@/lib/input-validation";
import { jpegBytes } from "@/lib/jpeg-bytes.server";
import { safeMessage } from "@/lib/server-errors.server";

import { DEFAULT_PHOTO_RULE, photoRefusal, photoRule, type PhotoRule } from "./task-photos.logic";

// --------------------------------------------------------------------------
// Photos on a task (documentation/specs/task-photos-contract.md,
// supabase/add-task-photos.sql; how many and how long is the plan's rule,
// supabase/add-plan-photos-and-limits.sql). Everything here runs as the signed-in person
// (their own Supabase client), so the table's and the bucket's row-level
// security decide who may read, add and delete; the checks below only turn a
// refusal into a clear message and keep the path ours.
// --------------------------------------------------------------------------

export interface TaskPhoto {
  id: string;
  ticketId: string;
  createdAt: string;
  /** When it is deleted; null before add-plan-photos-and-limits.sql (7 days then). */
  expiresAt?: string | null;
  /** "completion" mirrors the photo the member finished the task with. */
  source: "added" | "completion";
  uploadedBy: string | null;
  uploaderName: string | null;
  /** Signed for 15 minutes; the full photo. */
  url: string;
  /** Signed; null for a photo from before thumbnails existed (show `url`). */
  thumbUrl: string | null;
}

interface TaskPhotoRow {
  id: string;
  ticket_id: string;
  storage_path: string;
  uploaded_by: string | null;
  uploader_name: string | null;
  source: string | null;
  created_at: string;
  expires_at?: string | null;
}

const MANAGER_ROLES = ["primary_manager", "co_manager", "remote_admin"];

/** The photos of one task, newest first, each with fresh signed links. */
export const listTaskPhotosFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; ticketId: string }>({
      token: R.token,
      ticketId: R.id,
    }),
  )
  .handler(async ({ data }): Promise<TaskPhoto[]> => {
    const authedClient = createAuthedClient(data.token);
    const { data: rows, error } = await authedClient
      .from("ticket_photos")
      // Everything: expires_at is only there after add-plan-photos-and-limits.sql.
      .select("*")
      .eq("ticket_id", data.ticketId)
      .order("created_at", { ascending: false });
    if (error) {
      // supabase/add-task-photos.sql is not applied yet: no photos, no error.
      if (photoRefusal(error) === "missing") return [];
      throw new Error(safeMessage(error.message, "listTaskPhotosFn"));
    }

    const list = (rows ?? []) as TaskPhotoRow[];
    const signed = await signEvidencePhotos(
      authedClient,
      list.map((r) => r.storage_path),
    );
    // Rows but not one link: storage failed (signEvidencePhotos logged why).
    // Saying "no photos" would be a lie; the purge deletes a row with its file.
    if (list.length > 0 && signed.size === 0) {
      throw new Error(currentT()("tasks.photosLoadFailed"));
    }
    const photos: TaskPhoto[] = [];
    // A photo that does not sign is gone (the nightly purge, or deleted
    // elsewhere): it shows as no photo, never as a broken image.
    for (const r of list) {
      const link = signed.get(r.storage_path);
      if (!link) continue;
      photos.push({
        id: r.id,
        ticketId: r.ticket_id,
        createdAt: r.created_at,
        expiresAt: r.expires_at ?? null,
        source: r.source === "completion" ? "completion" : "added",
        uploadedBy: r.uploaded_by,
        uploaderName: r.uploader_name,
        url: link.url,
        thumbUrl: link.thumbUrl,
      });
    }
    return photos;
  });

/** What this task's household may add and how long it is kept, by its owner's plan. */
export const getTaskPhotoRuleFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; ticketId: string }>({
      token: R.token,
      ticketId: R.id,
    }),
  )
  .handler(async ({ data }): Promise<PhotoRule> => {
    const { data: rule, error } = await createAuthedClient(data.token).rpc("ticket_photo_rule", {
      p_ticket_id: data.ticketId,
    });
    // Not applied yet, or a hiccup: the old rule on screen. The database still decides.
    if (error) console.warn("[getTaskPhotoRuleFn] No photo rule:", error.message);
    return photoRule(rule) ?? DEFAULT_PHOTO_RULE;
  });

/**
 * Adds one photo (already shrunk by the browser, like a receipt) to a task.
 * The storage path is built here from the task row read under row-level
 * security, never from anything the browser sends: "<task's household>/
 * tickets/<ticket id>-<ms>-<random>.jpg", plus its .thumb.jpg. The row names
 * only the ticket and the path; who uploaded it and when are stamped by the
 * database. A failed insert (the plan's limit, a refused path, no access)
 * removes what was uploaded, so no file is left without a row.
 */
export const addTaskPhotoFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; ticketId: string; photo: string; thumb: string }>({
      token: R.token,
      ticketId: R.id,
      photo: R.photo,
      thumb: R.photo,
    }),
  )
  .handler(async ({ data, context }): Promise<{ path: string }> => {
    const photo = jpegBytes(data.photo);

    const authedClient = createAuthedClient(data.token);
    const scope = await requireShownHousehold(authedClient, context);
    if (!MANAGER_ROLES.includes(scope.userType)) {
      throw new Error(currentT()("tasks.errPhotoManagersOnly"));
    }

    const { data: ticket } = await authedClient
      .from("tickets")
      .select("id, household_id")
      .eq("id", data.ticketId)
      .maybeSingle();
    const home = (ticket?.household_id as string | null | undefined)?.toLowerCase();
    // Not there, not visible to her, or another household's than the one on
    // screen: all the same answer, and nothing is uploaded.
    if (!ticket || !home || home !== scope.householdId.toLowerCase()) {
      throw new Error(currentT()("tasks.errPhotoTaskNotFound"));
    }

    const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
    const path = `${home}/tickets/${data.ticketId}-${Date.now()}-${suffix}.jpg`;
    const bucket = authedClient.storage.from(HOUSEHOLD_EVIDENCE_BUCKET);

    const { error: uploadError } = await bucket.upload(path, photo, { contentType: "image/jpeg" });
    if (uploadError) {
      throw new Error(
        currentT()("tasks.errPhotoUpload", {
          reason: safeMessage(uploadError.message, "addTaskPhotoFn"),
        }),
      );
    }

    try {
      const { error } = await bucket.upload(evidenceThumbPath(path), jpegBytes(data.thumb), {
        contentType: "image/jpeg",
      });
      if (error) console.warn("[addTaskPhotoFn] Thumbnail upload failed:", error.message);
    } catch (err) {
      console.warn("[addTaskPhotoFn] Thumbnail failed:", (err as Error).message);
    }

    const { error: insertError } = await authedClient
      .from("ticket_photos")
      .insert({ ticket_id: data.ticketId, storage_path: path });
    if (insertError) {
      // Don't leave files no row points at; the purge would only get them
      // when it next looks, and a failed cleanup must not hide the real error.
      try {
        await bucket.remove([path, evidenceThumbPath(path)]);
      } catch (err) {
        console.warn("[addTaskPhotoFn] Cleanup failed:", (err as Error).message);
      }
      const why = photoRefusal(insertError);
      if (why === "plan") throw new Error(currentT()("tasks.errPhotoPlan"));
      if (why === "limit") {
        // The plan's number; without one, the database is on the old fixed 5.
        const max = Number(insertError.details) || DEFAULT_PHOTO_RULE.perTask;
        throw new Error(currentT()("tasks.errPhotoLimit", { max }));
      }
      if (why === "path") throw new Error(currentT()("tasks.errPhotoPath"));
      if (why === "missing") throw new Error(currentT()("tasks.errPhotosNotReady"));
      throw new Error(safeMessage(insertError.message, "addTaskPhotoFn"));
    }
    return { path };
  });

/**
 * Deletes one photo: the row first, under row-level security (the person who
 * added it, or a main or co-manager), then the two files, best effort (the
 * nightly purge is the backstop). A photo she may not delete changes no row
 * and says so.
 */
export const deleteTaskPhotoFn = createServerFn({ method: "POST" })
  .validator(
    input<{ token: string; id: string }>({
      token: R.token,
      id: R.id,
    }),
  )
  .handler(async ({ data, context }): Promise<{ id: string }> => {
    const authedClient = createAuthedClient(data.token);
    const scope = await requireShownHousehold(authedClient, context);
    if (!MANAGER_ROLES.includes(scope.userType)) {
      throw new Error(currentT()("tasks.errPhotoManagersOnly"));
    }

    const { data: rows, error } = await authedClient
      .from("ticket_photos")
      .delete()
      .eq("id", data.id)
      .select("storage_path");
    if (error) {
      if (photoRefusal(error) === "missing") throw new Error(currentT()("tasks.errPhotosNotReady"));
      throw new Error(safeMessage(error.message, "deleteTaskPhotoFn"));
    }
    assertChanged(rows, currentT()("tasks.errPhotoCantDelete"));

    const path = (rows as { storage_path?: string }[])[0]?.storage_path;
    if (path) {
      try {
        await authedClient.storage
          .from(HOUSEHOLD_EVIDENCE_BUCKET)
          .remove([path, evidenceThumbPath(path)]);
      } catch (err) {
        console.warn("[deleteTaskPhotoFn] Couldn't remove the files:", (err as Error).message);
      }
    }
    return { id: data.id };
  });
