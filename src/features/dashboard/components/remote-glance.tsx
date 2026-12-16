import { Check } from "lucide-react";

import { HelpTip } from "@/components/shared/help-tip";
import { Card, CardTitle } from "@/components/ui/card";
import type { Task } from "@/features/tasks/task.types";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { shownTime } from "@/lib/time";

/** The OFW view: what got done today, mostly as photos. Read-only by design. */
export function RemoteGlance({
  active,
  helperName,
  adminName,
}: {
  active: Task[];
  helperName: string;
  adminName: string;
}) {
  const t = useT();
  const doneToday = active.filter((t) => t.status === "done");
  const donePhotos = doneToday.filter((t) => t.photo).slice(0, 6);
  const ofwTitle = t("dashboard.yourOfwView", { adminName });
  const title =
    active.length === 0
      ? t("dashboard.nothingOnTodaySBoard")
      : t("dashboard.ofDoneToday", { done: doneToday.length, total: active.length });
  return (
    <Card>
      <CardTitle className="flex items-center gap-2">
        <span className="min-w-0 break-words">{ofwTitle}</span>
        <HelpTip
          title={ofwTitle}
          body={t("dashboard.youReWatchingFromAfar")}
          label={t("dashboard.aboutScreen", { title: ofwTitle })}
        />
      </CardTitle>
      <p className="mt-1 text-body text-foreground">{title}</p>

      <div className="mt-3 border-t border-neutral-tint pt-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 text-small font-semibold text-muted-ink">
            {richText(t("dashboard.doneTodayTeam"), { helperName: helperName })}
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sage-tint px-2.5 py-1 text-chip font-semibold text-header-green">
            <Check className="h-3 w-3" aria-hidden /> {doneToday.length}
          </span>
        </div>
        {donePhotos.length > 0 ? (
          <div className="mt-3 grid grid-cols-3 gap-2">
            {donePhotos.map((t) => (
              <div key={t.id} className="overflow-hidden rounded-field border border-neutral-tint">
                <img
                  src={t.photoThumb ?? t.photo}
                  alt={t.title}
                  className="h-16 w-full object-cover"
                  loading="lazy"
                />
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-small text-muted-ink">
            {t("dashboard.photosFromFinishedTasksWill")}
          </p>
        )}
        {doneToday.length > 0 && (
          <ul className="mt-3 divide-y divide-neutral-tint">
            {doneToday.slice(0, 4).map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 py-2 text-small">
                <span className="min-w-0 truncate text-foreground">{t.title}</span>
                <span className="shrink-0 text-muted-ink">{shownTime(t.time)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
