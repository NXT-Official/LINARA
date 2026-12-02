import { createMiddleware } from "@tanstack/react-start";

import { toClientError } from "./server-errors.server";

/**
 * The one error boundary every server function runs inside (registered
 * globally in start.ts, outermost). Its input validator, its household check
 * and its handler all throw through it, so what reaches the browser is only
 * what server-errors.server.ts lets through: the app's own messages,
 * HouseholdChangedError and AppError. Anything else is logged on the server
 * and replaced by a generic message with a short reference.
 */
export const errorBoundaryMiddleware = createMiddleware({ type: "function" }).server(
  async ({ next, serverFnMeta }) => {
    try {
      return await next();
    } catch (error) {
      throw toClientError(error, serverFnMeta?.name ?? "server function");
    }
  },
);
