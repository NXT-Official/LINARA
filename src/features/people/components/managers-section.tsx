import { dateLocale } from "@/lib/i18n/date-locale";
import { currentT } from "@/lib/i18n/current-t";
import { Loader2, LogOut, Plus } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Avatar } from "@/components/shared/avatar";
import { LearnMore } from "@/components/shared/help-tip";
import { Modal } from "@/components/shared/modal";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { LimitNotice } from "@/features/plan/components/plan-gate";
import { inMobileApp } from "@/lib/mobile-app";
import { Link } from "@tanstack/react-router";
import { useCanAdd } from "@/features/plan/hooks/use-can-add";
import { hasFeature } from "@/features/plan/plan.logic";
import { refreshPlan, usePlan } from "@/features/plan/plan.store";

import {
  createManagerInviteFn,
  listManagerInvitesFn,
  revokeManagerInviteFn,
} from "../household.actions";
import { adminPermSummary, adminTypeLabel, managerRoleType } from "../people.constants";
import type { Admin, ManagerInvite, ManagerRole } from "../people.types";
import {
  APRICOT_DEEP_BUTTON,
  HEADING_BUTTON,
  InviteCodeBlock,
  InviteCodeCard,
  InviteCodeRow,
  Pill,
  ROW_ACTION,
  SELECT_CLASS,
  SectionShell,
  SheetHeader,
} from "./people-ui";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

type InviteRole = Exclude<ManagerRole, "primary_manager">;
const MANAGER_ROLES: readonly InviteRole[] = ["co_manager", "remote_admin"] as const;

const whenExpires = (iso: string) =>
  new Date(iso).toLocaleDateString(dateLocale(), { month: "short", day: "numeric" });

/**
 * Who manages the household (KNOWN_GAPS O2). The primary manager invites
 * co-managers and remote managers with a code, changes roles, hands over
 * primary and removes people; anyone else can leave. The database enforces
 * all of it (add-household-managers.sql); this only offers what's allowed.
 */
