import { Outlet, createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useSyncExternalStore } from "react";

import { useAppStores } from "@/features/dashboard/app-store-context";
import { ManagerShell } from "@/features/dashboard/components/manager-shell";
import { safeReturnPath } from "@/lib/return-path";

const noSubscribe = () => () => {};
/** False on the server and while hydrating; true in every client render after (a client navigation included). */
function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}

export const Route = createFileRoute("/_app/manager")({
  component: ManagerLayoutRoute,
});

// The gate wraps the shell so the bottom nav never shows to a signed-out
// visitor while the session is still resolving.
function ManagerLayoutRoute() {
  return (
    <RequireManagerAuth>
      <ManagerShell>
        <Outlet />
      </ManagerShell>
    </RequireManagerAuth>
  );
}

/**
 * Client-side gate: the manager session lives in localStorage, which the
 * server can't see at SSR time, so this can't be a `beforeLoad` check
 * without a redirect-then-un-redirect flash on every navigation.
 *
 * While the stored session is being checked the page itself renders (the
 * owner's rule, 2 December 2026: a skeleton, never a page spinner): its
 * header pieces take their real size from the first frame and its data
 * hooks show their skeletons, since nothing reads without a checked token
 * (useSession hands out none while "loading"). It is inert until then, so
 * nothing can be pressed on a session that is not settled. A signed-out
 * visitor is sent to /login and sees an empty well meanwhile. The page is
 * client-only: the server paints the shaped header and an empty well.
 */
function RequireManagerAuth({ children }: { children: React.ReactNode }) {
  const { session } = useAppStores();
  const navigate = useNavigate();
  const router = useRouter();

  // Replace, not push: a pushed /login leaves this page behind it, so the
  // browser's Back would land here and bounce straight back to /login.
  // A deep link rides along as ?next, to land on after signing in (F6); Today
  // is where sign-in goes anyway. Read where the browser is now, not where it
  // was at render: Log out has already moved it to /login, and must not carry
  // the page it left.
  useEffect(() => {
    if (session.status === "anon" || session.status === "needs_bootstrap") {
      const { pathname, search, hash } = router.history.location;
      const next =
        pathname.replace(/\/+$/, "") === "/manager/pass"
          ? undefined
          : safeReturnPath(`${pathname}${search}${hash}`);
      navigate(
        next ? { to: "/login", search: { next }, replace: true } : { to: "/login", replace: true },
      );
    }
  }, [session.status, navigate, router]);

  const mounted = useHydrated();
  const pending = session.status === "loading";
  // Signed out, or the server's first paint (where the page is not rendered:
  // it would read the server's clock and time zone, not the household's):
  // an empty well under a header already shaped for the route (nav.constants).
  if ((!pending && session.status !== "authed") || !mounted) {
    return <div className="min-h-[50vh]" aria-busy="true" />;
  }
  // One wrapper in both states, so settling the session never remounts the page.
  return (
    <div
      className="contents"
      inert={pending || undefined}
      aria-busy={pending || undefined}
      data-session-pending={pending ? "" : undefined}
    >
      {children}
    </div>
  );
}
