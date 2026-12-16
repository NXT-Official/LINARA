import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

import { LandingPage } from "@/features/landing/components/landing-page";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  // Password-reset emails land here when the sender passed no redirect (the
  // Supabase Site URL default, e.g. from a LINARA_MOBILE build without
  // EXPO_PUBLIC_WEB_APP_URL). Hand the recovery fragment to the reset page.
  useEffect(() => {
    const hash = window.location.hash;
    if (hash.includes("type=recovery") || hash.includes("error_code=otp_expired")) {
      window.location.replace(`/reset-password${hash}`);
    }
  }, []);

  return <LandingPage />;
}
