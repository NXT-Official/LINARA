/**
 * Fixtures that pass the server-function input checks (src/lib/input-validation.ts):
 * a session token shaped like a JWT, and ids shaped like uuids.
 */
export const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1In0.c2lnbmF0dXJl";

/** The n-th test uuid. */
export const uid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
