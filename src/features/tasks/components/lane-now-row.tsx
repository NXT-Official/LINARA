import { StatusChip } from "@/components/shared/status-chip";
import { PalengkeChip } from "@/features/groceries/components/palengke-chip";

import type { Task } from "../task.types";
import { TripChip } from "@/features/sharing/components/trip-chip";
import { CommentBadge } from "./comment-badge";
import { useT } from "@/lib/i18n/locale-context";

export function LaneNowRow({
  label,
  task,
  when,
  color,
  late,
  muted,
  bare = false,
  onOpen,
}: {
  label: string;
  task: Task;
  /** Display time, with the day when it isn't today (taskWhen). */
  when: string;
  color: { solid: string; soft: string };
  late: boolean;
  muted?: boolean;
  /** Draw without its own card, border or shadow, for a card that already holds it. */
  bare?: boolean;
  onOpen?: () => void;
}) {
  const t = useT();
  const Wrapper = onOpen ? "button" : "div";
  return (
    <Wrapper
      {...(onOpen ? { type: "button" as const, onClick: onOpen } : {})}
      className={`block w-full min-w-0 text-left transition-colors duration-200 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 ${
        bare
          ? "rounded-field py-1.5"
          : `rounded-button border-[1.5px] border-neutral-tint px-3 py-2 ${muted ? "bg-card" : "bg-sage-tint"}`
      } ${onOpen ? "hover:bg-background active:scale-[0.99] motion-reduce:active:scale-100" : ""}`}
      data-station-solid={color.solid}
    >
      <div className="flex items-center gap-1.5">
        <span className="text-small font-bold text-muted-ink">{label}</span>
        <span className="text-small font-semibold tabular-nums text-foreground">· {when}</span>
        {late && <StatusChip status="onhold">{t("tasks.late")}</StatusChip>}
        <span className="ml-auto">
          <CommentBadge taskId={task.id} />
        </span>
      </div>
      <div className="mt-0.5 truncate text-item font-semibold text-foreground">{task.title}</div>
      <TripChip from={task.from} to={task.to} />
      <PalengkeChip task={task} compact className="mt-1" />
    </Wrapper>
  );
}
