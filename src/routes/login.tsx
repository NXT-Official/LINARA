import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";

import { ManagerAuthFlow } from "@/features/people/components/manager-auth-flow";
import { safeReturnPath } from "@/lib/return-path";

type LoginSearch = { mode?: "signup"; sent?: boolean; next?: string };

// Log in only; signing up is /signup. `?mode=signup` is kept because the
// app's "Employer ako" WebView still opens it
// (LINARA_MOBILE app/manager.tsx). `?sent=true` is where sign-up lands while
// the confirmation email is on its way. `?next` is the manager page a
// signed-out visitor asked for (F6); anything but one of ours is dropped.
export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): LoginSearch => ({
    mode: search.mode === "signup" ? "signup" : undefined,
    sent: search.sent === true ? true : undefined,
    next: safeReturnPath(search.next),
  }),
  beforeLoad: ({ search }) => {
    if (search.mode === "signup") {
      throw redirect({ to: "/signup", search: { step: "household" }, replace: true });
    }
  },
  component: LoginPage,
});

function LoginPage() {
  const { sent, next } = Route.useSearch();
  const router = useRouter();
  // Only a page the router has: an unknown /manager/ path lands on Today,
  // not on the not-found screen.
  const returnTo = safeReturnPath(next, (pathname) => {
    const [, params, route] = router.getMatchedRoutes(pathname);
    return route !== undefined && !params["**"];
  });
  return <ManagerAuthFlow page="login" confirmationSent={sent} returnTo={returnTo} />;
}