export function ManagersSection() {
  const t = useT();
  const desktop = useIsDesktop();
  const { session } = useAppStores();
  const { admins, currentAdmin, multiManager, token } = session;
  const isPrimary = session.adminType === "primary";
  const [invites, setInvites] = useState<ManagerInvite[]>([]);
  const [inviting, setInviting] = useState(false);
  const [confirm, setConfirm] = useState<{
    kind: "remove" | "primary" | "leave";
    admin: Admin;
  } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const managerCheck = useCanAdd("co_managers");

  const refreshInvites = useCallback(() => {
    if (!token || !isPrimary || !multiManager) return;
    listManagerInvitesFn({ data: { token } })
      .then(setInvites)
      .catch((err) => console.error("[ManagersSection] Couldn't load codes:", err));
  }, [token, isPrimary, multiManager]);
  useEffect(refreshInvites, [refreshInvites]);

  const run = (key: string, action: () => Promise<void>, done?: string) => {
    setBusy(key);
    action()
      .then(() => {
        // The plan's count of co-managers comes from the database: a place may have opened.
        void refreshPlan();
        if (done) toast.success(done);
      })
      .catch((err: Error) => toast.error(err.message))
      .finally(() => {
        setBusy(null);
        setConfirm(null);
      });
  };

  const changeRole = (a: Admin, role: InviteRole) =>
    run(
      `role-${a.id}`,
      () => session.setManagerRole(a.id, role),
      currentT()("people.managerNowA", {
        name: a.short,
        role: adminTypeLabel[managerRoleType[role]].toLowerCase(),
      }),
    );

  const canInvite = multiManager && isPrimary;
  // The plan has no room for another co-manager: say so and point at the plan.
  const atLimit = canInvite && !managerCheck.ok && managerCheck.reason === "limit";
  const daysLeft = (iso: string) =>
    Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000));

  return (
    // Desktop: one card with the heading in it (hm-47); the rows inside bring no card.
    <SectionShell
      title={t("people.managers")}
      sub={t("people.managersSub")}
      action={
        canInvite ? (
          <Button
            type="button"
            className={`${HEADING_BUTTON} ${APRICOT_DEEP_BUTTON}`}
            onClick={() => setInviting(true)}
            disabled={!managerCheck.ok}
          >
            <Plus /> {t("people.inviteAManager")}
          </Button>
        ) : null
      }
    >
      {admins.map((a) => {
        const isYou = currentAdmin?.id === a.id;
        const confirming = confirm?.admin.id === a.id ? confirm.kind : null;
        const hasControls = multiManager && ((isPrimary && !isYou) || (isYou && !isPrimary));
        return (
          <ManagerBox key={a.id} desktop={desktop}>
            <div className="flex items-center gap-3">
              <Avatar single initials={a.initials} colorKey={a.id} size={desktop ? "lg" : "row"} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 text-[13.5px] font-bold text-foreground [overflow-wrap:anywhere] lg:text-[1rem]">
                    {a.name}
                  </span>
                  {isYou && <Pill>{t("people.you")}</Pill>}
                  <Pill tone="sage">{adminTypeLabel[a.type]}</Pill>
                </div>
                <div className="mt-0.5 text-[11.5px] text-muted-ink lg:text-[0.8125rem]">
                  {a.location}
                </div>
              </div>
            </div>
            {hasControls && (
              <div className="space-y-1 pt-2">
                <div className="text-small text-muted-ink">{adminPermSummary[a.type]}</div>

                {isPrimary && !isYou && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {confirming === "remove" ? (
                      <ConfirmInline
                        question={currentT()("people.takeOffQuestion", { name: a.short })}
                        yes={t("people.remove")}
                        busy={busy === `remove-${a.id}`}
                        onYes={() =>
                          run(
                            `remove-${a.id}`,
                            () => session.removeManager(a.id),
                            t("people.managerRemoved", { name: a.short }),
                          )
                        }
                        onNo={() => setConfirm(null)}
                      />
                    ) : confirming === "primary" ? (
                      <ConfirmInline
                        question={currentT()("people.makePrimaryQuestion", { name: a.short })}
                        yes={currentT()("people.makePrimary")}
                        busy={busy === `primary-${a.id}`}
                        onYes={() =>
                          run(`primary-${a.id}`, () =>
                            session.setManagerRole(a.id, "primary_manager"),
                          )
                        }
                        onNo={() => setConfirm(null)}
                      />
                    ) : (
                      <>
                        <label className="sr-only" htmlFor={`role-${a.id}`}>
                          {richText(t("people.sRole"), { name: a.name })}
                        </label>
                        <select
                          id={`role-${a.id}`}
                          value={a.type === "remote" ? "remote_admin" : "co_manager"}
                          disabled={busy === `role-${a.id}`}
                          onChange={(e) => changeRole(a, e.target.value as InviteRole)}
                          className={`${SELECT_CLASS} w-auto min-w-0 max-w-full`}
                        >
                          <option value="co_manager">{t("people.coManager")}</option>
                          <option value="remote_admin">{t("people.remoteAdmin")}</option>
                        </select>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="min-h-11"
                          onClick={() => setConfirm({ kind: "primary", admin: a })}
                        >
                          {t("people.makePrimary")}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={`${ROW_ACTION} text-rose-ink hover:bg-rose-chip`}
                          onClick={() => setConfirm({ kind: "remove", admin: a })}
                        >
                          {t("people.remove")}
                        </Button>
                      </>
                    )}
                  </div>
                )}

                {isYou && !isPrimary && (
                  <div className="pt-1">
                    {confirming === "leave" ? (
                      <ConfirmInline
                        question={currentT()("people.leaveQuestion")}
                        yes={t("people.leave")}
                        busy={busy === "leave"}
                        onYes={() => run("leave", () => session.leaveHousehold())}
                        onNo={() => setConfirm(null)}
                      />
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className={`${ROW_ACTION} -ml-3 text-rose-ink hover:bg-rose-chip`}
                        onClick={() => setConfirm({ kind: "leave", admin: a })}
                      >
                        <LogOut /> {t("people.leaveHousehold")}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </ManagerBox>
        );
      })}

      {canInvite && invites.length > 0 && (
        <>
          <div className="px-1 pt-1 text-small font-semibold text-muted-ink">
            {t("people.codesNotUsedYet")}
          </div>
          {invites.map((inv) => {
            const days = daysLeft(inv.expiresAt);
            const Code = desktop ? DesktopInviteCode : InviteCodeCard;
            return (
              <Code
                key={inv.id}
                title={adminTypeLabel[managerRoleType[inv.role]]}
                code={inv.code}
                expires={
                  days === 0 ? t("people.expiresToday") : t("people.expiresInDays", { count: days })
                }
              >
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className={`${ROW_ACTION} text-rose-ink hover:bg-rose-chip`}
                    onClick={() =>
                      run(
                        `revoke-${inv.id}`,
                        async () => {
                          if (!token) return;
                          await revokeManagerInviteFn({ data: { token, inviteId: inv.id } });
                          refreshInvites();
                        },
                        currentT()("people.codeCancelled"),
                      )
                    }
                    disabled={busy === `revoke-${inv.id}`}
                  >
                    {t("people.cancelCode")}
                  </Button>
                </div>
              </Code>
            );
          })}
        </>
      )}

      {atLimit && (
        <div className="flex items-center justify-between gap-3 rounded-card bg-apricot-tint px-4 py-1 text-body text-apricot-deep lg:rounded-[12px]">
          <span className="min-w-0 py-2">
            {t("people.addCoManagerNow")}
            <span className="sr-only"> {managerCheck.ok ? "" : managerCheck.message}</span>
          </span>
          <Link
            to="/manager/plan"
            className="inline-flex min-h-11 shrink-0 items-center rounded-field font-bold text-apricot-deep underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
          >
            {inMobileApp() ? t("plan.seeYourPlan") : t("people.upgradePlan")}
          </Link>
        </div>
      )}
      {canInvite && !atLimit && <LimitNotice check={managerCheck} />}

      <LearnMore
        linkLabel={t("people.learnMore")}
        body={t("people.managersLearnMore")}
        className="self-start"
      />

      {inviting && (
        <InviteManagerModal
          token={token}
          onClose={() => {
            setInviting(false);
            refreshInvites();
            // An open invite takes a co-manager's place.
            void refreshPlan();
          }}
        />
      )}
    </SectionShell>
  );
}

/** A manager's box: its own card on a phone, a plain row inside the Managers card on desktop. */
function ManagerBox({ desktop, children }: { desktop: boolean; children: ReactNode }) {
  if (desktop) return <div className="py-1">{children}</div>;
  return <Card className="px-[14.5px] py-[13px]">{children}</Card>;
}

/** One code under the managers on desktop: a row with a rule above it, not a card. */
function DesktopInviteCode(props: Parameters<typeof InviteCodeRow>[0]) {
  return (
    <div className="border-t border-neutral-tint pt-3">
      <InviteCodeRow {...props} />
    </div>
  );
}

function ConfirmInline({
  question,
  yes,
  busy,
  onYes,
  onNo,
}: {
  question: string;
  yes: string;
  busy: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  const t = useT();
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-body text-foreground">
      {question}
      <Button
        type="button"
        variant="destructive"
        size="sm"
        className="min-h-11"
        onClick={onYes}
        disabled={busy}
      >
        {busy && <Loader2 className="animate-spin motion-reduce:animate-none" />} {yes}
      </Button>
      <Button type="button" variant="outline" size="sm" className="min-h-11" onClick={onNo}>
        {t("people.keep")}
      </Button>
    </span>
  );
}

function InviteManagerModal({ token, onClose }: { token: string | null; onClose: () => void }) {
  const t = useT();
  const [role, setRole] = useState<InviteRole>("co_manager");
  const { subscription, known } = usePlan();
  // Unknown plan: don't hide the option behind a lock that may be wrong; the database enforces it.
  const remoteAllowed = !known || hasFeature(subscription, "remote_admin");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<ManagerInvite | null>(null);

  const create = () => {
    if (!token || busy) return;
    setBusy(true);
    createManagerInviteFn({ data: { token, role } })
      .then(setMade)
      .catch((err: Error) => toast.error(err.message))
      .finally(() => setBusy(false));
  };

  return (
    <Modal onClose={onClose}>
      <SheetHeader
        title={made ? t("people.shareThisCode") : t("people.inviteAManager")}
        onClose={onClose}
      />

      {made ? (
        <>
          <InviteCodeBlock code={made.code} />
          <p className="mt-4 text-body text-muted-ink">
            {richText(t("people.forAItWorksOnce"), {
              value: adminTypeLabel[managerRoleType[made.role]].toLowerCase(),
              value2: whenExpires(made.expiresAt),
              span: (
                <span className="font-semibold text-foreground">{t("people.joinWithACode")}</span>
              ),
            })}
          </p>
          <div className="mt-5">
            <Button type="button" onClick={onClose} className="w-full">
              {t("people.done")}
            </Button>
          </div>
        </>
      ) : (
        <>
          <fieldset className="mt-4 space-y-2">
            <legend className="sr-only">{t("people.theirRole")}</legend>
            {MANAGER_ROLES.map((r) => {
              const type = managerRoleType[r];
              const locked = r === "remote_admin" && !remoteAllowed;
              return (
                <label
                  key={r}
                  className={`flex items-start gap-3 rounded-field border-[1.5px] p-3 transition-[border-color,opacity] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-header-green has-[:focus-visible]:ring-offset-2 ${
                    role === r
                      ? "border-header-green bg-sage-tint/40"
                      : "border-neutral-tint bg-white"
                  } ${locked ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:border-header-green/60"}`}
                >
                  <input
                    type="radio"
                    name="manager-role"
                    value={r}
                    checked={role === r}
                    disabled={locked}
                    onChange={() => setRole(r)}
                    className="mt-1 accent-header-green"
                  />
                  <span className="min-w-0">
                    <span className="block text-item font-semibold text-foreground">
                      {adminTypeLabel[type]}
                    </span>
                    <span className="block text-small text-muted-ink">
                      {locked ? t("people.notOnYourPlan") : adminPermSummary[type]}
                    </span>
                  </span>
                </label>
              );
            })}
          </fieldset>
          <div className="mt-5 flex items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("people.cancel")}
            </Button>
            <Button type="button" onClick={create} disabled={busy}>
              {richText(t("people.makeACode"), {
                value: busy && <Loader2 className="animate-spin motion-reduce:animate-none" />,
              })}
            </Button>
          </div>
        </>
      )}
    </Modal>
  );
}
