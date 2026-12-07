import { createSerializationAdapter } from "@tanstack/react-router";

import { AppError, type AppErrorCode } from "./app-error";

/**
 * Carries AppError from the server function to the browser with its code
 * (registered in start.ts). Kept apart from app-error.ts so the error class
 * stays import-free for the code that only throws or checks it.
 */
export const appErrorAdapter = createSerializationAdapter({
  key: "linara-app-error",
  test: (value: unknown): value is AppError => value instanceof AppError,
  toSerializable: (e: AppError) => ({
    code: e.code,
    message: e.message,
    field: e.field ?? null,
    ref: e.ref ?? null,
  }),
  fromSerializable: (v: {
    code: AppErrorCode;
    message: string;
    field: string | null;
    ref: string | null;
  }) => new AppError(v.code, v.message, { field: v.field ?? undefined, ref: v.ref ?? undefined }),
});
