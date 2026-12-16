import { Link2 } from "lucide-react";

import { Avatar } from "@/components/shared/avatar";
import { PalengkeChip } from "@/features/groceries/components/palengke-chip";
import type { Helper } from "@/features/people/people.types";
import { findHelper } from "@/features/people/people.utils";
import { formatAppointmentDate } from "@/lib/time";

import type { Task } from "../task.types";
import { recurrenceLabel, timeSpan } from "../task.utils";
import { RecurrenceBadge } from "./recurrence-badge";
import { RescheduleNotice } from "./reschedule-notice";
import { richText } from "@/lib/i18n/rich-text";
import { useT } from "@/lib/i18n/locale-context";

export function TaskCard({ task, helpers }: { task: Task; helpers: Helper[] }) {
  const t = useT();
  const helper = findHelper(task.helperId, helpers);
  return (
    <article className="group rounded-card bg-card p-3 shadow-soft transition-shadow duration-200 motion-reduce:transition-none hover:shadow-lift">
      <div className="flex items-start justify-between gap-2">
        <h4 className="break-words text-item font-semibold leading-snug text-foreground">
          {task.title}
        </h4>
        <span className="shrink-0 text-small text-muted-ink">
          {task.helperId ? task.station : t("tasks.unassigned")}
        </span>
      </div>
      {(recurrenceLabel(task.recurrence) || task.appointmentTitle) && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          <RecurrenceBadge recurrence={task.recurrence} />
          {task.appointmentTitle && (
            <span className="inline-flex items-center gap-1 rounded-full bg-apricot-tint px-2 py-0.5 text-small font-medium text-apricot-deep">
              <Link2 className="h-2.5 w-2.5" /> {task.appointmentTitle}
            </span>
          )}
        </div>
      )}
      {task.scheduledDate && (
        <div className="mt-1 text-small font-medium text-muted-ink">
          {formatAppointmentDate(task.scheduledDate)}
        </div>
      )}
      <RescheduleNotice task={task} />
      {task.note && <p className="mt-1.5 line-clamp-2 text-small text-muted-ink">{task.note}</p>}
      <PalengkeChip task={task} className="mt-2" />
      {task.photo && (
        <div className="mt-3 overflow-hidden rounded-button">
          <img
            src={task.photoThumb ?? task.photo}
            alt=""
            className="h-28 w-full object-cover"
            loading="lazy"
          />
        </div>
      )}
      <div className="mt-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Avatar initials={helper.initials} colorKey={task.helperId ?? undefined} />
          <span className="text-small font-medium text-foreground">{helper.short}</span>
        </div>
        <span className="text-small font-medium text-muted-ink">{timeSpan(task)}</span>
      </div>
      {task.createdBy && (
        <div className="mt-1.5 text-small font-medium text-muted-ink">
          {richText(t("tasks.from2"), { createdBy: task.createdBy })}
        </div>
      )}
    </article>
  );
}
