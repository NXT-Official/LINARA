import { Loader2, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { useAppStores } from "@/features/dashboard/app-store-context";

import { TeamLabelFields } from "./team-label-fields";
import { HR_SECTION_ENABLED } from "@/lib/hr-section";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * Where one helper works, from People: her team here, teams she also covers,
 * her labels, and (for someone this household employs) the family's other
 * households she also works in. For someone shared in from another
 * household, "team" is her team here; where else she works is her
 * employer's to change.
 */
export function EditTeamLabelsModal({
  helperId,
  name,
  initialTeamId,
  shared = false,
  onClose,
}: {
  helperId: string;
  name: string;
  initialTeamId: string | null;
  /** Employed elsewhere in the family and shared in. */
  shared?: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const { teams, sharing } = useAppStores();
  const initialLabels = teams.labelIdsByHelper.get(helperId) ?? [];
  const initialCovers = (sharing.coversByHelper.get(helperId) ?? []).filter((id) =>
    teams.teamById.has(id),
  );
  const initialHouses = sharing.householdsOf(helperId);
  const [teamId, setTeamId] = useState(initialTeamId);
  const [labelIds, setLabelIds] = useState<string[]>(initialLabels);
  const [covers, setCovers] = useState<string[]>(initialCovers);
  const [houses, setHouses] = useState<string[]>(initialHouses);
  const [saving, setSaving] = useState(false);

  const diff = (before: string[], after: string[]) => ({
    added: after.filter((id) => !before.includes(id)),
    removed: before.filter((id) => !after.includes(id)),
  });

  const save = async () => {
    setSaving(true);
    try {
      const l = diff(initialLabels, labelIds);
      const c = diff(initialCovers, covers);
      const h = diff(initialHouses, houses);
      await Promise.all([
        teamId !== initialTeamId
          ? shared
            ? sharing.setSharedTeam(helperId, teamId)
            : teams.setTeam([helperId], teamId)
          : null,
        ...l.added.map((id) => teams.setLabel([helperId], id, true)),
        ...l.removed.map((id) => teams.setLabel([helperId], id, false)),
        ...c.added.map((id) => sharing.setCover(helperId, id, true)),
        ...c.removed.map((id) => sharing.setCover(helperId, id, false)),
        ...h.added.map((id) => sharing.setHousehold(helperId, id, true)),
        ...h.removed.map((id) => sharing.setHousehold(helperId, id, false)),
      ]);
      toast.success(t("teams.savedWhereWorks", { name }));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("common.couldntSaveThat"));
    } finally {
      setSaving(false);
    }
  };

  const toggle = (list: string[], set: (v: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const chip = (on: boolean) =>
    `inline-flex min-h-[30px] items-center whitespace-nowrap rounded-full px-3.5 text-body font-medium transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
      on
        ? "bg-header-green text-white"
        : "border border-neutral-tint bg-background text-foreground group-hover:border-header-green"
    }`;
  const chipBtn =
    "group inline-flex min-h-11 items-center rounded-full py-[7px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";
  const otherTeams = teams.teams.filter((t) => t.id !== teamId);

  return (
    <Modal onClose={onClose}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-card-title font-semibold text-foreground [overflow-wrap:anywhere]">
            {richText(t("teams.whereWorks"), { name: name })}
          </h3>
          {HR_SECTION_ENABLED && (
            <p className="mt-1 text-small text-muted-ink">{t("teams.theySeeTheirHousesTeams")}</p>
          )}
        </div>
        <button
          onClick={onClose}
          aria-label={t("teams.close")}
          className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted-ink transition-colors duration-150 hover:bg-grey-chip hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-3 space-y-3">
        <TeamLabelFields
          teamId={teamId}
          onTeam={setTeamId}
          labelIds={labelIds}
          onLabels={setLabelIds}
        />

        {sharing.available && otherTeams.length > 0 && (
          <div role="group" aria-label={t("teams.alsoCovers")}>
            <span className="mb-1 block text-small font-semibold text-foreground">
              {t("teams.alsoCovers")}
            </span>
            <div className="flex flex-wrap gap-x-1.5">
              {otherTeams.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => toggle(covers, setCovers, t.id)}
                  aria-pressed={covers.includes(t.id)}
                  className={chipBtn}
                >
                  <span className={chip(covers.includes(t.id))}>{t.name}</span>
                </button>
              ))}
            </div>
            <span className="mt-1 block text-small text-muted-ink">
              {t("teams.theyStayInTheirOwn")}
            </span>
          </div>
        )}

        {sharing.available && !shared && sharing.shareTargets.length > 0 && (
          <div role="group" aria-label={t("teams.alsoWorksAt")}>
            <span className="mb-1 block text-small font-semibold text-foreground">
              {t("teams.alsoWorksAt")}
            </span>
            <div className="flex flex-wrap gap-x-1.5">
              {sharing.shareTargets.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => toggle(houses, setHouses, h.id)}
                  aria-pressed={houses.includes(h.id)}
                  className={chipBtn}
                >
                  <span className={chip(houses.includes(h.id))}>{h.name}</span>
                </button>
              ))}
            </div>
            <span className="mt-1 block text-small text-muted-ink">
              {t("teams.theyStayEmployedAndPaid")}
            </span>
          </div>
        )}
      </div>
      <div className="mt-4 flex items-center justify-end gap-2 border-t border-neutral-tint pt-3">
        <Button variant="outline" onClick={onClose} disabled={saving}>
          {t("teams.cancel")}
        </Button>
        <Button onClick={save} disabled={saving}>
          {richText(t("teams.save"), {
            value: saving && (
              <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            ),
          })}
        </Button>
      </div>
    </Modal>
  );
}
