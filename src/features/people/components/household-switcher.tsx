import { currentT } from "@/lib/i18n/current-t";
import { Check, ChevronDown, ChevronRight, Home, KeyRound, Loader2, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { BottomSheet } from "@/components/shared/bottom-sheet";
import { Field } from "@/components/shared/field";
import { LogoMark } from "@/components/shared/logo";
import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppStores } from "@/features/dashboard/app-store-context";
import { LimitNotice } from "@/features/plan/components/plan-gate";
import { useCanAdd } from "@/features/plan/hooks/use-can-add";

import { lookupManagerInviteFn } from "../household.actions";
import { adminTypeLabel, managerRoleType } from "../people.constants";
import { clearPendingCode, readPendingCode } from "../pending-invite";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * Which household you're in, and the others you manage (KNOWN_GAPS O2). One
 * active household per account: picking another moves the account there,
 * and the dashboard reloads for it. The pill sits in the green header and
 * opens the "Your households" sheet. Before add-household-managers.sql is
 * applied (or while the list loads) there is nothing to switch to, so the
 * pill still names the household and your role but is not a button.
 */
export function HouseholdSwitcher() {
  const t = useT();
  const { session } = useAppStores();
  const [dialog, setDialog] = useState<"new" | "join" | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const pillRef = useRef<HTMLButtonElement>(null);
  const [switching, setSwitching] = useState<string | null>(null);
  // State lands a render late; a double tap fires twice before it does.
  const switchingRef = useRef(false);
  // A code from sign-up, on an account the email already had: join with it
  // here. Joining or cancelling forgets it.
  const [pending, setPending] = useState("");
  // Opened from the sheet's onClosed, once focus is back on the pill, so the
  // dialog remembers the pill as its return target.
  const pendingDialog = useRef<"new" | "join" | null>(null);
  useEffect(() => {
    const code = readPendingCode();
    if (!code) return;
    setPending(code);
    setDialog("join");
  }, []);
  const closeJoin = () => {
    clearPendingCode();
    setPending("");
    setDialog(null);
  };
  const join = async (code: string) => {
    await session.joinHousehold(code);
    clearPendingCode();
  };

  const current = session.households.find((h) => h.isCurrent);
  // Until the list is read the name is unknown: a bar of the name's line, not
  // the word "Household" that then changes to the real name (and width).
  const nameKnown = !!current || !!session.householdName || session.householdsLoaded !== false;
  const name = current?.name ?? session.householdName ?? t("people.household");
  const role = current
    ? adminTypeLabel[managerRoleType[current.role]]
    : session.adminType
      ? adminTypeLabel[session.adminType]
      : "";

  if (!session.multiManager || session.households.length === 0) {
    return <HouseholdPill name={name} role={role} nameKnown={nameKnown} />;
  }
  const canStartHousehold = session.households.some((h) => h.role === "primary_manager");

  const pick = (id: string) => {
    setSheetOpen(false);
    if (id === current?.id || switchingRef.current) return;
    switchingRef.current = true;
    setSwitching(id);
    // On success the page reloads, so it stays busy; on failure it frees up again.
    session.switchHousehold(id).catch((err: Error) => {
      switchingRef.current = false;
      setSwitching(null);
      toast.error(err.message);
    });
  };
  const open = (which: "new" | "join") => {
    if (switchingRef.current) return;
    pendingDialog.current = which;
    setSheetOpen(false);
  };

  return (
    <>
      <HouseholdPill
        name={name}
        role={role}
        busy={!!switching}
        buttonRef={pillRef}
        ariaLabel={t("people.householdSwitchAria", {
          name: current?.name ?? t("people.chooseOne"),
        })}
        onClick={() => setSheetOpen(true)}
      />
      <BottomSheet
        open={sheetOpen}
        anchorRef={pillRef}
        anchorAlign="start"
        onOpenChange={(next) => {
          setSheetOpen(next);
          // Escape or a backdrop tap: nothing follows.
          if (!next) pendingDialog.current = null;
        }}
        onClosed={() => {
          const which = pendingDialog.current;
          pendingDialog.current = null;
          if (which) setDialog(which);
        }}
        closeLabel={t("dashboard.close")}
        title={richText(t("dashboard.householdsTitle"), {
          word: <span className="text-accent-word">{t("dashboard.householdsAccent")}</span>,
        })}
        description={t("dashboard.householdsSubtitle")}
      >
        <ul className="mt-4 space-y-2">
          {session.households.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                onClick={() => pick(h.id)}
                disabled={!!switching}
                aria-current={h.isCurrent ? "true" : undefined}
                className={`flex min-h-14 w-full items-center gap-3 rounded-[14px] p-3 text-left transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 press-row disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none ${
                  h.isCurrent
                    ? "border-[1.5px] border-header-green bg-sage-tint/40"
                    : "border border-neutral-tint bg-white hover:border-header-green/50 hover:bg-background"
                }`}
              >
                <span
                  aria-hidden
                  className={`grid h-10 w-10 shrink-0 place-items-center rounded-[10px] text-header-green ${
                    h.isCurrent ? "bg-sage-tint" : "bg-grey-chip"
                  }`}
                >
                  <Home className="h-5 w-5" />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-item font-bold text-foreground">{h.name}</span>
                  <span className="truncate text-small text-muted-ink">
                    {adminTypeLabel[managerRoleType[h.role]]}
                  </span>
                </span>
                {h.isCurrent && (
                  <>
                    <span className="sr-only">{t("dashboard.currentHousehold")}</span>
                    <span
                      aria-hidden
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-header-green text-white"
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={3} />
                    </span>
                  </>
                )}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-3 divide-y divide-neutral-tint">
          {/* Only a primary manager starts one (restrict-create-household.sql, O49). */}
          {canStartHousehold && (
            <ActionRow
              icon={<Plus className="h-5 w-5 text-muted-ink" />}
              holder="bg-grey-chip"
              label={t("dashboard.createNewHousehold")}
              disabled={!!switching}
              onClick={() => open("new")}
            />
          )}
          <ActionRow
            icon={<KeyRound className="h-5 w-5 text-apricot-deep" />}
            holder="bg-apricot-tint"
            label={t("people.joinWithACode")}
            disabled={!!switching}
            onClick={() => open("join")}
          />
        </div>
      </BottomSheet>

      {dialog === "new" && <NewHouseholdModal onClose={() => setDialog(null)} />}
      {dialog === "join" && (
        <Modal onClose={closeJoin}>
          <DialogHeader title={t("people.joinAHousehold")} onClose={closeJoin} />
          <p className="mt-1 text-body text-muted-ink">{t("people.enterTheCodeItsPrimary")}</p>
          <JoinHouseholdForm
            token={session.token}
            onJoin={join}
            initialCode={pending}
            onCancel={closeJoin}
          />
        </Modal>
      )}
    </>
  );
}

/** The household name and your role, on the green header. A button only when it can switch. */
function HouseholdPill({
  name,
  role,
  nameKnown = true,
  busy = false,
  ariaLabel,
  buttonRef,
  onClick,
}: {
  name: string;
  role: string;
  nameKnown?: boolean;
  busy?: boolean;
  ariaLabel?: string;
  buttonRef?: React.Ref<HTMLButtonElement>;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span
        aria-hidden
        className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-header-green-deep"
      >
        <LogoMark className="h-8 w-8" onHeader />
      </span>
      <span className="flex min-w-0 flex-1 flex-col text-left">
        {nameKnown ? (
          <span className="truncate text-switcher font-bold text-white">{name}</span>
        ) : (
          <span aria-hidden className="text-switcher font-bold">
            <span className="inline-block h-[0.75em] w-28 rounded-[6px] bg-white/20 align-middle" />
          </span>
        )}
        {role && <span className="truncate text-small text-white/75">{role}</span>}
      </span>
      {onClick &&
        (busy ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-white motion-reduce:animate-none" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-white" aria-hidden />
        ))}
    </>
  );
  const base =
    "flex min-h-11 min-w-0 max-w-full items-center gap-2.5 rounded-[14px] bg-white/10 p-1.5 pr-3 lg:rounded-[13px] lg:border lg:border-white/15";
  if (!onClick) return <div className={base}>{body}</div>;
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-busy={busy}
      className={`${base} cursor-pointer transition-[transform,background-color] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green active:scale-[0.98] motion-reduce:transition-none`}
    >
      {body}
    </button>
  );
}

