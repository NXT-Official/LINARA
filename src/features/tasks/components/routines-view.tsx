import { Plus, Repeat } from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { Fab, FAB_CLEARANCE } from "@/components/shared/fab";
import { HelpTip } from "@/components/shared/help-tip";
import { Button } from "@/components/ui/button";
import type { Helper } from "@/features/people/people.types";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

import type { Routine, Status } from "../task.types";
import { NewRoutineModal } from "./new-routine-modal";
import { repeatsDaily } from "./routine-pattern";
import { RoutineRow } from "./routine-row";

/**
 * Routines, grouped by how they repeat (Daily, then Weekly): a card per group,
 * a row per routine with its member, a floating "Add new". A routine whose
 * member has left, or nobody's, spawns Unassigned and says so.
 */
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
   * Render only the rows and an add button: no heading, no floating button.
   * For a page that already draws its own title. Default false.
   */
  bare?: boolean;
  /** Today's state of a routine's task. With it, rows get the check and chip. */
  statusFor?: (r: Routine) => Status | undefined;
  /** Tap on a row's check, for routines the caller lets be ticked today. */
  onToggle?: (r: Routine) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);

  const row = (r: Routine) => {
    const helper = r.helperId ? activeHelpers.find((h) => h.id === r.helperId) : undefined;
    return (
      <li key={r.id} className="border-b border-neutral-tint last:border-b-0">
        <RoutineRow
          routine={r}
          onRemove={() => onRemove(r.id)}
          status={statusFor?.(r)}
          onToggle={onToggle ? () => onToggle(r) : undefined}
          member={helper ? { id: helper.id, initials: helper.initials, name: helper.short } : null}
        />
      </li>
    );
  };

  const groups = [
    {
      key: "daily",
      label: t("tasks.routineGroupDaily"),
      items: routines.filter((r) => repeatsDaily(r.recurrence)),
    },
    {
      key: "weekly",
      label: t("tasks.routineGroupWeekly"),
      items: routines.filter((r) => !repeatsDaily(r.recurrence)),
    },
  ].filter((g) => g.items.length > 0);

  const modal = open && (
    <NewRoutineModal
      token={token}
      activeHelpers={activeHelpers}
      onClose={() => setOpen(false)}
      onAdd={(r) => {
        onAdd(r);
        setOpen(false);
      }}
    />
  );

  const list =
    routines.length === 0 ? (
      <EmptyState
        icon={<Repeat />}
        heading={richText(t("tasks.routineEmptyHeading"), {
          word: <span className="text-accent-word">{t("tasks.routineEmptyWord")}</span>,
        })}
        body={<span className="block text-balance">{t("tasks.routineEmptyBody")}</span>}
        action={
          <Button onClick={() => setOpen(true)}>
            <Plus />
            {t("tasks.newRoutine")}
          </Button>
        }
      />
    ) : (
      <div className="space-y-4">
        {groups.map((g) => (
          <section key={g.key} aria-label={g.label} className="space-y-1.5">
            <h3 className="px-1 text-small font-bold uppercase tracking-wider text-faint">
              {g.label}
            </h3>
            <ul className="overflow-hidden rounded-card border border-neutral-tint bg-card shadow-soft">
              {g.items.map(row)}
            </ul>
          </section>
        ))}
      </div>
    );

  if (bare) {
    return (
      <div className="space-y-3">
        {list}
        {routines.length > 0 && (
          <Button className="w-full" onClick={() => setOpen(true)}>
            <Plus /> {t("tasks.newRoutine")}
          </Button>
        )}
        {modal}
      </div>
    );
  }

  return (
    <div className={`space-y-3 pt-2.5 ${routines.length > 0 ? FAB_CLEARANCE : ""}`}>
      <h2 className="flex min-w-0 items-center gap-2 px-1 text-date-line font-bold leading-[1.1] tracking-[-0.02em] text-foreground">
        <span className="min-w-0 truncate">{t("tasks.routines")}</span>
        <HelpTip
          title={t("tasks.routines")}
          body={richText(t("tasks.routineTip"), {
            word: <strong>{t("tasks.routineTipWord")}</strong>,
          })}
          label={t("tasks.aboutSection", { title: t("tasks.routines") })}
        />
      </h2>
      {list}
      {routines.length > 0 && <Fab onClick={() => setOpen(true)}>{t("tasks.routineAddNew")}</Fab>}
      {modal}
    </div>
  );
}
