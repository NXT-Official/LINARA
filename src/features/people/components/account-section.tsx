import { dateLocale } from "@/lib/i18n/date-locale";
import { currentT } from "@/lib/i18n/current-t";
import { Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { AlertStrip } from "@/components/shared/alert-strip";
import { Field } from "@/components/shared/field";
import { Modal } from "@/components/shared/modal";
import { useIsDesktop } from "@/components/shared/use-is-desktop";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DELETION_WINDOW_DAYS } from "@/features/legal/legal.constants";

import {
  cancelAccountDeletionFn,
  getAccountDeletionFn,
  requestAccountDeletionFn,
  type AccountDeletionRequest,
} from "../people.actions";
import { CardHeading, SectionTitle, SheetHeader } from "./people-ui";
import { useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString(dateLocale(), {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

/**
 * The manager's own account: where the privacy policy lives, and the
 * in-app deletion request both app stores require (KNOWN_GAPS.md O8). A
 * request is carried out by hand within 30 days
 * (supabase/add-account-deletion.sql), so this records it and shows it can
 * still be withdrawn.
 *
 * Kept out of the way on purpose (client feedback, 2026-10-02): the button
 * sits behind "Account settings", and the request needs the manager's full
 * name typed out.
 */
export function AccountSection({
  token,
  activeHelperCount,
  confirmName,
}: {
  token: string | null;
  activeHelperCount: number;
  /** What they type to confirm. Empty falls back to "delete my account". */
  confirmName: string;
}) {
  const t = useT();
  const desktop = useIsDesktop();
  const [request, setRequest] = useState<AccountDeletionRequest | null>(null);
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getAccountDeletionFn({ data: { token } })
      .then((r) => !cancelled && setRequest(r))
      .catch((err) => console.error("[AccountSection] Failed to load deletion status:", err));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const cancel = async () => {
    if (!token) return;
    setCancelling(true);
    setError(null);
    try {
      await cancelAccountDeletionFn({ data: { token } });
      setRequest(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : currentT()("people.errWithdraw"));
    } finally {
      setCancelling(false);
    }
  };

  const card = (
    <Card className={desktop ? "p-5" : undefined}>
      {/* Desktop: the title is the card's heading, like Managers. */}
      {desktop ? (
        <div className="mb-2.5">
          <CardHeading title={t("people.yourAccount")} />
        </div>
      ) : (
        <SectionTitle title={t("people.yourAccount")} />
      )}
      <p className={desktop ? "text-body text-muted-ink" : "mt-1 text-body text-muted-ink"}>
        {richText(t("people.howLinaraHandlesYourHousehold"), {
          el1: (
            <Link
              to="/privacy"
              className="rounded-sm font-semibold text-header-green underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              {t("people.privacyPolicy")}
            </Link>
          ),
          el2: (
            <Link
              to="/terms"
              className="rounded-sm font-semibold text-header-green underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
            >
              {t("people.terms")}
            </Link>
          ),
        })}
      </p>

      {request ? (
        <AlertStrip className="mt-3">
          <p className="text-foreground">
            {richText(t("people.youAskedForThisAccount"), {
              value: longDate(request.requestedAt),
              deletionWindowDays: DELETION_WINDOW_DAYS,
            })}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2 min-h-11"
            onClick={cancel}
            disabled={cancelling}
          >
            {richText(t("people.keepMyAccount"), {
              value: cancelling && <Loader2 className="animate-spin motion-reduce:animate-none" />,
            })}
          </Button>
        </AlertStrip>
      ) : (
        <details className="group mt-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-button text-item font-semibold text-muted-ink hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 [&::-webkit-details-marker]:hidden">
            {richText(t("people.accountSettings"), {
              span: (
                <span className="ml-1 inline-block transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] group-open:rotate-90 motion-reduce:transition-none">
                  ›
                </span>
              ),
            })}
          </summary>
          <div className="mt-1 border-t border-neutral-tint pt-3">
            <p className="text-body text-muted-ink">{t("people.deletingYourAccountRemovesYour")}</p>
            <Button
              type="button"
              variant="destructive"
              className="mt-3"
              onClick={() => setAsking(true)}
              disabled={!token}
            >
              {t("people.deleteMyAccount")}
            </Button>
          </div>
        </details>
      )}
      {error && (
        <AlertStrip tone="rose" className="mt-2">
          {error}
        </AlertStrip>
      )}

      {asking && token && (
        <DeleteAccountModal
          token={token}
          activeHelperCount={activeHelperCount}
          confirmName={confirmName}
          onClose={() => setAsking(false)}
          onRequested={(r) => {
            setRequest(r);
            setAsking(false);
          }}
        />
      )}
    </Card>
  );

  return card;
}

/** Case and spacing don't count, so "maria  santos" matches "Maria Santos". */
const normalize = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

function DeleteAccountModal({
  token,
  activeHelperCount,
  confirmName,
  onClose,
  onRequested,
}: {
  token: string;
  activeHelperCount: number;
  confirmName: string;
  onClose: () => void;
  onRequested: (request: AccountDeletionRequest) => void;
}) {
  const t = useT();
  const phrase = confirmName.trim() || "delete my account";
  const [typed, setTyped] = useState("");
  const confirmed = normalize(typed) === normalize(phrase);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      onRequested(
        await requestAccountDeletionFn({ data: { token, note: note.trim() || undefined } }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : currentT()("people.errSendRequestDot"));
      setSubmitting(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <SheetHeader title={t("people.deleteYourAccount")} onClose={onClose} />

      <div className="mt-3 space-y-3 text-body text-foreground">
        <p>
          {richText(t("people.weLlDeleteItWithin"), { deletionWindowDays: DELETION_WINDOW_DAYS })}
        </p>
        <p className="text-muted-ink">{t("people.theHouseholdSEmploymentRecords")}</p>
        {activeHelperCount > 0 && (
          <AlertStrip>
            {t("people.stillWorksForHousehold", { count: activeHelperCount })}
          </AlertStrip>
        )}
        <Field
          label={
            confirmName.trim()
              ? t("people.typeFullNameToConfirm", { phrase })
              : t("people.typeThisToConfirm", { phrase })
          }
        >
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={typed.length > 0 && !confirmed}
          />
        </Field>
        <Field label={t("people.anythingWeShouldKnowOptional")}>
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </Field>
        {error && <AlertStrip tone="rose">{error}</AlertStrip>}
      </div>

      <div className="mt-5 flex items-center justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
          {t("people.cancel")}
        </Button>
        <Button
          type="button"
          variant="destructive"
          onClick={submit}
          disabled={submitting || !confirmed}
        >
          {richText(t("people.askToDeleteMyAccount"), {
            value: submitting && <Loader2 className="animate-spin motion-reduce:animate-none" />,
          })}
        </Button>
      </div>
    </Modal>
  );
}
