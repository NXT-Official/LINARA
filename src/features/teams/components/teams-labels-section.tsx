import { Check, Loader2, Pencil, Plus, Tag, Trash2, Users, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { SectionBody, SectionShell } from "@/features/people/components/people-ui";
import { PlanGate } from "@/features/plan/components/plan-gate";
import { cn } from "@/lib/utils";

import { LABEL_TONES, labelToneSwatch } from "../teams.constants";
import type { Label, LabelTone, Team } from "../teams.types";
import { LabelChip } from "./label-chip";
import { useT } from "@/lib/i18n/locale-context";

/**
 * The household's teams and labels, on People: add, rename, recolour,
 * remove. Removing a team leaves its helpers on no team; removing a label
 * takes it off everyone. Read-only for a remote admin. Hidden until
 * add-teams-and-labels.sql is applied; off the plan, the lock and the upgrade.
 */
export function TeamsLabelsSection({ canEdit }: { canEdit: boolean }) {
  const t = useT();
  const { teams, invites } = useAppStores();
  const [adding, setAdding] = useState<"team" | "label" | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  if (teams.locked) return <PlanGate feature="teams_labels">{null}</PlanGate>;
  if (!teams.available) return null;

  const current = invites.invites.filter((i) => i.status !== "ended");
  const teamCount = (id: string) => current.filter((i) => i.teamId === id).length;
  const labelCount = (id: string) =>
    current.filter((i) => (teams.labelIdsByHelper.get(i.id) ?? []).includes(id)).length;

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("common.couldntSaveThat"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!draft.trim() || !adding) return;
    const ok = await run(() =>
      adding === "team" ? teams.createTeam(draft) : teams.createLabel(draft),
    );
    if (ok) {
      setDraft("");
      setAdding(null);
    }
  };

  const empty = teams.teams.length === 0 && teams.labels.length === 0;

  return (
    <SectionShell
      title={t("teams.teamsAndLabels")}
      sub={t("teams.teamsAndLabelsHelp")}
      headingClassName="pt-4"
      reserveSub
    >
      {/* Desktop: the rows keep their 12px sides and 56px height as in Stations and Places;
          the list reaches 12px past the card's padding so they line up with the heading. */}
      <SectionBody className={cn(!empty && "lg:p-0")} desktopClassName={cn(!empty && "-mx-3")}>
        {empty && (
          <p className="mt-2 text-body text-muted-ink lg:mt-0">{t("teams.noTeamsOrLabelsYet")}</p>
        )}

        {teams.teams.length > 0 && (
          <div className="mt-2 lg:mt-0">
            <h3 className="text-small font-semibold text-muted-ink lg:px-3 lg:pt-3">
              {t("teams.teams")}
            </h3>
            <ul className="divide-y divide-neutral-tint">
              {teams.teams.map((t) => (
                <TeamRow
                  key={t.id}
                  team={t}
                  count={teamCount(t.id)}
                  canEdit={canEdit}
                  busy={busy}
                  onRename={(name) => run(() => teams.renameTeam(t.id, name))}
                  onDelete={() => run(() => teams.deleteTeam(t.id))}
                />
              ))}
            </ul>
          </div>
        )}

        {teams.labels.length > 0 && (
          <div className="mt-2 lg:mt-0">
            <h3 className="text-small font-semibold text-muted-ink lg:px-3 lg:pt-3">
              {t("teams.labels")}
            </h3>
            <ul className="divide-y divide-neutral-tint">
              {teams.labels.map((l) => (
                <LabelRow
                  key={l.id}
                  label={l}
                  count={labelCount(l.id)}
                  canEdit={canEdit}
                  busy={busy}
                  onSave={(name, tone) => run(() => teams.updateLabel(l.id, name, tone))}
                  onDelete={() => run(() => teams.deleteLabel(l.id))}
                />
              ))}
            </ul>
          </div>
        )}

        {canEdit &&
          (adding ? (
            <div className={cn("mt-3 flex items-center gap-2", !empty && "lg:m-0 lg:p-3")}>
              <Input
                autoFocus
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void add();
                  if (e.key === "Escape") setAdding(null);
                }}
                maxLength={adding === "team" ? 40 : 30}
                placeholder={adding === "team" ? t("teams.egKitchen") : t("teams.egNightShift")}
                aria-label={adding === "team" ? t("teams.newTeamSName") : t("teams.newLabelSName")}
                className="min-w-0 flex-1"
              />
              <Button
                type="button"
                onClick={add}
                disabled={!draft.trim() || busy}
                className="shrink-0"
              >
                {busy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                ) : (
                  t("teams.add")
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setAdding(null)}
                className="shrink-0"
              >
                {t("teams.cancel")}
              </Button>
            </div>
          ) : (
            <div
              className={cn(
                "mt-3 flex flex-wrap items-center justify-start gap-2 lg:flex-nowrap",
                !empty &&
                  "lg:mx-3 lg:mb-0 lg:mt-0 lg:border-t lg:border-neutral-tint lg:px-0 lg:py-3",
              )}
            >
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDraft("");
                  setAdding("team");
                }}
              >
                <Plus aria-hidden /> {t("teams.newTeam2")}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setDraft("");
                  setAdding("label");
                }}
              >
                <Plus aria-hidden /> {t("teams.newLabel")}
              </Button>
            </div>
          ))}
      </SectionBody>
    </SectionShell>
  );
}

const iconBtn =
  "grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted-ink transition-[color,background-color,transform] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-grey-chip hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100";

/** A display row. Desktop: 56px tall with 12px sides and a 36px leading icon, as in Stations and Places. */
const ROW =
  "flex min-h-11 flex-wrap items-center gap-x-2 py-1 lg:min-h-14 lg:gap-x-3 lg:px-3 lg:py-2";
