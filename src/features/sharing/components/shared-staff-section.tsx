import { Home, Tags } from "lucide-react";
import { useState } from "react";

import { Avatar } from "@/components/shared/avatar";
import { StatusChip } from "@/components/shared/status-chip";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { SectionBody, SectionShell } from "@/features/people/components/people-ui";
import { LabelChips } from "@/features/teams/components/label-chip";
import { EditTeamLabelsModal } from "@/features/teams/components/edit-team-labels-modal";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";
import { shownTime, weekdayFullName } from "@/lib/time";
import { SHIFT_SECTION_ENABLED } from "@/lib/shift-section";

/**
 * Staff employed by another household of the family who also work here. They
 * get tasks, Quick Utos and a lane here like anyone; their pay, leave and
 * record stay with the household that employs them, so none of that shows.
 */
export function SharedStaffSection({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  const { sharing, teams, activeHelpers } = useAppStores();
  const [editing, setEditing] = useState<{
    id: string;
    name: string;
    teamId: string | null;
  } | null>(null);
  const shared = activeHelpers.filter((h) => h.sharedFrom);
  if (!sharing.available || shared.length === 0) return null;

  return (
    <SectionShell
      title={t("sharing.alsoWorkingHere")}
      sub={t("sharing.employedByAnotherOfYour")}
      headingClassName="pt-4"
    >
      <SectionBody>
        <div className="mt-1 divide-y divide-neutral-tint">
          {shared.map((h) => {
            const team = h.teamId ? teams.teamById.get(h.teamId)?.name : null;
            return (
              <div key={h.id} className="flex items-start gap-3 py-3 first:pt-1 last:pb-1">
                <Avatar single initials={h.initials} colorKey={h.id} size="lg" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 text-card-title font-bold text-foreground [overflow-wrap:anywhere]">
                      {h.name}
                    </span>
                    <StatusChip status="todo">{h.station}</StatusChip>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-small text-muted-ink">
                    <Home className="h-3 w-3 shrink-0" aria-hidden />{" "}
                    {team
                      ? t("sharing.employedByTeamHere", { house: h.sharedFrom ?? "", team })
                      : t("sharing.employedBy", { house: h.sharedFrom ?? "" })}
                  </div>
                  <div className="mt-0.5 text-small text-muted-ink empty:hidden">
                    {!SHIFT_SECTION_ENABLED
                      ? null
                      : HR_SECTION_ENABLED
                        ? richText(t("sharing.rest"), {
                            shift: shownTime(h.shift),
                            restDay: weekdayFullName(h.restDay),
                          })
                        : shownTime(h.shift)}
                  </div>
                  {teams.labelsOf(h.id).length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <LabelChips labels={teams.labelsOf(h.id)} />
                    </div>
                  )}
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setEditing({ id: h.id, name: h.name, teamId: h.teamId })}
                    className="-my-1 inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 rounded-button px-2 text-body font-semibold text-header-green transition-colors duration-150 hover:bg-grey-chip motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
                  >
                    <Tags className="h-3.5 w-3.5" aria-hidden /> {t("sharing.teamLabels")}
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {editing && (
          <EditTeamLabelsModal
            helperId={editing.id}
            name={editing.name}
            initialTeamId={editing.teamId}
            shared
            onClose={() => setEditing(null)}
          />
        )}
      </SectionBody>
    </SectionShell>
  );
}
