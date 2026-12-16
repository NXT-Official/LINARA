import { StatusChip, type ChipStatus } from "@/components/shared/status-chip";
import { useT } from "@/lib/i18n/locale-context";

import type { RunStatus } from "../grocery.types";
import { RUN_STATUS_LABEL } from "../grocery.utils";

/** Run state to chip: draft is not started, waiting for approval needs attention, ready is in progress. */
const CHIP: Record<RunStatus, ChipStatus> = {
  draft: "todo",
  pending: "onhold",
  ready: "onit",
  done: "done",
  cancelled: "todo",
};

/**
 * Where a run is. A status, so a chip (DESIGN.md: chips mean status). A ready
 * run reads "In progress" once something on it is bought, the same in the list
 * and on the run itself.
 */
export function RunStatusPill({
  status,
  started = false,
}: {
  status: RunStatus;
  started?: boolean;
}) {
  const t = useT();
  return (
    <StatusChip status={CHIP[status]}>
      {status === "ready" && started ? t("groceries.inProgress") : RUN_STATUS_LABEL[status]}
    </StatusChip>
  );
}
