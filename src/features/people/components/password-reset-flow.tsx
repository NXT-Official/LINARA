import { currentT } from "@/lib/i18n/current-t";
import { AlertCircle, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import {
  AuthButton,
  AuthField,
  AuthFrame,
  AuthInput,
  AuthNotice,
  PasswordField,
  SwitchRow,
} from "./auth-frame";
import { completePasswordResetFn } from "../people.actions";
import { requestPasswordResetFromSupabase } from "../people.auth";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

type Recovery = { accessToken: string; refreshToken: string };
type Mode = "loading" | "request" | "sent" | "set" | "done" | "expired";

/** Something@something.tld -- enough to catch typos; Supabase does the real check. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Reads the recovery session Supabase appends to the emailed link as a URL
 * fragment (`#access_token=...&type=recovery`, implicit flow -- the default
 * for both apps' clients). Returns an error message instead when Supabase
 * redirected here with one (e.g. an expired link).
 */
function readRecoveryFromHash(): Recovery | { error: string } | null {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const errorDescription = params.get("error_description");
  if (errorDescription) return { error: errorDescription.replace(/\+/g, " ") };
  const accessToken = params.get("access_token");
  const refreshToken = params.get("refresh_token");
  if (params.get("type") !== "recovery" || !accessToken || !refreshToken) return null;
  return { accessToken, refreshToken };
}

/**
 * One page for both halves of a password reset, for managers and helpers
 * alike: without a recovery fragment it asks for an email and sends the
 * link; arriving from that link it sets the new password. Helpers then go
 * back to the mobile app to sign in -- this page never signs anyone in.
 */
export function PasswordResetFlow() {
  const t = useT();
  const [mode, setMode] = useState<Mode>("loading");
  const [recovery, setRecovery] = useState<Recovery | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  // Shown on the form and kept there: a toast that vanished while the page
  // jumped back to "request a link" left people unsure whether it worked.
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const found = readRecoveryFromHash();
    // Drop the tokens from the address bar so they aren't left in history.
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    if (found && "error" in found) {
      setMode("expired");
    } else if (found) {
      setRecovery(found);
      setMode("set");
    } else {
      setMode("request");
    }
  }, []);

  // One request at a time even when Enter and a click land before a render.
  // Taken only once the checks pass, so a refused form can be fixed and sent again.
  const inFlight = useRef(false);
  const onFormSubmit = (run: () => Promise<void>) => (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void run();
  };

  const sendLink = async () => {
    if (!email.trim()) {
      toast.error(t("people.ilagayAngEmailMo"));
      return;
    }
    // Caught here so a typo never reaches Supabase (rate limit, raw error text).
    if (!EMAIL_PATTERN.test(email.trim())) {
      toast.error(t("people.mukhangMaliAngEmailTingnan"));
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      // Straight to Supabase Auth, so its per-IP and per-address limits
      // apply to the visitor (QA F4).
      await requestPasswordResetFromSupabase(
        email.trim(),
        `${window.location.origin}/reset-password`,
      );
      setMode("sent");
    } catch (err) {
      console.error(err);
      toast.error(err instanceof Error ? err.message : t("common.somethingWentWrong"));
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  };

  const savePassword = async () => {
    if (!recovery) return;
    if (password.length < 6) {
      setFormError(currentT()("people.errPasswordShort"));
      return;
    }
    // eslint-disable-next-line security/detect-possible-timing-attacks -- Client-side double-entry check.
    if (password !== confirmPassword) {
      setFormError(currentT()("people.errPasswordMismatch"));
      return;
    }
    setFormError(null);
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    try {
      await completePasswordResetFn({ data: { ...recovery, password } });
      setRecovery(null);
      setMode("done");
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : "";
      // Only a dead link sends her away from the form; anything she can fix
      // (same password as before, too weak) stays here, on screen.
      if (/expired|nag-expire|Expired na/i.test(message)) {
        setRecovery(null);
        setMode("expired");
      } else {
        setFormError(message || currentT()("people.errPasswordNotSaved"));
      }
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  };

  if (mode === "loading") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background">
        <Loader2 className="h-5 w-5 animate-spin text-header-green" />
      </div>
    );
  }

  const signInLink = (
    <SwitchRow to="/login" question={t("people.authRemember")} action={t("people.authSignIn")} />
  );

  return (
    <AuthFrame
      title={
        mode === "request"
          ? t("people.authTitleReset")
          : mode === "sent"
            ? t("people.checkYourEmail")
            : mode === "set"
              ? t("people.chooseANewPassword")
              : mode === "done"
                ? t("people.passwordResetSuccessfully")
                : t("people.thisResetLinkHasExpired")
      }
      accent={mode === "request" ? t("people.authWordReset") : undefined}
      hint={
        mode === "request"
          ? t("people.authHintReset")
          : mode === "sent"
            ? richText(t("people.kungMayAccountAngMay"), { value: email.trim() })
            : mode === "done"
              ? t("people.napalitanNaAngPasswordMo")
              : mode === "expired"
                ? t("people.lumaNaONagamitNa")
                : undefined
      }
    >
      {mode === "request" && (
        <form noValidate onSubmit={onFormSubmit(sendLink)}>
          <AuthField label={t("people.email")}>
            {(id) => (
              <AuthInput
                id={id}
                disabled={loading}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t("people.eGBenGmailCom")}
                autoComplete="email"
              />
            )}
          </AuthField>
          <AuthButton type="submit" disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="animate-spin" /> {t("people.authSending")}
              </>
            ) : (
              t("people.sendResetLink")
            )}
          </AuthButton>
        </form>
      )}

      {mode === "set" && (
        <form noValidate onSubmit={onFormSubmit(savePassword)}>
          <PasswordField
            label={t("people.newPassword")}
            value={password}
            disabled={loading}
            onChange={(v) => {
              setPassword(v);
              setFormError(null);
            }}
            placeholder={t("people.atLeast6Characters")}
            autoComplete="new-password"
          />
          <PasswordField
            label={t("people.confirmNewPassword")}
            value={confirmPassword}
            disabled={loading}
            onChange={(v) => {
              setConfirmPassword(v);
              setFormError(null);
            }}
            autoComplete="new-password"
          />
          {formError && (
            <AuthNotice tone="error" role="alert">
              <span className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {formError}
              </span>
            </AuthNotice>
          )}
          <AuthButton type="submit" disabled={loading}>
            {loading ? (
              <>
                <Loader2 className="animate-spin" /> {t("people.authSaving")}
              </>
            ) : (
              t("people.saveNewPassword")
            )}
          </AuthButton>
        </form>
      )}

      {mode === "done" && (
        <>
          <p className="mt-3 text-small text-muted-ink">
            {t("people.kasambahayKaBuksanAngLinara")}
          </p>
          <AuthButton asChild className="mt-6">
            <a href="linaramobile://sign-in">{t("people.buksanAngLinaraApp")}</a>
          </AuthButton>
        </>
      )}

      {mode === "expired" && (
        <AuthButton onClick={() => setMode("request")}>{t("people.sendANewLink")}</AuthButton>
      )}

      <div className="mt-3">
        {mode === "done" ? <SwitchRow to="/login" action={t("people.orSignInHere")} /> : signInLink}
      </div>
    </AuthFrame>
  );
}
