import { RECEIPT_PHOTO_DAYS, savePhotoUrl, TASK_PHOTO_DAYS } from "@/lib/evidence-photo";

/**
 * Saves one photo from the private household-evidence bucket to the device.
 *
 * The signed link on screen lives 15 minutes, so every save asks for a fresh
 * one (`sign`, which is a server call that checks the household). In a normal
 * browser the photo is fetched as a blob and saved with a temporary
 * `<a download>`. Inside LINARA_MOBILE's WebView blob downloads do nothing, so
 * there the signed link itself (with `?download=<name>`) is opened: the app's
 * onShouldStartLoadWithRequest hands any link that is not the dashboard to the
 * phone's browser, which saves the file.
 */
/** How long the photos in this folder are kept, by where the file lives. */
export const keptDaysFor = (path: string): number =>
  path.split("/")[1] === "receipts" ? RECEIPT_PHOTO_DAYS : TASK_PHOTO_DAYS;

export type SaveOutcome = "saved" | "gone" | "failed" | "aborted";

export type SavePhotoArgs = {
  /** Storage path of the full photo (never the thumbnail). */
  path: string;
  filename: string;
  /** A freshly signed URL for the path, or null when the photo no longer exists. */
  sign: (path: string) => Promise<string | null>;
  /** Inside the Android app's WebView: open the link instead of saving a blob. */
  inApp?: boolean;
  signal?: AbortSignal;
};

/** How long a blob URL stays alive after the click: Safari needs the download to have started. */
export const REVOKE_AFTER_MS = 1000;

function clickLink(link: HTMLAnchorElement) {
  link.style.display = "none";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
  }
}

/** The storage API answers a missing object with 404, or with 400 and "not found" in the body. */
async function isGone(res: Response): Promise<boolean> {
  if (res.status === 404) return true;
  if (res.status !== 400) return false;
  try {
    return /not.?found/i.test(await res.text());
  } catch {
    return false;
  }
}

export async function saveEvidencePhoto(args: SavePhotoArgs): Promise<SaveOutcome> {
  const { path, filename, sign, inApp, signal } = args;
  if (signal?.aborted) return "aborted";

  let url: string | null;
  try {
    url = await sign(path);
  } catch (err) {
    console.error("[saveEvidencePhoto] Couldn't sign the photo:", err);
    return signal?.aborted ? "aborted" : "failed";
  }
  if (signal?.aborted) return "aborted";
  if (!url) return "gone";

  if (inApp) {
    const link = document.createElement("a");
    link.href = savePhotoUrl(url, filename);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    clickLink(link);
    return "saved";
  }

  let objectUrl: string | null = null;
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return (await isGone(res)) ? "gone" : "failed";
    const blob = await res.blob();
    if (signal?.aborted) return "aborted";
    // An error page served with a 200 is not a photo.
    if (blob.size === 0 || /^(text|application\/json)/i.test(blob.type)) return "failed";

    objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = filename;
    link.rel = "noopener";
    clickLink(link);
    return "saved";
  } catch (err) {
    if (signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
      return "aborted";
    }
    console.error("[saveEvidencePhoto] Couldn't save the photo:", err);
    return "failed";
  } finally {
    if (objectUrl) {
      const done = objectUrl;
      setTimeout(() => URL.revokeObjectURL(done), REVOKE_AFTER_MS);
    }
  }
}
