import { dateLocale } from "@/lib/i18n/date-locale";
import { currentT } from "@/lib/i18n/current-t";
import { Camera, Download, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";

import { ListRow, ListRows } from "@/components/shared/list-row";
import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { photoFilename, savePhotoUrl } from "@/lib/evidence-photo";
import { shortNameOf } from "@/features/people/people.utils";

import { useGrocery } from "../grocery-context";
import type { GroceryReceipt } from "../grocery.types";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const when = (iso: string) =>
  new Date(iso).toLocaleString(dateLocale(), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/**
 * The palengke receipts snapped after buying (grocery_receipts). Staff take
 * them in LINARA_MOBILE; a manager who did the shopping adds one here
 * (KNOWN_GAPS O29). On a phone the file picker offers the camera too.
 *
 * Receipts are deleted after 2 months (KNOWN_GAPS.md O28) -- the costs stay
 * on the list items -- so the full view offers to save one.
 *
 * With `runId`, an open run's receipts, and a new one goes with it.
 * `receipts` shows a given list instead: a closed run's, with no add button,
 * or the month's receipts outside a run in History, where `onAdded` allows
 * adding one (to no run) and refreshes the list.
 */
/**
 * The "Add receipt" control: a hidden file picker (the camera on a phone) and
 * the button that opens it. `variant="link"` is the Bold camera link of the
 * History heading (hm-30); the default is the outlined button.
 */
export function AddReceiptButton({
  runId,
  onAdded,
  variant = "button",
}: {
  runId?: string;
  onAdded?: () => void;
  variant?: "button" | "link";
}) {
  const t = useT();
  const ctx = useGrocery();
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const upload = (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    ctx
      .addReceipt(file, runId)
      .then(() => {
        toast.success(t("groceries.receiptAdded"));
        onAdded?.();
      })
      .catch((err) => {
        console.error("[ReceiptSlot] Failed to add receipt:", err);
        toast.error(
          err instanceof Error && err.message ? err.message : t("groceries.couldntAddReceipt"),
        );
      })
      .finally(() => setUploading(false));
  };

  const icon = uploading ? (
    <Loader2 aria-hidden className="animate-spin motion-reduce:animate-none" />
  ) : (
    <Camera aria-hidden />
  );
  return (
    <>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          upload(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {variant === "link" ? (
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInput.current?.click()}
          className="-my-2 inline-flex min-h-11 items-center gap-1.5 rounded-field px-1 text-item font-bold text-header-green outline-none transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:underline focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100 [&>svg]:size-4"
        >
          {icon}
          {uploading ? t("groceries.adding") : t("groceries.addReceipt")}
        </button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading}
          onClick={() => fileInput.current?.click()}
          className="min-h-11"
        >
          {icon}
          {uploading ? t("groceries.adding") : t("groceries.addReceipt")}
        </Button>
      )}
    </>
  );
}

export function ReceiptSlot({
  compact,
  runId,
  receipts,
  onAdded,
  hideAdd,
}: {
  compact?: boolean;
  runId?: string;
  receipts?: GroceryReceipt[];
  onAdded?: () => void;
  /** The page puts the add control elsewhere (History's heading). */
  hideAdd?: boolean;
} = {}) {
  const t = useT();
  const ctx = useGrocery();
  const readOnly = receipts !== undefined && !onAdded;
  const list = receipts ?? ctx.receipts.filter((r) => r.runId === runId);
  const [preview, setPreview] = useState<{ url: string; takenAt?: string } | null>(null);
  const addButton = hideAdd ? null : <AddReceiptButton runId={runId} onAdded={onAdded} />;

  const shots = list.map((r) => ({
    id: r.id,
    url: r.url,
    thumb: r.thumbUrl ?? r.url,
    label: r.byName
      ? currentT()("groceries.fromName", { name: shortNameOf(r.byName) })
      : currentT()("groceries.receipt"),
    sub: when(r.createdAt),
    takenAt: r.createdAt,
  }));

  if (shots.length === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-body text-muted-ink">
          {readOnly
            ? t("groceries.noReceiptKeptForThis")
            : runId
              ? t("groceries.noReceiptYetStaffAdd")
              : t("groceries.noReceiptsOutsideARun")}
        </p>
        {!readOnly && addButton}
      </div>
    );
  }

  return (
    <>
      <ListRows>
        {shots.slice(0, compact ? 1 : shots.length).map((s) => (
          <ListRow
            key={s.id}
            onClick={() => setPreview({ url: s.url, takenAt: s.takenAt })}
            leading={
              <span className="shrink-0 overflow-hidden rounded-field">
                <img src={s.thumb} alt="" className="size-12 object-cover" />
              </span>
            }
            title={s.label}
            meta={richText(t("groceries.tapToView"), { sub: s.sub })}
          />
        ))}
      </ListRows>
      {!compact && !readOnly && addButton && (
        <div className="mt-2 flex justify-end">{addButton}</div>
      )}
      {preview && (
        <Modal onClose={() => setPreview(null)} bare closeOnBackdrop>
          <figure className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setPreview(null)}
              aria-label={t("groceries.closeReceipt")}
            >
              <img
                src={preview.url}
                alt={t("groceries.receipt")}
                className="max-h-[78dvh] rounded-card shadow-lift"
              />
            </button>
            <figcaption className="flex items-center gap-3 rounded-full bg-card px-3 py-1.5 text-small text-muted-ink shadow-lift">
              <span>{t("groceries.kept2Months")}</span>
              <a
                href={savePhotoUrl(preview.url, photoFilename("receipt", preview.takenAt))}
                className="inline-flex min-h-11 items-center gap-1 font-semibold text-header-green hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
              >
                <Download aria-hidden className="size-3.5" /> {t("groceries.saveReceipt")}
              </a>
            </figcaption>
          </figure>
        </Modal>
      )}
    </>
  );
}
