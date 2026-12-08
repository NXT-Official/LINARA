import { X } from "lucide-react";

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

/** A remote admin's own pending suggestions, with the option to withdraw one. */
export function MySuggestions({
  suggestions,
  helpers,
  onWithdraw,
  adminName,
}: {
  suggestions: Task[];
  helpers: Helper[];
  onWithdraw: (id: string) => void;
  adminName: string;
}) {
  const t = useT();
  const mine = suggestions.filter((t) => (t.createdBy ?? "") === adminName);
  const others = suggestions.filter((t) => (t.createdBy ?? "") !== adminName);
  if (mine.length === 0 && others.length === 0) return null;
  const title = t("tasks.waitingOnTheOnSite");
  return (
    <Card>
      <CardTitle className="mb-1 flex items-center gap-2">
        <h2>{title}</h2>
        <HelpTip
          title={title}
          body={t("tasks.yourSuggestionsSitHereUntil")}
          label={t("tasks.aboutSection", { title })}
        />
      </CardTitle>
      {mine.length === 0 && (
        <p className="py-2 text-body text-muted-ink">{t("tasks.nothingPendingFromYouRight")}</p>
      )}
      <ListRows>
        {mine.map((task) => {
          const helper = findHelper(task.helperId, helpers);
          return (
            <div key={task.id} className="py-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="break-words text-item font-semibold text-foreground">
                    {task.title}
                  </h3>
                  <div className="mt-0.5 text-small text-muted-ink">
                    {richText(t("tasks.for"), { short: helper.short, time: shownTime(task.time) })}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0"
                  onClick={() => onWithdraw(task.id)}
                >
                  <X /> {t("tasks.withdraw")}
                </Button>
              </div>
            </div>
          );
        })}
      </ListRows>
    </Card>
  );
}