const LEAD =
  "hidden size-9 shrink-0 place-items-center rounded-field bg-grey-chip text-muted-ink lg:grid [&>svg]:size-4";

const textBtn =
  "inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-button px-2 text-body font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none";

function TeamRow({
  team,
  count,
  canEdit,
  busy,
  onRename,
  onDelete,
}: {
  team: Team;
  count: number;
  canEdit: boolean;
  busy: boolean;
  onRename: (name: string) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(team.name);
  const [confirming, setConfirming] = useState(false);

  if (editing) {
    return (
      <li className="flex items-center gap-2 py-1.5 lg:px-3">
        <Input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          aria-label={t("teams.renameItem", { name: team.name })}
          className="min-w-0 flex-1"
        />
        <button
          type="button"
          aria-label={t("teams.saveName")}
          disabled={busy || !name.trim()}
          onClick={async () => {
            if (await onRename(name)) setEditing(false);
          }}
          className={iconBtn}
        >
          <Check className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label={t("teams.cancel")}
          onClick={() => {
            setName(team.name);
            setEditing(false);
          }}
          className={iconBtn}
        >
          <X className="h-4 w-4" />
        </button>
      </li>
    );
  }

  return (
    <li className={ROW}>
      <span aria-hidden className={LEAD}>
        <Users />
      </span>
      <span className="min-w-0 flex-1 truncate text-item font-semibold text-foreground lg:text-card-title lg:font-bold">
        {team.name}
      </span>
      <span className="shrink-0 text-small text-muted-ink tabular-nums">
        {t("teams.helperCount", { count })}
      </span>
      {canEdit &&
        (confirming ? (
          <span className="flex w-full shrink-0 flex-wrap items-center justify-end gap-x-2 sm:w-auto">
            <span className="text-small text-muted-ink">
              {t("teams.removeTeamConfirm", {
                extra: count > 0 ? t("teams.goToNoTeam", { count }) : "",
              })}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={onDelete}
              className={`${textBtn} bg-destructive text-destructive-foreground hover:bg-destructive/90`}
            >
              {t("teams.remove")}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className={`${textBtn} text-header-green hover:bg-grey-chip`}
            >
              {t("teams.keep")}
            </button>
          </span>
        ) : (
          <>
            <button
              type="button"
              aria-label={t("teams.renameItem", { name: team.name })}
              onClick={() => setEditing(true)}
              className={iconBtn}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={t("teams.removeItem", { name: team.name })}
              onClick={() => setConfirming(true)}
              className={iconBtn}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        ))}
    </li>
  );
}

function LabelRow({
  label,
  count,
  canEdit,
  busy,
  onSave,
  onDelete,
}: {
  label: Label;
  count: number;
  canEdit: boolean;
  busy: boolean;
  onSave: (name: string, tone: LabelTone) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(label.name);
  const [tone, setTone] = useState<LabelTone>(label.tone);
  const [confirming, setConfirming] = useState(false);

  if (editing) {
    return (
      <li className="space-y-1 py-1.5 lg:px-3">
        <div className="flex items-center gap-2">
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={30}
            aria-label={t("teams.renameItem", { name: label.name })}
            className="min-w-0 flex-1"
          />
          <button
            type="button"
            aria-label={t("teams.saveLabel")}
            disabled={busy || !name.trim()}
            onClick={async () => {
              if (await onSave(name, tone)) setEditing(false);
            }}
            className={iconBtn}
          >
            <Check className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label={t("teams.cancel")}
            onClick={() => {
              setName(label.name);
              setTone(label.tone);
              setEditing(false);
            }}
            className={iconBtn}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div
          className="flex flex-wrap items-center"
          role="radiogroup"
          aria-label={t("teams.colour")}
        >
          {LABEL_TONES.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={tone === t}
              aria-label={t}
              onClick={() => setTone(t)}
              className="group grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              <span
                className={`block h-7 w-7 rounded-full ring-offset-2 ring-offset-card transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-active:scale-90 motion-reduce:transition-none motion-reduce:group-active:scale-100 ${
                  tone === t ? "ring-2 ring-header-green" : "ring-1 ring-neutral-tint"
                }`}
                style={{ backgroundColor: labelToneSwatch[t] }}
              />
            </button>
          ))}
        </div>
      </li>
    );
  }

  return (
    <li className={ROW}>
      <span aria-hidden className={LEAD}>
        <Tag />
      </span>
      <span className="flex min-w-0 flex-1">
        <LabelChip label={label} />
      </span>
      <span className="shrink-0 text-small text-muted-ink tabular-nums">
        {t("teams.helperCount", { count })}
      </span>
      {canEdit &&
        (confirming ? (
          <span className="flex w-full shrink-0 flex-wrap items-center justify-end gap-x-2 sm:w-auto">
            <span className="text-small text-muted-ink">{t("teams.removeFromEveryone")}</span>
            <button
              type="button"
              disabled={busy}
              onClick={onDelete}
              className={`${textBtn} bg-destructive text-destructive-foreground hover:bg-destructive/90`}
            >
              {t("teams.remove")}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className={`${textBtn} text-header-green hover:bg-grey-chip`}
            >
              {t("teams.keep")}
            </button>
          </span>
        ) : (
          <>
            <button
              type="button"
              aria-label={t("teams.editItem", { name: label.name })}
              onClick={() => setEditing(true)}
              className={iconBtn}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-label={t("teams.removeItem", { name: label.name })}
              onClick={() => setConfirming(true)}
              className={iconBtn}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </>
        ))}
    </li>
  );
}
