import { createStart, createMiddleware } from "@tanstack/react-start";

import { appErrorAdapter } from "./lib/app-error.adapter";
import { renderErrorPage } from "./lib/error-page";
import { errorBoundaryMiddleware } from "./lib/server-error-boundary";
import {
  householdChangedAdapter,
  householdScopeMiddleware,
} from "./lib/household-scope.middleware";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

export const startInstance = createStart(() => ({
  requestMiddleware: [errorMiddleware],
  // The error boundary wraps every server function (lib/server-error-boundary.ts):
  // only the app's own messages leave the server, anything else is logged and
  // replaced by a generic message with a reference.
  // Every server function call says which household its screen shows
  // (lib/household-scope.ts): a stale tab's write is refused, not misplaced.
  functionMiddleware: [errorBoundaryMiddleware, householdScopeMiddleware],
  // ...and its refusal reaches the browser as itself, code and household included;
  // so do the boundary's own errors (code and field included).
  serializationAdapters: [householdChangedAdapter, appErrorAdapter],
}));
