import { Download, Loader2 } from "lucide-react";
import { useCallback, useContext, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { AppStoreContext } from "@/features/dashboard/app-store-context";
import { extractHouseholdEvidencePath } from "@/lib/evidence-photo";
import { evidenceFileName, type EvidenceKind } from "@/lib/evidence-filename";
import { useT } from "@/lib/i18n/locale-context";
import { inMobileApp } from "@/lib/mobile-app";
import { cn } from "@/lib/utils";
import { keptDaysFor, saveEvidencePhoto } from "@/lib/save-photo";

/**
 * "Save photo" for a receipt or task photo opened full size. Saves the FULL
 * photo (never the thumbnail), through a freshly signed link, under
 * `linara-receipt-2026-12-02-<name>.jpg`. One save per press (a double click
 * is one save), a spinner while it runs, and a plain translated line when the
 * photo is gone or the save failed. Closing the viewer mid-save cancels it.
 *
 * `photoUrl` is the signed link already on screen; only the storage path in it
 * is used, so an expired link is fine. Nothing renders for a photo that is not
 * one of ours or before the app has a session.
 */
export function SavePhotoButton({
  photoUrl,
  kind,
  when,
  label,
  days,
  className,
}: {
  photoUrl: string;
  kind: EvidenceKind;
  /** When the photo was taken, for the date in the file name. */
  when?: number | string;
  /** The store, run or task name for the file name. */
  label?: string | null;
  /** Days this photo is kept, when it isn't the folder's usual number. */
  days?: number;
  className?: string;
}) {
  const t = useT();
  const token = useContext(AppStoreContext)?.session.token;
  const path = extractHouseholdEvidencePath(photoUrl);

  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<"failed" | "gone" | null>(null);
  const busy = useRef(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      abort.current?.abort();
    },
    [],
  );

  const save = useCallback(async () => {
    if (busy.current || !path || !token) return;
    busy.current = true;
    const controller = new AbortController();
    abort.current = controller;
    setSaving(true);
    setProblem(null);
    const outcome = await saveEvidencePhoto({
      path,
      filename: evidenceFileName({ kind, when, label }),
      inApp: inMobileApp(),
      signal: controller.signal,
      // Loaded on the first press, so a screen that only shows photos doesn't
      // pull the server client in with it.
      sign: async (p) => {
        const { signEvidenceDownloadsFn } = await import("@/features/groceries/grocery.actions");
        return (await signEvidenceDownloadsFn({ data: { token, paths: [p] } }))[p] ?? null;
      },
    });
    busy.current = false;
    // Closed meanwhile: nothing is mounted to update.
    if (controller.signal.aborted) return;
    setSaving(false);
    if (outcome === "gone" || outcome === "failed") setProblem(outcome);
  }, [path, token, kind, when, label]);

  if (!path || !token) return null;

  return (
    <span className={cn("inline-flex flex-col items-start gap-1", className)}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-11"
        disabled={saving}
        aria-busy={saving}
        onClick={() => void save()}
      >
        {saving ? (
          <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" />
        ) : (
          <Download aria-hidden />
        )}
        {saving ? t("common.photo.saving") : t("common.photo.save")}
      </Button>
      {problem && (
        <span role="alert" className="text-small font-semibold text-status-late-ink">
          {problem === "gone"
            ? t("common.photo.gone", { days: days ?? keptDaysFor(path) })
            : t("common.photo.failed")}
        </span>
      )}
    </span>
  );
}
