import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronRight, FileText, Globe, LogOut, MessageCircle } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { BottomSheet } from "@/components/shared/bottom-sheet";
import { LanguageMenu } from "@/components/shared/language-menu";
import { Modal } from "@/components/shared/modal";
import { Button } from "@/components/ui/button";
import { planById } from "@/features/plan/plan.logic";
import { usePlan } from "@/features/plan/plan.store";
import { openManagerSupportChat, supportChatAvailable } from "@/features/support/open-support-chat";
import { useT } from "@/lib/i18n/locale-context";

import { accountInitials, emailFromToken } from "../account.utils";
import { useAppStores } from "../app-store-context";

const ROW =
  "flex min-h-14 w-full items-center gap-4 px-3 py-2 text-left text-item font-normal text-foreground transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 press-row motion-reduce:transition-none";

/**
 * The round initials button on the green header, and the account sheet it
 * opens: who is signed in, the plan (primary managers only), language,
 * the legal pages, and log out. Logging out keeps its confirm step: in the
 * app it also signs the app out, so a stray tap used to cost a full sign-in
 * (QA LMM-A5).
 *
 * The sheet is a bottom sheet on the phone; from `lg` it is a popover hanging
 * under this button, right-aligned with it (the same dialog, so the same focus
 * rules and the same log out hand-off).
 */
