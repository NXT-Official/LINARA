import { currentT } from "@/lib/i18n/current-t";

/** A shrunk photo is about 150 to 300 KB; anything near this isn't one. */
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024;

/**
 * The bytes of a base64 JPEG a browser sent (src/lib/shrink-photo.ts only ever
 * sends JPEG), or an error in the person's language: empty or over the cap is
 * "too large", anything not starting FF D8 FF is "not a photo". Shared by the
 * receipt and the task photo uploads.
 */
export function jpegBytes(base64: string): Uint8Array {
  const bytes = Buffer.from(base64, "base64");
  if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) {
    throw new Error(currentT()("groceries.errPhotoTooLarge"));
  }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new Error(currentT()("groceries.errNotPhoto"));
  }
  return bytes;
}
