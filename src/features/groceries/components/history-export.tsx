import { Download, FileSpreadsheet, Loader2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { ProgressBar } from "@/components/shared/progress-bar";
import { Button } from "@/components/ui/button";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { RECEIPT_PHOTO_DAYS, extractHouseholdEvidencePath } from "@/lib/evidence-photo";
import { evidenceFileName, uniqueNames } from "@/lib/evidence-filename";
import { useT } from "@/lib/i18n/locale-context";
import { inMobileApp } from "@/lib/mobile-app";
import { saveEvidencePhoto } from "@/lib/save-photo";

import { signEvidenceDownloadsFn } from "../grocery.actions";
import {
  buildMonthCsv,
  exportableItemCount,
  exportFileName,
  monthReceipts,
  type CsvLabels,
} from "../grocery-export";
import type { GroceryHistory } from "../grocery.types";
import { resolveAuthor } from "../grocery.utils";
import { saveAllPhotos, type SaveAllItem, type SaveAllState } from "../save-all-photos";

/** Saves text as a file with a temporary link, as the photos are saved. */
function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.style.display = "none";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/**
 * The monthly export in Grocery History, for the month on screen: a CSV of
 * what was bought (opens in Excel), and the month's receipt photos saved one
 * by one (no zip). Receipt photos are deleted after 60 days and the server
 * copy is the only one, so this is how a household keeps its own.
 *
 * Hidden inside the Android app's WebView: its file saving does not work for
 * a CSV made in the page, and a month of photos would open as a run of
 * browser tabs. There each photo's own "Save photo" still works.
 */
export function HistoryExport({
  history,
  month,
  label,
}: {
  history: GroceryHistory;
  /** First day of the month shown. */
  month: Date;
  /** The month's name, for messages ("December 2026"). */
  label: string;
}) {
  const t = useT();
  const { session, activeHelpers, staffProfiles } = useAppStores();
  const token = session.token;
  const [inApp, setInApp] = useState(false);
  useEffect(() => setInApp(inMobileApp()), []);

  const [progress, setProgress] = useState<SaveAllState | null>(null);
  const abort = useRef<AbortController | null>(null);
  const running = progress?.status === "running";

  const bounds = useMemo(
    () => ({ start: month, end: new Date(month.getFullYear(), month.getMonth() + 1, 1) }),
    [month],
  );
  const itemCount = exportableItemCount(history, bounds);
  const receipts = useMemo(
    () =>
      monthReceipts(history, bounds).flatMap((r) => {
        const path = extractHouseholdEvidencePath(r.url);
        return path ? [{ receipt: r, path }] : [];
      }),
    [history, bounds],
  );

  // Another month, or leaving History, ends a save in progress.
  useEffect(() => {
    return () => abort.current?.abort();
  }, [month]);
  useEffect(() => setProgress(null), [month]);

  const exportCsv = () => {
    const labels: CsvLabels = {
      date: t("groceries.csvDate"),
      run: t("groceries.csvRun"),
      row: t("groceries.csvRow"),
      item: t("groceries.csvItem"),
      quantity: t("groceries.csvQuantity"),
      unit: t("groceries.csvUnit"),
      price: t("groceries.csvPrice"),
      addedBy: t("groceries.csvAddedBy"),
      boughtBy: t("groceries.csvBoughtBy"),
      rowItem: t("groceries.csvItem"),
      rowRunTotal: t("groceries.csvRunTotal"),
      rowOutsideTotal: t("groceries.csvOutsideTotal"),
      rowMonthTotal: t("groceries.csvMonthTotal"),
      outsideRun: t("groceries.csvOutsideRun"),
    };
    const people = [
      ...session.admins.map((a) => ({ userId: a.id, name: a.name })),
      ...staffProfiles.map((p) => ({
        userId: (p as { user_id?: string | null }).user_id,
        name: p.name,
      })),
    ];
    try {
      const csv = buildMonthCsv(history, bounds, labels, {
        addedBy: (g) => {
          const who = resolveAuthor(g.addedBy, { meId: session.userId, people });
          if (!who) return "";
          return "you" in who
            ? (people.find((p) => p.userId === session.userId)?.name ?? "")
            : who.name;
        },
        shoppers: (run) =>
          run.shopperIds
            .map((id) => activeHelpers.find((h) => h.id === id)?.name)
            .filter((n): n is string => !!n),
      });
      const name = exportFileName(month);
      downloadText(name, csv);
      toast.success(t("groceries.exportCsvSaved", { name }));
    } catch (err) {
      console.error("[HistoryExport] Couldn't build the CSV:", err);
      toast.error(t("groceries.exportCsvFailed"));
    }
  };

  const saveAll = useCallback(async () => {
    if (abort.current && !abort.current.signal.aborted && running) return;
    const controller = new AbortController();
    abort.current = controller;
    const names = uniqueNames(
      receipts.map(({ receipt }) =>
        evidenceFileName({ kind: "receipt", when: receipt.createdAt, label: receipt.runTitle }),
      ),
    );
    const items: SaveAllItem[] = receipts.map(({ receipt, path }, i) => ({
      id: receipt.id,
      path,
      filename: names[i],
    }));
    await saveAllPhotos({
      items,
      signal: controller.signal,
      onProgress: (s) => {
        if (abort.current === controller) setProgress(s);
      },
      save: (item, signal) =>
        saveEvidencePhoto({
          path: item.path,
          filename: item.filename,
          signal,
          sign: async (p) =>
            (await signEvidenceDownloadsFn({ data: { token: token ?? "", paths: [p] } }))[p] ??
            null,
        }),
    });
  }, [receipts, token, running]);

  if (inApp || !token) return null;

  const cancel = () => abort.current?.abort();
  const summary = (s: SaveAllState) => {
    const parts = [t("groceries.exportSavedN", { n: s.saved })];
    if (s.gone > 0) parts.push(t("groceries.exportGoneN", { n: s.gone }));
    if (s.failed > 0) parts.push(t("groceries.exportFailedN", { n: s.failed }));
    const text = parts.join(t("groceries.exportJoin"));
    return s.status === "cancelled"
      ? t("groceries.exportStopped", { summary: text })
      : t("groceries.exportSummary", { summary: text });
  };

  return (
    <section
      aria-label={t("groceries.exportHeading")}
      className="flex flex-col gap-2 border-t border-neutral-tint pt-3 lg:gap-3"
    >
      <h3 className="px-1 text-small font-semibold uppercase tracking-wide text-muted-ink lg:text-[1.25rem] lg:font-bold lg:normal-case lg:leading-[1.2] lg:tracking-[-0.02em] lg:text-foreground">
        {t("groceries.exportHeading")}
      </h3>

      {/* Each button keeps its reason line close under it, so the line reads as that button's. */}
      <div className="flex flex-col gap-2 lg:gap-1">
        <Button
          type="button"
          variant="outline"
          className="w-full justify-start"
          disabled={itemCount === 0 || running}
          onClick={exportCsv}
        >
          <FileSpreadsheet aria-hidden />
          {t("groceries.exportMonth")}
        </Button>
        {itemCount === 0 && (
          <p className="px-1 text-small text-muted-ink">{t("groceries.exportEmpty", { label })}</p>
        )}
      </div>

      {progress && running ? (
        <div className="flex flex-col gap-2 px-1">
          <p role="status" className="text-item font-semibold text-foreground tabular-nums">
            <Loader2
              aria-hidden
              className="mr-1.5 inline size-4 animate-spin align-[-3px] motion-reduce:animate-none"
            />
            {t("groceries.exportProgress", {
              done: Math.min(progress.finished + 1, progress.total),
              total: progress.total,
            })}
          </p>
          <ProgressBar
            value={progress.finished}
            max={progress.total}
            label={t("groceries.exportHeading")}
            tone="green"
          />
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={cancel}>
            <X aria-hidden />
            {t("groceries.cancel")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-2 lg:gap-1">
          <Button
            type="button"
            variant="outline"
            className="w-full justify-start"
            disabled={receipts.length === 0}
            onClick={() => void saveAll()}
          >
            <Download aria-hidden />
            {t("groceries.exportSaveAll", { n: receipts.length })}
          </Button>
          {receipts.length === 0 && (
            <p className="px-1 text-small text-muted-ink">
              {t("groceries.exportNoPhotos", { label })}
            </p>
          )}
        </div>
      )}

      {progress && !running && (
        <div role="status" className="px-1 text-small text-foreground">
          <p className="font-semibold">{summary(progress)}</p>
          {progress.total > 1 && progress.saved > 0 && (
            <p className="mt-1 text-muted-ink">{t("groceries.exportBrowserNote")}</p>
          )}
        </div>
      )}

      <p className="px-1 text-small text-muted-ink">
        {t("groceries.retentionLine", { days: RECEIPT_PHOTO_DAYS })}
      </p>
    </section>
  );
}
