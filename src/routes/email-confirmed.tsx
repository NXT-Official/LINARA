import { currentT } from "@/lib/i18n/current-t";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { AuthButton, AuthFrame } from "@/features/people/components/auth-frame";
import { useT } from "@/lib/i18n/locale-context";

type Who = "helper" | "manager";
type ConfirmedSearch = { for?: Who };

// Where both apps' confirmation emails land (emailRedirectTo). Supabase has
// already confirmed the address by the time it sends people here; this page
// only says so and points them back, to the app first on a phone.
export const Route = createFileRoute("/email-confirmed")({
  head: () => ({ meta: [{ title: currentT()("pages.titleEmailConfirmed") }] }),
  validateSearch: (search: Record<string, unknown>): ConfirmedSearch =>
    search.for === "helper" || search.for === "manager" ? { for: search.for } : {},
  component: EmailConfirmed,
});

/** The app's own sign-in screen (LINARA_MOBILE scheme "linaramobile", app/(auth)/sign-in.tsx). */
const APP_SIGN_IN = "linaramobile://sign-in";

function EmailConfirmed() {
  const t = useT();
  const { for: who = "manager" } = Route.useSearch();
  const [expired, setExpired] = useState(false);
  const [onPhone, setOnPhone] = useState(false);

  useEffect(() => {
    const hash = window.location.hash;
    setExpired(/error=|error_code=/.test(hash));
    // Don't leave a session token sitting in the address bar or history.
    if (hash)
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    const phone = /Android|iPhone|iPad/i.test(navigator.userAgent);
    setOnPhone(phone);
    // Like Discord: on a phone, the app first. Does nothing if it isn't installed.
    if (phone && !/error=|error_code=/.test(hash)) window.location.href = APP_SIGN_IN;
  }, []);

  return (
    <AuthFrame
      title={expired ? t("pages.thisLinkHasExpired") : t("pages.emailConfirmed")}
      hint={
        expired
          ? who === "helper"
            ? t("pages.expiredHelper")
            : t("pages.expiredManager")
          : who === "helper"
            ? t("pages.confirmedHelper")
            : t("pages.confirmedManager")
      }
    >
      <div className="mt-6 space-y-2 pb-1">
        {(who === "helper" || onPhone) && (
          <AuthButton asChild className="mt-0">
            <a href={APP_SIGN_IN}>
              {who === "helper" ? t("pages.openAppHelper") : t("pages.openAppManager")}
            </a>
          </AuthButton>
        )}
        {who === "manager" &&
          (onPhone ? (
            <Button asChild variant="outline" className="w-full">
              <Link to="/login">{t("pages.continueInBrowser")}</Link>
            </Button>
          ) : (
            <AuthButton asChild className="mt-0">
              <Link to="/login">{t("pages.signIn")}</Link>
            </AuthButton>
          ))}
      </div>
    </AuthFrame>
  );
}
