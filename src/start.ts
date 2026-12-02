import { createStart, createMiddleware } from "@tanstack/react-start";

import { renderErrorPage } from "./lib/error-page";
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
  // Every server function call says which household its screen shows
  // (lib/household-scope.ts): a stale tab's write is refused, not misplaced.
  functionMiddleware: [householdScopeMiddleware],
  // ...and its refusal reaches the browser as itself, code and household included.
  serializationAdapters: [householdChangedAdapter],
}));
