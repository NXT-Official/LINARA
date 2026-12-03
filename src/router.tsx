import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { routeTree } from "./routeTree.gen";
import { installRouterTransitions, type RouterLike } from "./lib/motion/view-transitions";
import { installOfflineNavigationGuard } from "./lib/offline-navigation";

/**
 * This response's script nonce (made in server.ts, which also puts it in the
 * Content-Security-Policy): the framework writes it on every inline script it
 * renders and in a <meta property="csp-nonce"> the browser side reads back.
 */
const requestNonce = createIsomorphicFn()
  .server((): string | undefined => {
    try {
      return getRequestHeader("x-csp-nonce") ?? undefined;
    } catch {
      return undefined;
    }
  })
  .client((): string | undefined => undefined);

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    ssr: { nonce: requestNonce() },
  });

  // Page, detail and sign-up step changes animate (never browser back/forward).
  installRouterTransitions(router as unknown as RouterLike);
  // Offline, a page whose code isn't loaded yet keeps the manager where they
  // are with a toast, never the browser's error page (F1).
  installOfflineNavigationGuard(router);

  return router;
};
