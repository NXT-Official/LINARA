import { Plus } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { HelpTip } from "@/components/shared/help-tip";
import { ListRows } from "@/components/shared/list-row";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import type { Helper } from "@/features/people/people.types";
import { useT } from "@/lib/i18n/locale-context";

import type { Routine, Status } from "../task.types";
import { NewRoutineModal } from "./new-routine-modal";
import { RoutineRow } from "./routine-row";

export function RoutinesView({
  routines,
  token,
  activeHelpers,
  onAdd,
  onRemove,
  bare = false,
  statusFor,
  onToggle,
}: {
  routines: Routine[];
  token: string | null;
  activeHelpers: Helper[];
  onAdd: (r: Omit<Routine, "id" | "station">) => void;
  onRemove: (id: string) => void;
  /**
   * Render only the inside of a card (rows and the add button): no outer
   * card, no title. For a page that already draws the card and its title.
   * Default false keeps the old callers working.
   */
  bare?: boolean;
  /** Today's state of a routine's task. With it, rows get the check and chip. */
  statusFor?: (r: Routine) => Status | undefined;
  /** Tap on a row's check, for routines the caller lets be ticked today. */
  onToggle?: (r: Routine) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const byHelper = activeHelpers.map((h) => ({
    helper: h,
    items: routines.filter((r) => r.helperId === h.id),
  }));
  // Nobody's yet, or someone who has left: they spawn Unassigned.
  const unassigned = routines.filter(
    (r) => !r.helperId || !activeHelpers.some((h) => h.id === r.helperId),
  );

  const row = (r: Routine) => (
    <RoutineRow
      key={r.id}
      routine={r}
      onRemove={() => onRemove(r.id)}
      status={statusFor?.(r)}
      onToggle={onToggle ? () => onToggle(r) : undefined}
    />
  );

  const content = (
    <>
      {routines.length === 0 ? (
        <p className="py-3 text-body text-muted-ink">{t("tasks.noRoutinesYetAddOne")}</p>
      ) : (
        <div className="space-y-3">
          {byHelper.map(({ helper, items }) => {
            if (items.length === 0) return null;
            return (
              <section key={helper.id} aria-label={helper.name}>
                <div className="mb-1 flex items-center gap-2.5">
                  <Avatar initials={helper.initials} colorKey={helper.id} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-item font-semibold text-foreground">
                      {helper.name}
                    </div>
                    <div className="truncate text-small text-muted-ink">
                      {helper.station} · {helper.shift}
                    </div>
                  </div>
                  <span className="shrink-0 text-small text-muted-ink">
                    {t("tasks.routineCount", { count: items.length })}
                  </span>
                </div>
                <ListRows>{items.map(row)}</ListRows>
              </section>
            );
          })}
          {unassigned.length > 0 && (
            <section aria-label={t("tasks.unassigned")}>
              <div className="mb-1">
                <div className="text-item font-semibold text-foreground">
                  {t("tasks.unassigned")}
                </div>
                <div className="text-small text-muted-ink">{t("tasks.landsOnYourBoardFor")}</div>
              </div>
              <ListRows>{unassigned.map(row)}</ListRows>
            </section>
          )}
        </div>
      )}

      <Button className="mt-3 w-full" onClick={() => setOpen(true)}>
        <Plus /> {t("tasks.newRoutine")}
      </Button>

      {open && (
        <NewRoutineModal
          token={token}
          activeHelpers={activeHelpers}
          onClose={() => setOpen(false)}
          onAdd={(r) => {
            onAdd(r);
            setOpen(false);
          }}
        />
      )}
    </>
  );

  if (bare) return <div>{content}</div>;
  return (
    <Card>
      <CardTitle className="mb-1 flex items-center gap-2">
        <h2>{t("tasks.routines")}</h2>
        <HelpTip
          title={t("tasks.routines")}
          body={t("tasks.routinesTip")}
          label={t("tasks.aboutSection", { title: t("tasks.routines") })}
        />
      </CardTitle>
      {content}
    </Card>
  );
}
