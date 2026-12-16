/**
 * Where a signed-out visitor goes after signing in (F6): the manager page
 * she asked for, carried as /login?next=..., or Today when that is missing or
 * not plainly one of our pages. Anyone can write the `next` in a link, so this
 * is an allowlist: a value passes only if it is an in-app /manager/ path
 * (optionally with a query and hash) and stays one however it is decoded or
 * parsed. Anything else is undefined, and the caller lands on /manager/pass.
 */

const PREFIX = "/manager/";
const MAX_LENGTH = 512;
const BASE = "https://x.invalid";
// Printable ASCII a path, query or hash may hold, without "@", "\" or space.
// The router writes everything else percent-encoded.
const RAW_ALLOWED = /^[A-Za-z0-9\-._~!$&'()*+,;=:%/?#]+$/;
// After decoding: printable ASCII only (no controls, whitespace or lookalikes), no "\".
const DECODED_ALLOWED = /^[\x21-\x5b\x5d-\x7e]*$/;
const MAX_DECODE_ROUNDS = 4;

/** Decodes until nothing changes; undefined if malformed or still encoded after a few rounds. */
function fullyDecode(value: string): string | undefined {
  let current = value;
  for (let round = 0; round < MAX_DECODE_ROUNDS; round++) {
    let next: string;
    try {
      next = decodeURIComponent(current);
    } catch {
      return undefined;
    }
    if (next === current) return current;
    current = next;
  }
  return undefined;
}

/** A path with no empty segment but a trailing one, no "." or ".." segment, and no "@". */
function isPlainPath(path: string): boolean {
  if (path.includes("//") || path.includes("@")) return false;
  return path.split("/").every((segment) => segment !== "." && segment !== "..");
}

/**
 * The value back, as the in-app path to go to, when it is a manager page;
 * otherwise undefined. `isKnownPath`, when given, is asked about the pathname
 * alone, so a well-formed path to a page that does not exist is refused too.
 */
export function safeReturnPath(
  value: unknown,
  isKnownPath?: (pathname: string) => boolean,
): string | undefined {
  if (typeof value !== "string" || value.length > MAX_LENGTH) return undefined;
  if (!value.startsWith(PREFIX) || !RAW_ALLOWED.test(value)) return undefined;

  const rawPath = value.split(/[?#]/, 1)[0]!;
  if (rawPath.length <= PREFIX.length || !isPlainPath(rawPath)) return undefined;

  const decoded = fullyDecode(value);
  const decodedPath = fullyDecode(rawPath);
  if (decoded === undefined || decodedPath === undefined) return undefined;
  if (!DECODED_ALLOWED.test(decoded) || !isPlainPath(decodedPath)) return undefined;
  if (!decodedPath.startsWith(PREFIX) || decodedPath.length <= PREFIX.length) return undefined;

  let url: URL;
  try {
    url = new URL(value, BASE);
  } catch {
    return undefined;
  }
  // The parser must not have moved it anywhere: same origin, same path.
  if (url.origin !== BASE || url.pathname !== rawPath) return undefined;

  if (isKnownPath) {
    try {
      if (!isKnownPath(url.pathname)) return undefined;
    } catch {
      return undefined;
    }
  }
  return value;
}
