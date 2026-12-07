// @vitest-environment node
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from "@tanstack/react-router";
import { describe, expect, it, vi } from "vitest";

import { installOfflineNavigationGuard, scheduleRouteWarmup } from "./offline-navigation";

describe("offline navigation on the server", () => {
  it("installs no blocker and warms nothing, without throwing", async () => {
    expect(typeof window).toBe("undefined");
    const importer = vi.fn(async () => ({ default: () => null }));
    const root = createRootRoute();
    const router = createRouter({
      routeTree: root.addChildren([
        createRoute({
          getParentRoute: () => root,
          path: "/pantry",
          component: lazyRouteComponent(importer),
        }),
      ]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    const block = vi.spyOn(router.history, "block");

    installOfflineNavigationGuard(router)();
    scheduleRouteWarmup(router, ["/pantry"])();
    await new Promise((r) => setTimeout(r, 2500));

    expect(block).not.toHaveBeenCalled();
    expect(importer).not.toHaveBeenCalled();
  });
});
