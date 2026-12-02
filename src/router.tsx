import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { installRouterTransitions, type RouterLike } from "./lib/motion/view-transitions";

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  // Page, detail and sign-up step changes animate (never browser back/forward).
  installRouterTransitions(router as unknown as RouterLike);

  return router;
};
