import { StatusChip, type ChipStatus } from "@/components/shared/status-chip";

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

/** Where a run is. A status, so a chip (DESIGN.md: chips mean status). */
export function RunStatusPill({ status }: { status: RunStatus }) {
  return <StatusChip status={CHIP[status]}>{RUN_STATUS_LABEL[status]}</StatusChip>;
}
