import { currentT } from "@/lib/i18n/current-t";
import { Check, X } from "lucide-react";

import { Avatar } from "@/components/shared/avatar";
import { HelpTip } from "@/components/shared/help-tip";
import { ListRows } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import type { Helper } from "@/features/people/people.types";
import { findHelper } from "@/features/people/people.utils";

import type { Task } from "../task.types";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { shownTime } from "@/lib/time";

/** Remote-admin suggestions awaiting an on-site manager's approval onto the board. */
export function SuggestionsInbox({
  suggestions,
  helpers,
  onApprove,
  onDismiss,
}: {
  suggestions: Task[];
  helpers: Helper[];
  onApprove: (id: string) => void;
  onDismiss: (id: string) => void;
}) {
  const t = useT();
  // Group by who suggested it.
  const groups = new Map<string, Task[]>();
  for (const t of suggestions) {
    const key = t.createdBy ?? currentT()("tasks.aRemoteAdmin");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  const title = t("tasks.suggestedByRemoteAdmins", { length: suggestions.length });
  return (
    <Card>
      <CardTitle className="mb-2 flex items-center gap-2">
        <h2>{title}</h2>
        <HelpTip
          title={title}
          body={t("tasks.approveToPlaceOnThe")}
          label={t("tasks.aboutSection", { title })}
        />
      </CardTitle>
      <div className="space-y-3">
        {[...groups.entries()].map(([who, items]) => (
          <div key={who}>
            <div className="mb-1 text-small font-semibold text-header-green">
              {richText(t("tasks.from"), { who: who })}
            </div>
            <ListRows>
              {items.map((task) => {
                const helper = findHelper(task.helperId, helpers);
                return (
                  <div key={task.id} className="py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="break-words text-item font-semibold text-foreground">
                          {task.title}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-small text-muted-ink">
                          <Avatar initials={helper.initials} colorKey={helper.id} />
                          <span className="font-semibold text-foreground">{helper.short}</span>
                          <span>·</span>
                          <span>{shownTime(task.time)}</span>
                        </div>
                        {task.note && (
                          <p className="mt-1.5 break-words text-small text-muted-ink">
                            {task.note}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 text-small text-muted-ink">{task.station}</span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button type="button" onClick={() => onApprove(task.id)}>
                        <Check /> {t("tasks.approveToBoard")}
                      </Button>
                      <Button type="button" variant="outline" onClick={() => onDismiss(task.id)}>
                        <X /> {t("tasks.dismiss")}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </ListRows>
          </div>
        ))}
      </div>
    </Card>
  );
}
