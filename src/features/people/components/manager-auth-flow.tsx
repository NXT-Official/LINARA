import { currentT } from "@/lib/i18n/current-t";
import { Link, useNavigate } from "@tanstack/react-router";
import { AlertCircle, Home, KeyRound, Loader2, Mail, Smartphone, UserRound } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { isEmailFormat } from "@/lib/email-format";
import { openAppScreen } from "@/lib/mobile-app";
import { safeReturnPath } from "@/lib/return-path";

import { useSession } from "../hooks/use-session";
import { ExistingAccountError } from "../people.auth";
import { clearPendingCode, readPendingCode, savePendingCode } from "../pending-invite";
import {
  AuthButton,
  AuthField,
  AuthFrame,
  AuthInput,
  AuthNotice,
  ChoiceRow,
  PasswordField,
  SwitchRow,
} from "./auth-frame";
import { JoinHouseholdForm } from "./household-switcher";
import { useT } from "@/lib/i18n/locale-context";
import { textParts } from "@/lib/i18n/instance";
import { richText } from "@/lib/i18n/rich-text";

/** The steps of /signup after "Which one are you?", each its own `?step=`. */
export const SIGNUP_STEPS = ["household", "join", "kasambahay"] as const;
export type SignupStep = (typeof SIGNUP_STEPS)[number];

/**
 * Full-page manager log in (/login) and sign up (/signup). Not mounted under
 * `_app` (no AppStoreProvider there yet, since there's no session to build
 * one from), so this owns its own `useSession()` call rather than reading one
 * from context -- after a successful auth, navigating into `/manager/*`
 * mounts `_app.tsx` fresh, which builds its own session that re-resolves
 * from the same localStorage tokens this flow just wrote.
 *
 * The sign-up step lives in the URL, not in state, so the browser's Back
 * returns to the previous step. Steps share this one mounted component, so
 * what was typed survives going back and forth.
 */