export function AccountButton() {
  const t = useT();
  const { session } = useAppStores();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const [confirmingLogOut, setConfirmingLogOut] = useState(false);
  // A double tap on the confirm must sign out once, not twice.
  const loggedOut = useRef(false);
  // The plan is the signed-in account's own; a co-manager or remote admin
  // sees the household's, read-only, and gets no row here. Same flag the
  // plan page uses (plan.store `owner`, set in plan.actions loadMyBilling).
  // Before the real plan loads (or if it fails) `owner` is the sample's
  // `true`, so only trust it once `live`; until then the primary manager
  // still sees the row and everyone else does not.
  const { subscription, owner, live } = usePlan();
  const showPlan = live ? owner : session.adminType === "primary";
  // The confirm opens after the sheet has closed and returned focus to the
  // header button, so the dialog remembers that button as its return target.
  const pendingAction = useRef<"logout" | "chat" | null>(null);

  const name = session.currentAdmin?.name?.trim() ?? "";
  const email = emailFromToken(session.token);
  const initials = accountInitials(name, email);
  const planName = planById(subscription.planId)?.name ?? t("plan.unknownPlan");

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("dashboard.accountButton")}
        className="group grid h-11 w-11 shrink-0 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-header-green"
      >
        <span
          aria-hidden
          className="grid h-9 w-9 place-items-center rounded-full bg-apricot-tint text-small font-bold lg:h-[42px] lg:w-[42px] lg:text-item text-apricot-deep transition-[transform,background-color] group-hover:bg-white duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-hover:scale-105 group-active:scale-95 motion-reduce:transition-none motion-reduce:group-hover:scale-100 motion-reduce:group-active:scale-100"
        >
          {initials}
        </span>
      </button>

      <BottomSheet
        open={open}
        anchorRef={buttonRef}
        anchorAlign="end"
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setLegalOpen(false);
            // Escape or a backdrop tap: nothing follows.
            pendingAction.current = null;
          }
        }}
        onClosed={() => {
          if (pendingAction.current === "logout") setConfirmingLogOut(true);
          // The chat opens once the sheet is gone, so the dialog doesn't leave it inert.
          if (pendingAction.current === "chat")
            void openManagerSupportChat(session.token, t("dashboard.accountChatSupport"));
          pendingAction.current = null;
        }}
        closeLabel={t("dashboard.close")}
        tone="background"
        handle={false}
        hideTitle
        title={t("dashboard.accountButton")}
      >
        <div className="flex items-center gap-3 px-3 pb-2">
          <span
            aria-hidden
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-apricot-tint text-small font-bold text-apricot-deep"
          >
            {initials}
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            {name && <p className="truncate text-item font-bold text-foreground">{name}</p>}
            {email && <p className="truncate text-small text-muted-ink">{email}</p>}
          </div>
        </div>

        {showPlan && (
          <div className="flex items-center justify-between gap-3 px-3 py-3">
            {live && (
              <p className="min-w-0 truncate text-item font-bold text-foreground">
                {t("plan.yourPlan2", { name: planName })}
              </p>
            )}
            <Button
              asChild
              variant="apricot"
              size="sm"
              className="ml-auto shrink-0 rounded-button px-4"
            >
              <Link to="/manager/plan" onClick={() => setOpen(false)}>
                {t("dashboard.seePlans")}
              </Link>
            </Button>
          </div>
        )}

        <div className="divide-y divide-neutral-tint">
          <div className="flex min-h-14 items-center gap-4 px-3 py-1">
            <Globe className="h-5 w-5 shrink-0 text-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-item text-foreground">
              {t("dashboard.accountLanguage")}
            </span>
            <span className="flex shrink-0 items-center [&>label]:font-bold [&>label]:text-foreground">
              <LanguageMenu chevron />
            </span>
          </div>

          <div>
            <button
              type="button"
              className={ROW}
              aria-expanded={legalOpen}
              onClick={() => setLegalOpen((v) => !v)}
            >
              <FileText className="h-5 w-5 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{t("dashboard.accountPrivacyTerms")}</span>
              <ChevronRight
                className={`h-4 w-4 shrink-0 text-muted-ink transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none ${legalOpen ? "rotate-90" : ""}`}
                aria-hidden
              />
            </button>
            {legalOpen && (
              <div className="pb-1 pl-12">
                <LegalLink to="/privacy">{t("dashboard.accountPrivacyPolicy")}</LegalLink>
                <LegalLink to="/terms">{t("dashboard.accountTermsOfService")}</LegalLink>
              </div>
            )}
          </div>

          {supportChatAvailable() && (
            <button
              type="button"
              className={ROW}
              onClick={() => {
                pendingAction.current = "chat";
                setOpen(false);
              }}
            >
              <MessageCircle className="h-5 w-5 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{t("dashboard.accountChatSupport")}</span>
            </button>
          )}

          <button
            type="button"
            className={ROW}
            onClick={() => {
              // Close first (a Radix dialog leaves everything outside it
              // inert); the confirm opens from the sheet's onClosed.
              pendingAction.current = "logout";
              setOpen(false);
            }}
          >
            <LogOut className="h-5 w-5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{t("dashboard.logOut")}</span>
          </button>
        </div>
      </BottomSheet>

      {confirmingLogOut && (
        <Modal placement="center" onClose={() => setConfirmingLogOut(false)}>
          <div className="flex flex-col items-center text-center">
            <span
              aria-hidden
              className="grid h-[52px] w-[52px] place-items-center rounded-[18px] bg-apricot-tint text-accent-word"
            >
              <LogOut className="h-[18px] w-[18px]" />
            </span>
            <h3 className="mt-3 text-[1.125rem] font-bold leading-[1.1] tracking-[-0.02em] text-foreground">
              {t("dashboard.logOut2")}
            </h3>
            <div className="-mx-3.5 mt-5 lg:mx-0 text-body leading-[1.6] text-muted-ink [text-wrap:balance]">
              <p>{t("dashboard.logOutAsk")}</p>
              <p>{t("dashboard.youLlNeedYourEmail")}</p>
            </div>
          </div>
          <div className="mt-8 flex gap-2.5">
            <Button
              variant="secondary"
              className="min-h-[46px] min-w-0 flex-1 rounded-button font-bold text-foreground"
              onClick={() => setConfirmingLogOut(false)}
            >
              <span className="truncate">{t("dashboard.cancel")}</span>
            </Button>
            <Button
              className="min-h-[46px] min-w-0 flex-1 rounded-button font-bold"
              onClick={() => {
                if (loggedOut.current) return;
                loggedOut.current = true;
                session.logOut();
                navigate({ to: "/login", replace: true });
              }}
            >
              <span className="truncate">{t("dashboard.logOut")}</span>
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

function LegalLink({ to, children }: { to: "/privacy" | "/terms"; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="flex min-h-11 items-center text-body font-semibold text-header-green underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
    >
      {children}
    </Link>
  );
}
