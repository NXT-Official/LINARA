export type AvatarTint = "sage" | "apricot" | "blue" | "grey";

const TINTS: AvatarTint[] = ["sage", "apricot", "blue", "grey"];

/** Deterministic tint for a key (FNV-1a hash). Same key, same tint, everywhere. */
export function avatarTint(key: string): AvatarTint {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // Final avalanche so short keys spread evenly across the four tints.
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return TINTS[(h >>> 0) % TINTS.length];
}
