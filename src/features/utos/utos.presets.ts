import type { MessageKey } from "@/lib/i18n/instance";

import { QUICK_UTOS_PRESETS } from "./utos.constants";

const LABELS = new Map<string, MessageKey>(
  QUICK_UTOS_PRESETS.map((p, i) => [
    p,
    (
      [
        "utos.presetRice",
        "utos.presetWater",
        "utos.presetKitchen",
        "utos.presetHelp",
        "utos.presetDoor",
      ] as const
    )[i],
  ]),
);

/**
 * A quick request as the manager reads it: a preset in their language, typed
 * text as typed. What is sent stays the preset itself, since the helper may
 * read another language than the manager.
 */
export function presetLabel(content: string, t: (key: MessageKey) => string): string {
  const key = LABELS.get(content);
  return key ? t(key) : content;
}