function ActionRow({
  icon,
  holder,
  label,
  disabled = false,
  onClick,
}: {
  icon: ReactNode;
  holder: string;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-60 transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-grey-chip/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 press-row motion-reduce:transition-none"
    >
      <span
        aria-hidden
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-[12px] ${holder}`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate text-item font-bold text-foreground">{label}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-ink" aria-hidden />
    </button>
  );
}

function DialogHeader({ title, onClose }: { title: string; onClose: () => void }) {
  const t = useT();
  return (
    <div className="flex items-start justify-between gap-3">
      <h3 className="text-card-title text-foreground">{title}</h3>
      <button
        onClick={onClose}
        aria-label={t("people.close")}
        className="-mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-ink transition-colors duration-200 hover:bg-grey-chip focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:bg-neutral-tint motion-reduce:transition-none"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

function NewHouseholdModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const { session } = useAppStores();
  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const error = tried && !name.trim() ? currentT()("people.giveName") : null;

  const householdCheck = useCanAdd("households");

  const create = () => {
    setTried(true);
    if (!name.trim() || !householdCheck.ok) return;
    setBusy(true);
    session.createHousehold(name.trim()).catch((err: Error) => {
      setBusy(false);
      toast.error(err.message);
    });
  };

  return (
    <Modal onClose={onClose}>
      <DialogHeader title={t("people.newHousehold")} onClose={onClose} />
      <p className="mt-1 text-body text-muted-ink">{t("people.aSecondHomeOrYour")}</p>
      <LimitNotice check={householdCheck} className="mt-4" />
      <div className="mt-4">
        <Field label={t("people.householdName")} error={error}>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && create()}
            placeholder={t("people.eGLolaSHouse")}
            aria-invalid={!!error}
          />
        </Field>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>
          {t("people.cancel")}
        </Button>
        <Button onClick={create} disabled={busy || !householdCheck.ok}>
          {richText(t("people.createHousehold2"), {
            value: busy && <Loader2 className="h-4 w-4 animate-spin" />,
          })}
        </Button>
      </div>
    </Modal>
  );
}

/**
 * Join a household with a manager invite code. `askName`: a new account,
 * which has no profile yet, says what to call it. Used inside the dashboard
 * and on the sign-in page's setup screen, which has its own session.
 */
export function JoinHouseholdForm({
  token,
  onJoin,
  askName = false,
  initialCode = "",
  onCancel,
}: {
  token: string | null;
  /** Joins, then reloads into that household. */
  onJoin: (code: string, fullName?: string) => Promise<void>;
  askName?: boolean;
  initialCode?: string;
  onCancel?: () => void;
}) {
  const t = useT();
  const [code, setCode] = useState(initialCode);
  const [fullName, setFullName] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<
    { householdName: string; role: string; invitedBy: string | null } | "invalid" | null
  >(null);

  const cleaned = code.replace(/\s/g, "").toUpperCase();
  // Look the code up once it's whole, to say where it leads before joining.
  useEffect(() => {
    setPreview(null);
    if (cleaned.length !== 8 || !token) return;
    let cancelled = false;
    lookupManagerInviteFn({ data: { token, code: cleaned } })
      .then((found) => {
        if (cancelled) return;
        setPreview(
          found
            ? {
                householdName: found.householdName,
                role: adminTypeLabel[managerRoleType[found.role]],
                invitedBy: found.invitedBy,
              }
            : "invalid",
        );
      })
      .catch(() => !cancelled && setPreview(null));
    return () => {
      cancelled = true;
    };
  }, [cleaned, token]);

  const errors = {
    code: tried && cleaned.length !== 8 ? currentT()("people.codeEight") : null,
    name: tried && askName && !fullName.trim() ? currentT()("people.tellName") : null,
  };

  const join = () => {
    setTried(true);
    if (cleaned.length !== 8 || (askName && !fullName.trim())) return;
    setBusy(true);
    onJoin(cleaned, askName ? fullName.trim() : undefined).catch((err: Error) => {
      setBusy(false);
      toast.error(err.message);
    });
  };

  return (
    <div className="mt-4 space-y-3">
      {askName && (
        <Field label={t("people.yourName")} error={errors.name}>
          <Input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder={t("people.eGTinaReyes")}
            aria-invalid={!!errors.name}
          />
        </Field>
      )}
      <Field label={t("people.inviteCode")} error={errors.code}>
        <Input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && join()}
          placeholder={t("people.8LettersAndNumbers")}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={!!errors.code}
          className="font-mono uppercase tracking-widest"
        />
      </Field>
      {preview === "invalid" && (
        <p role="status" className="text-small font-semibold text-destructive">
          {t("people.thatCodeIsnTValid")}
        </p>
      )}
      {preview && preview !== "invalid" && (
        <p role="status" className="rounded-field bg-sage-tint px-3 py-2 text-body text-foreground">
          {richText(preview.invitedBy ? t("people.previewAsRoleFrom") : t("people.previewAsRole"), {
            household: <span className="font-semibold">{preview.householdName}</span>,
            role: preview.role,
            invitedBy: preview.invitedBy,
          })}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-1">
        {onCancel && (
          <Button variant="outline" onClick={onCancel}>
            {t("people.cancel")}
          </Button>
        )}
        <Button onClick={join} disabled={busy}>
          {richText(t("people.joinHousehold2"), {
            value: busy && <Loader2 className="h-4 w-4 animate-spin" />,
          })}
        </Button>
      </div>
    </div>
  );
}