export function ManagerAuthFlow({
  page,
  step,
  confirmationSent = false,
  returnTo,
}: {
  page: "login" | "signup";
  step?: SignupStep;
  confirmationSent?: boolean;
  /** The manager page to land on once signed in (F6); Today when missing or unsafe. */
  returnTo?: string;
}) {
  const t = useT();
  const session = useSession();
  const navigate = useNavigate();

  // One flow for everyone: sign in, or create an account after saying
  // which kind. A kasambahay's Linara is the app; the web says so.
  const [helperSignedIn, setHelperSignedIn] = useState(false);
  const mode: Mode =
    page === "login"
      ? helperSignedIn
        ? "kasambahay-signed-in"
        : "login"
      : step === "kasambahay"
        ? "kasambahay"
        : step
          ? "signup"
          : "choose";
  // Sign-up joining a household that already exists, with its code.
  const withCode = step === "join";
  // Inside the app (QA LMM-A6), its own sign-in, chooser and kasambahay
  // onboarding stand in for these pages: there is one of each, the app's.
  const goToStep = (next?: SignupStep) => {
    if (!next && openAppScreen("create-account")) return;
    if (next === "kasambahay" && openAppScreen("kasambahay")) return;
    navigate({ to: "/signup", search: next ? { step: next } : {} });
  };
  const goToLogin = () => {
    if (!openAppScreen("sign-in")) navigate({ to: "/login" });
  };

  const [fullName, setFullName] = useState("");
  const [householdName, setHouseholdName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [sending, setLoading] = useState(false);
  // Once signed in the form stays locked until the app opens.
  const loading = sending || session.status === "authed";
  const [confirmationPending, setConfirmationPending] = useState(confirmationSent);
  const [inviteCode, setInviteCode] = useState("");
  // Sign-up hit an account the email already had: say so, and offer log in.
  const [existingAccount, setExistingAccount] = useState(false);
  // The setup screen: join one instead of starting one.
  const [joining, setJoining] = useState(false);
  useEffect(() => {
    if (session.status === "needs_bootstrap" && readPendingCode()) setJoining(true);
  }, [session.status]);

  const joinAndForget = async (code: string, name?: string) => {
    await session.joinHousehold(code, name);
    clearPendingCode();
  };

  // Signed in (already, or just now): into the app, on the page she asked for
  // if it is one of ours (checked again here, whoever passed it), else Today.
  // Replace, so Back from the app goes to wherever the visitor came from, not
  // to this form.
  const target = safeReturnPath(returnTo);
  useEffect(() => {
    if (session.status !== "authed") return;
    if (target) navigate({ href: target, replace: true });
    else navigate({ to: "/manager/pass", replace: true });
  }, [session.status, navigate, target]);

  // The form someone signed in from stays on screen, so it can slide away when
  // the app opens (lib/motion/public-motion). Someone already signed in never
  // had one: they see the spinner.
  const lastForm = useRef<"anon" | "needs_bootstrap" | null>(null);
  useEffect(() => {
    if (session.status === "anon" || session.status === "needs_bootstrap") {
      lastForm.current = session.status;
    }
  }, [session.status]);
  const form = session.status === "authed" ? lastForm.current : session.status;

  // One request at a time even when Enter and a click land before a render.
  // Taken only once the checks pass, so a refused form can be fixed and sent again.
  const inFlight = useRef(false);
  const onFormSubmit = (run: () => Promise<void>) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void run();
  };

  const submit = async () => {
    if (!email.trim() || !password.trim()) {
      toast.error(t("people.kumpletuhinMunaAngEmailAt"));
      return;
    }
    // Caught here so a typo never reaches the server (rate limit, raw error text).
    if (!isEmailFormat(email)) {
      toast.error(t("people.mukhangMaliAngEmailTingnan"));
      return;
    }
    if (mode === "signup") {
      // eslint-disable-next-line security/detect-possible-timing-attacks -- Client-side double-entry check.
      if (password !== confirmPassword) {
        toast.error(t("people.hindiMagkatugmaAngPasswords"));
        return;
      }
      if (password.length < 6) {
        toast.error(t("people.dapatMayKahitAnim6"));
        return;
      }
      if (withCode && inviteCode.replace(/\s/g, "").length !== 8) {
        toast.error(t("people.theInviteCodeIs8"));
        return;
      }
    }

    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      if (mode === "signup") {
        // Just the account here. Name, and the household to start or join,
        // are asked once, on "Finish setting up" at first login (QA LMM-A2).
        // A code waits there for it; no code means start one, so an old
        // one from an earlier try mustn't open the join form instead. An
        // account the email already had joins with it from the dashboard.
        if (withCode) {
          savePendingCode(inviteCode.replace(/\s/g, "").toUpperCase());
        } else {
          clearPendingCode();
        }
        const result = await session.signUp({ email: email.trim(), password });
        if (result === "confirmation_pending") {
          toast.info(t("people.nagpadalaKamiNgConfirmationLink2"));
          if (!openAppScreen("sign-in", "confirm-email")) {
            navigate({ to: "/login", search: { sent: true } });
          }
          return;
        }
        if (result === "helper") {
          toast.info(t("people.kasambahayAccountAngEmailNa"));
          goToStep("kasambahay");
          return;
        }
        if (result === "authed") toast.success(t("people.welcomeBack2"));
      } else {
        const result = await session.logIn({ email: email.trim(), password });
        if (result === "confirmation_pending") {
          setConfirmationPending(true);
          toast.info(t("people.hindiPaNaConfirmAng"));
          return;
        }
        if (result === "helper") {
          setHelperSignedIn(true);
          return;
        }
        if (result === "needs_bootstrap") {
          toast.success(t("people.nakaConfirmNaKumpletuhinNa"));
          return;
        }
        toast.success(t("people.welcomeBack2"));
      }
    } catch (err) {
      if (err instanceof ExistingAccountError) {
        setExistingAccount(true);
        return;
      }
      console.error(err);
      const message = err instanceof Error ? err.message : currentT()("people.errGeneric");
      toast.error(message);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  };

  const submitBootstrap = async () => {
    if (!fullName.trim()) {
      toast.error(t("people.ilagayAngIyongPangalan"));
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      await session.finishBootstrap({
        fullName: fullName.trim(),
        householdName: householdName.trim() || undefined,
      });
      toast.success(t("people.taposNaNagawaNaAng"));
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : currentT()("people.errGeneric");
      toast.error(message);
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  };

  if (form === "loading" || form === null) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-header-green" />
      </div>
    );
  }

  if (form === "needs_bootstrap") {
    return (
      <AuthFrame
        title={joining ? t("people.joinAHousehold") : t("people.finishSettingUp")}
        hint={joining ? t("people.enterPrimaryCode") : t("people.setUpNameAndHousehold")}
      >
        {joining ? (
          <div className="mt-3.5">
            <JoinHouseholdForm
              token={session.token}
              onJoin={joinAndForget}
              askName
              initialCode={readPendingCode()}
            />
          </div>
        ) : (
          <form noValidate onSubmit={onFormSubmit(submitBootstrap)}>
            <AuthField label={t("people.yourName")}>
              {(id) => (
                <AuthInput
                  id={id}
                  disabled={loading}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={t("people.eGBenSantos")}
                  autoComplete="name"
                  icon={<UserRound />}
                />
              )}
            </AuthField>
            <AuthField label={t("people.householdNameOptional")}>
              {(id) => (
                <AuthInput
                  id={id}
                  disabled={loading}
                  value={householdName}
                  onChange={(e) => setHouseholdName(e.target.value)}
                  placeholder={t("people.eGSantosHousehold")}
                  autoComplete="organization"
                  icon={<Home />}
                />
              )}
            </AuthField>
            <AuthButton type="submit" disabled={loading || !fullName.trim()}>
              {loading ? (
                <>
                  <Loader2 className="animate-spin" /> {t("people.settingUp")}
                </>
              ) : (
                t("people.finishSetup")
              )}
            </AuthButton>
          </form>
        )}
        <SwitchRow
          onClick={() => setJoining(!joining)}
          action={joining ? t("people.settingUpNewGoBack") : t("people.joiningUseCode")}
        />
        {/* The one way off this screen: in the app it also signs the app
              out, back to its own sign-in (app/manager.tsx). */}
        <button
          type="button"
          disabled={loading}
          onClick={session.logOut}
          className="mb-1 min-h-11 w-full rounded-button text-center text-small text-muted-ink underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 disabled:opacity-60"
        >
          {t("people.notYouLogOut")}
        </button>
      </AuthFrame>
    );
  }

  if (mode === "choose") {
    return (
      <AuthFrame
        title={t("people.authTitleCreate")}
        accent={t("people.authWordCreate")}
        hint={t("people.whichOneAreYou")}
        legal
      >
        <div className="mt-[22px] space-y-3">
          <ChoiceRow
            icon={<Home className="size-[18px]" />}
            tone="sage"
            title={t("people.iRunAHousehold")}
            body={t("people.authHouseholdBody")}
            onClick={() => goToStep("household")}
          />
          <ChoiceRow
            icon={<UserRound className="size-[18px]" />}
            tone="apricot"
            title={t("people.authMemberTitle")}
            body={t("people.authMemberBody")}
            onClick={() => goToStep("kasambahay")}
          />
        </div>
        <div className="mt-3">
          <SwitchRow
            question={t("people.authHaveAccount")}
            action={t("people.authSignIn")}
            onClick={goToLogin}
          />
        </div>
      </AuthFrame>
    );
  }

  if (mode === "kasambahay") {
    // A household member's Linara is the app: this screen says so (hm-05).
    return (
      <AuthFrame
        title={t("people.kasambahayOneTitle")}
        accent={t("people.kasambahayOneAccent")}
        accentOnNewLine
        icon={
          <span
            aria-hidden
            className="grid size-[53px] place-items-center rounded-[18px] bg-apricot-tint text-accent-word"
          >
            <Smartphone className="size-5" />
          </span>
        }
        hint={t("people.kasambahayOneBody")}
      >
        <AuthButton asChild className="mt-7">
          <a
            href="linaramobile://sign-in"
            onClick={(e) => {
              if (openAppScreen("kasambahay")) e.preventDefault();
            }}
          >
            <Smartphone /> {t("people.buksanAngLinaraApp")}
          </a>
        </AuthButton>
        <p className="mt-3 text-center text-body text-muted-ink">
          {richText(t("people.kasambahayNoAccess"), {
            bold: <strong className="font-bold">{t("people.kasambahayNoAccessBold")}</strong>,
          })}
        </p>
        <SwitchRow onClick={goToLogin} action={t("people.backToSignIn")} />
      </AuthFrame>
    );
  }

  if (mode === "kasambahay-signed-in") {
    return (
      <AuthFrame
        title={t("people.kasambahayLinaraInApp")}
        accent={t("people.kasambahayLinaraInAppAccent")}
        icon={
          <span
            aria-hidden
            className="grid size-[53px] place-items-center rounded-[18px] bg-apricot-tint text-accent-word"
          >
            <Smartphone className="size-5" />
          </span>
        }
        hint={t("people.kasambahayAccountSignInApp")}
      >
        <AuthButton asChild className="mt-7">
          <a
            href="linaramobile://sign-in"
            onClick={(e) => {
              if (openAppScreen("sign-in")) e.preventDefault();
            }}
          >
            <Smartphone /> {t("people.buksanAngLinaraApp")}
          </a>
        </AuthButton>
        <p className="mt-3 text-center text-body text-muted-ink">
          {richText(t("people.kasambahayNoAccess"), {
            bold: <strong className="font-bold">{t("people.kasambahayNoAccessBold")}</strong>,
          })}
        </p>
        <SwitchRow
          onClick={() => (page === "login" ? setHelperSignedIn(false) : goToLogin())}
          action={t("people.backToSignIn")}
        />
      </AuthFrame>
    );
  }

  const titleKey =
    mode === "signup"
      ? withCode
        ? "people.authTitleJoin"
        : "people.authTitleHousehold"
      : "people.authTitleSignIn";
  const accentKey = mode === "signup" ? "people.authWordHousehold" : "people.authWordSignIn";

  return (
    <AuthFrame
      title={t(titleKey)}
      accent={t(accentKey)}
      hint={
        mode === "signup"
          ? withCode
            ? t("people.makeManagerWithCode")
            : t("people.makeEmployerAccount")
          : undefined
      }
      desktopHint={mode === "login" ? t("common.auth.signInHint") : undefined}
      legal
    >
      {confirmationPending && (
        <AuthNotice role="status">
          <span className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-header-green" aria-hidden />
            <span>{t("people.nagpadalaKamiNgConfirmationLink")}</span>
          </span>
        </AuthNotice>
      )}

      {existingAccount && mode === "signup" && (
        <AuthNotice role="alert">
          <p className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-header-green" aria-hidden />
            <span>
              {textParts(t("people.emailHasAccount")).map((part, i) =>
                typeof part === "string" ? (
                  part
                ) : (
                  <span key={i} className="font-semibold">
                    {email.trim()}
                  </span>
                ),
              )}{" "}
              {withCode ? t("people.logInInsteadCode") : t("people.logInToItInstead")}
            </span>
          </p>
          <div className="mt-1 flex flex-wrap gap-x-4 pl-5">
            <button
              type="button"
              onClick={goToLogin}
              className="min-h-11 rounded-button text-body font-bold text-header-green underline underline-offset-4 hover:text-header-green-deep focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              {t("people.logInInstead")}
            </button>
            <Link
              to="/reset-password"
              onClick={(e) => {
                if (openAppScreen("forgot-password")) e.preventDefault();
              }}
              className="inline-flex min-h-11 items-center rounded-button text-body text-muted-ink underline underline-offset-4 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              {t("people.forgotThePassword")}
            </Link>
          </div>
        </AuthNotice>
      )}

      <form noValidate onSubmit={onFormSubmit(submit)}>
        {mode === "signup" && withCode && (
          <AuthField label={t("people.inviteCode")}>
            {(id) => (
              <AuthInput
                id={id}
                disabled={loading}
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder={t("people.8LettersAndNumbers")}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                icon={<KeyRound />}
                className="font-mono uppercase tracking-widest"
              />
            )}
          </AuthField>
        )}
        <AuthField label={t("people.email")}>
          {(id) => (
            <AuthInput
              id={id}
              disabled={loading}
              type="email"
              autoComplete={mode === "signup" ? "email" : "username"}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setExistingAccount(false);
              }}
              placeholder={t("people.eGBenGmailCom")}
              icon={<Mail />}
            />
          )}
        </AuthField>
        <PasswordField
          label={t("people.password")}
          value={password}
          disabled={loading}
          onChange={setPassword}
          placeholder={mode === "signup" ? t("people.atLeast6") : undefined}
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          trailing={
            mode === "login" ? (
              <Link
                to="/reset-password"
                onClick={(e) => {
                  if (openAppScreen("forgot-password")) e.preventDefault();
                }}
                className="-my-3 inline-flex min-h-11 items-center rounded-button text-body font-semibold text-header-green hover:underline lg:font-medium lg:text-muted-ink lg:hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
              >
                {t("people.authForgot")}
              </Link>
            ) : undefined
          }
        />
        {mode === "signup" && (
          <PasswordField
            label={t("people.confirmPassword")}
            value={confirmPassword}
            disabled={loading}
            onChange={setConfirmPassword}
            autoComplete="new-password"
          />
        )}

        <AuthButton type="submit" disabled={loading}>
          {loading ? (
            <>
              <Loader2 className="animate-spin" />{" "}
              {mode === "signup" ? t("people.settingUp") : t("people.authSigningIn")}
            </>
          ) : mode === "signup" ? (
            withCode ? (
              t("people.joinHousehold")
            ) : (
              t("people.createHousehold")
            )
          ) : (
            t("people.authSignIn")
          )}
        </AuthButton>
      </form>

      <div className="mt-3">
        <SwitchRow
          disabled={loading}
          question={mode === "signup" ? t("people.authHaveAccount") : t("people.authNewHere")}
          action={mode === "signup" ? t("people.authSignIn") : t("people.authCreateLink")}
          onClick={() => (mode === "signup" ? goToLogin() : goToStep())}
        />
        {mode === "signup" && (
          <SwitchRow
            disabled={loading}
            action={withCode ? t("people.startingNewInstead") : t("people.joiningUseCode")}
            onClick={() => goToStep(withCode ? "household" : "join")}
          />
        )}
      </div>
    </AuthFrame>
  );
}

type Mode = "login" | "signup" | "choose" | "kasambahay" | "kasambahay-signed-in";
