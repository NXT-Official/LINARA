import { currentT } from "@/lib/i18n/current-t";
import { Loader2, Plus } from "lucide-react";
import { useId, useState } from "react";

import { Field } from "@/components/shared/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SELECT_CLASS } from "../teams.constants";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { useT } from "@/lib/i18n/locale-context";

const NEW_TEAM = "__new__";

/**
 * Team and labels for one helper: in the invite form, and when editing her on
 * People. A new team or label can be made right here, so organising a large
 * staff doesn't mean leaving the form. Renders nothing until
 * add-teams-and-labels.sql is applied.
 */
export function TeamLabelFields({
  teamId,
  onTeam,
  labelIds,
  onLabels,
}: {
  teamId: string | null;
  onTeam: (teamId: string | null) => void;
  labelIds: string[];
  onLabels: (labelIds: string[]) => void;
}) {
  const t = useT();
  const { teams } = useAppStores();
  const [newTeam, setNewTeam] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState<string | null>(null);
  const [busy, setBusy] = useState<"team" | "label" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const labelsHeading = useId();
  if (!teams.available) return null;

  const addTeam = async () => {
    if (!newTeam?.trim()) return;
    setBusy("team");
    setError(null);
    try {
      const team = await teams.createTeam(newTeam);
      onTeam(team.id);
      setNewTeam(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : currentT()("teams.errAddTeam"));
    } finally {
      setBusy(null);
    }
  };

  const addLabel = async () => {
    if (!newLabel?.trim()) return;
    setBusy("label");
    setError(null);
    try {
      const label = await teams.createLabel(newLabel);
      onLabels([...labelIds, label.id]);
      setNewLabel(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : currentT()("teams.errAddLabel"));
    } finally {
      setBusy(null);
    }
  };

  const toggle = (id: string) =>
    onLabels(labelIds.includes(id) ? labelIds.filter((x) => x !== id) : [...labelIds, id]);

  const input = "min-w-0 flex-1";
  const textBtn =
    "inline-flex min-h-11 shrink-0 items-center rounded-button px-2 text-body font-medium text-muted-ink transition-colors duration-150 hover:text-foreground motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2";

  return (
    <>
      <Field label={t("teams.team")}>
        {newTeam === null ? (
          <select
            value={teamId ?? ""}
            onChange={(e) => {
              if (e.target.value === NEW_TEAM) setNewTeam("");
              else onTeam(e.target.value || null);
            }}
            className={SELECT_CLASS}
          >
            <option value="">{t("teams.noTeam")}</option>
            {teams.teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            <option value={NEW_TEAM}>{t("teams.newTeam")}</option>
          </select>
        ) : (
          <div className="flex items-center gap-2">
            <Input
              autoFocus
              value={newTeam}
              onChange={(e) => setNewTeam(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void addTeam();
                }
              }}
              maxLength={40}
              placeholder={t("teams.eGKitchenGroundsMain")}
              aria-label={t("teams.newTeamSName")}
              className={input}
            />
            <Button
              type="button"
              onClick={addTeam}
              disabled={!newTeam.trim() || busy !== null}
              className="shrink-0"
            >
              {busy === "team" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
              ) : (
                t("teams.add")
              )}
            </Button>
            <button type="button" onClick={() => setNewTeam(null)} className={textBtn}>
              {t("teams.cancel")}
            </button>
          </div>
        )}
        <span className="mt-1 block text-small text-muted-ink">{t("teams.thePartOfTheHouse")}</span>
      </Field>

      {/* A group, not a Field: a <label> would pass a tap on its hint text
          to the first chip. */}
      <div role="group" aria-labelledby={labelsHeading}>
        <span id={labelsHeading} className="mb-1 block text-small font-semibold text-foreground">
          {t("teams.labels")}
        </span>
        <div className="flex flex-wrap items-center gap-x-1.5">
          {teams.labels.map((l) => {
            const on = labelIds.includes(l.id);
            return (
              <button
                key={l.id}
                type="button"
                onClick={() => toggle(l.id)}
                aria-pressed={on}
                className="group inline-flex min-h-11 items-center rounded-full py-[7px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
              >
                <span
                  className={`inline-flex min-h-[30px] items-center whitespace-nowrap rounded-full px-3.5 text-body font-medium transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-95 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
                    on
                      ? "bg-header-green text-white"
                      : "border border-neutral-tint bg-background text-foreground group-hover:border-header-green"
                  }`}
                >
                  {l.name}
                </span>
              </button>
            );
          })}
          {newLabel === null && (
            <button
              type="button"
              onClick={() => setNewLabel("")}
              className="inline-flex min-h-11 items-center gap-1 rounded-button px-2 text-body font-medium text-header-green transition-colors duration-150 hover:bg-grey-chip motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden /> {t("teams.newLabel")}
            </button>
          )}
        </div>
        {newLabel !== null && (
          <div className="mt-2 flex items-center gap-2">
            <Input
              autoFocus
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void addLabel();
                }
              }}
              maxLength={30}
              placeholder={t("teams.eGNightShiftTrainee")}
              aria-label={t("teams.newLabelSName")}
              className={input}
            />
            <Button
              type="button"
              onClick={addLabel}
              disabled={!newLabel.trim() || busy !== null}
              className="shrink-0"
            >
              {busy === "label" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
              ) : (
                t("teams.add")
              )}
            </Button>
            <button type="button" onClick={() => setNewLabel(null)} className={textBtn}>
              {t("teams.cancel")}
            </button>
          </div>
        )}
        <span className="mt-1 block text-small text-muted-ink">
          {t("teams.anythingElseWorthFilteringBy")}
        </span>
      </div>

      {error && (
        <p role="alert" className="text-small font-semibold text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
