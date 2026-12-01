import { Clock, Moon, RotateCcw, X } from "lucide-react";
import type { ReactNode } from "react";

import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/locale-context";

/**
 * Confirms "End the day" (`households.board_closed`). It used to be a
 * one-tap "Close board" switch in the header, which the client read as
 * deleting the board (feedback, 2026-10-02). Nothing is deleted: her app
 * shows the day as finished, and anything added for today waits.
 */
export function EndDayModal({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const t = useT();
  const point = (icon: ReactNode, text: string) => (
    <div className="flex items-start gap-2.5 py-2.5 text-body text-foreground">
      <span className="mt-0.5 shrink-0 text-muted-ink" aria-hidden>
        {icon}
      </span>
      <span>{text}</span>
    </div>
  );
  return (
    <Modal onClose={onCancel}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-card-title font-semibold text-foreground">
            {t("dashboard.endTheDay")}
          </h3>
          <p className="mt-1 text-small text-muted-ink">{t("dashboard.forWhenYourStaffS")}</p>
        </div>
        <button
          onClick={onCancel}
          aria-label={t("dashboard.close")}
          className="-m-2 grid size-11 shrink-0 place-items-center rounded-full text-muted-ink transition-colors duration-200 hover:bg-grey-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-3 divide-y divide-neutral-tint">
        {point(<Moon className="h-4 w-4" />, t("dashboard.theirAppShowsTodayAs"))}
        {point(<Clock className="h-4 w-4" />, t("dashboard.anythingYouAddForToday"))}
        {point(<RotateCcw className="h-4 w-4" />, t("dashboard.nothingIsDeletedYouCan"))}
      </div>

      <div className="mt-4 flex items-center justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          {t("dashboard.cancel")}
        </Button>
        <Button onClick={onConfirm}>{t("dashboard.endTheDay2")}</Button>
      </div>
    </Modal>
  );
}
