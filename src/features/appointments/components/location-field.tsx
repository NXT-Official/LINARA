import { Field } from "@/components/shared/field";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/i18n/locale-context";

import { LOCATION_MAX } from "../appointment.types";

/** Characters left to show the count: only close to the limit. */
const SHOW_COUNT_FROM = 100;

/**
 * The optional "Location" field of the new-event and edit-event dialogs (hm-22:
 * "St. Luke's", "At home"). Plain text, up to 120 characters counted the way the
 * database counts them (one per emoji or letter, not per byte), with the count shown
 * only when close to the limit.
 */
export function LocationField({
  value,
  onChange,
  disabled,
  autoFocus,
  onEnter,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  onEnter?: () => void;
}) {
  const t = useT();
  const used = [...value.trim()].length;
  const tooLong = used > LOCATION_MAX;
  return (
    <div>
      <Field
        label={t("appointments.location")}
        error={tooLong ? t("appointments.locationTooLong") : null}
      >
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={t("appointments.locationPlaceholder")}
          disabled={disabled}
          autoFocus={autoFocus}
          aria-invalid={tooLong || undefined}
          autoComplete="off"
          onKeyDown={(e) => {
            if (e.key === "Enter" && onEnter) {
              e.preventDefault();
              onEnter();
            }
          }}
        />
      </Field>
      {used >= SHOW_COUNT_FROM && (
        <p className="mt-1 text-small tabular-nums text-muted-ink" aria-live="polite">
          {t("appointments.locationCount", { used, max: LOCATION_MAX })}
        </p>
      )}
    </div>
  );
}
