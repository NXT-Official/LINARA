import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAppStores } from "@/features/dashboard/app-store-context";

import { NO_TEAM, SELECT_CLASS } from "../teams.constants";
import { useT } from "@/lib/i18n/locale-context";

const KEEP = "";

/**
 * Set a team, or add or take off a label, for everyone selected on People:
 * organising forty new members is one action, not forty dialogs.
 */
export function BulkStaffBar({
  selectedIds,
  shownIds,
  onSelectAll,
  onDone,
}: {
  selectedIds: string[];
  /** Everyone the filters currently show. */
  shownIds: string[];
  onSelectAll: (ids: string[]) => void;
  onDone: () => void;
}) {
  const t = useT();
  const { teams } = useAppStores();
  const [teamChoice, setTeamChoice] = useState(KEEP);
  const [labelChoice, setLabelChoice] = useState(KEEP);
  const [busy, setBusy] = useState(false);
  const n = selectedIds.length;
  const allShown = n > 0 && shownIds.every((id) => selectedIds.includes(id));

  const run = async (what: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await what();
      toast.success(done);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("teams.couldntChangeThat"));
    } finally {
      setBusy(false);
    }
  };

  const people = t("teams.helperCount", { count: n });
  const teamName = (v: string) =>
    v === NO_TEAM ? t("teams.noTeamLower") : (teams.teamById.get(v)?.name ?? t("teams.thatTeam"));
  const labelName = labelChoice ? (teams.labelById.get(labelChoice)?.name ?? "") : "";

  const linkBtn =
    "inline-flex min-h-11 items-center rounded-button px-2 text-body font-semibold text-header-green transition-colors duration-150 hover:bg-grey-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 motion-reduce:transition-none";

  return (
    <Card className="sticky bottom-20 z-10 space-y-2 shadow-lift sm:bottom-24">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 text-item font-semibold text-foreground">
          {n === 0 ? t("teams.chooseWhoToChange") : t("teams.peopleChosen", { people })}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onSelectAll(allShown ? [] : shownIds)}
            className={linkBtn}
          >
            {allShown ? t("teams.clear") : t("teams.chooseAllShown", { count: shownIds.length })}
          </button>
          <button type="button" onClick={onDone} className={`${linkBtn} text-muted-ink`}>
            {t("teams.done")}
          </button>
        </div>
      </div>
      {busy && (
        <Loader2 className="h-4 w-4 animate-spin text-muted-ink motion-reduce:animate-none" />
      )}
      {!busy && n > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {teams.teams.length > 0 && (
            <div className="flex min-w-0 items-center gap-2">
              <select
                value={teamChoice}
                onChange={(e) => setTeamChoice(e.target.value)}
                aria-label={t("teams.moveToTeam")}
                className={SELECT_CLASS}
              >
                <option value={KEEP}>{t("teams.moveToTeam2")}</option>
                {teams.teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
                <option value={NO_TEAM}>{t("teams.noTeam")}</option>
              </select>
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                disabled={!teamChoice}
                onClick={() =>
                  run(
                    () => teams.setTeam(selectedIds, teamChoice === NO_TEAM ? null : teamChoice),
                    t("teams.movedTo", { people, team: teamName(teamChoice) }),
                  ).then(() => setTeamChoice(KEEP))
                }
              >
                {t("teams.move")}
              </Button>
            </div>
          )}
          {teams.labels.length > 0 && (
            <div className="flex min-w-0 items-center gap-2">
              <select
                value={labelChoice}
                onChange={(e) => setLabelChoice(e.target.value)}
                aria-label={t("teams.label")}
                className={SELECT_CLASS}
              >
                <option value={KEEP}>{t("teams.label2")}</option>
                {teams.labels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                disabled={!labelChoice}
                onClick={() =>
                  run(
                    () => teams.setLabel(selectedIds, labelChoice, true),
                    t("teams.labelAdded", { label: labelName, people }),
                  )
                }
              >
                {t("teams.add")}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="shrink-0"
                disabled={!labelChoice}
                onClick={() =>
                  run(
                    () => teams.setLabel(selectedIds, labelChoice, false),
                    t("teams.labelTook", { label: labelName, people }),
                  )
                }
              >
                {t("teams.takeOff")}
              </Button>
            </div>
          )}
          {teams.teams.length === 0 && teams.labels.length === 0 && (
            <span className="text-small text-muted-ink">{t("teams.makeATeamOrLabel")}</span>
          )}
        </div>
      )}
    </Card>
  );
}
