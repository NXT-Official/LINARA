import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { AuthFrame } from "@/features/people/components/auth-frame";

import { LEGAL_LAST_UPDATED, PRIVACY_CONTACT_EMAIL } from "./legal.constants";
import { useLocale, useT } from "@/lib/i18n/locale-context";
import { richText } from "@/lib/i18n/rich-text";

/**
 * Shared frame for /privacy and /terms (KNOWN_GAPS.md O8). Public: no session
 * needed, since app stores and the helper app link here. Both documents are
 * drafts until a lawyer has reviewed them, and say so at the top.
 */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  const t = useT();
  const { locale } = useLocale();
  const articleRef = useRef<HTMLElement>(null);
  const [sections, setSections] = useState<{ id: string; label: string }[]>([]);
  // The contents list (desktop): one link per section heading. Headings that
  // have no id get one, so every link lands on a real heading. Read from the
  // rendered article so the text is exactly the heading in the page's language.
  useEffect(() => {
    const headings = Array.from(articleRef.current?.querySelectorAll("h2") ?? []);
    setSections(
      headings.map((h, i) => {
        if (!h.id) h.id = `section-${i + 1}`;
        return { id: h.id, label: h.textContent ?? "" };
      }),
    );
  }, [locale]);
  return (
    <AuthFrame
      title={title}
      wide
      aside={
        sections.length > 0 && (
          <nav aria-label={title}>
            <ul className="border-l border-neutral-tint">
              {sections.map((s) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    className="-ml-px flex min-h-11 items-center border-l-2 border-transparent py-1.5 pl-4 pr-2 text-body leading-snug text-muted-ink hover:border-header-green hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
                  >
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )
      }
    >
      <div className="pb-4">
        <LegalLinks className="mt-2 flex gap-4 text-small font-semibold text-muted-ink" />
        <p className="mt-2 text-small text-muted-ink">
          {richText(t("legal.lastUpdated"), { legalLastUpdated: LEGAL_LAST_UPDATED })}
        </p>
        <p
          role="note"
          className="mt-3.5 rounded-button bg-apricot-tint px-3 py-2.5 text-body text-apricot-deep"
        >
          {richText(t("legal.thisDescribesHowLinaraWorks"), {
            strong: <strong>{t("legal.draftUnderLegalReview")}</strong>,
          })}
        </p>
        <article
          ref={articleRef}
          className="mt-4 space-y-3 text-body text-foreground [&_h2]:pt-4 [&_h2]:text-card-title [&_h2]:text-header-green [&_h3]:pt-1 [&_h3]:text-item [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1 [&_ul]:space-y-1.5 lg:space-y-4 lg:text-[0.9375rem] lg:leading-[1.7] lg:[&_h2]:scroll-mt-24 lg:[&_h2]:pt-6 lg:[&_h2]:text-[1.0625rem] lg:[&_h3]:text-[0.9375rem]"
        >
          {children}
        </article>
        <footer className="mt-6 border-t border-neutral-tint pt-4 text-center text-small text-muted-ink">
          {t("legal.2026LinaraHome")} <LegalLinks className="inline-flex gap-3" />
        </footer>
      </div>
    </AuthFrame>
  );
}

function LegalLinks({ className }: { className: string }) {
  const t = useT();
  return (
    <nav className={className} aria-label={t("legal.legal")}>
      <Link
        to="/privacy"
        className="inline-flex min-h-11 items-center rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
        activeProps={{ className: "text-foreground" }}
      >
        {t("legal.privacy")}
      </Link>
      <Link
        to="/terms"
        className="inline-flex min-h-11 items-center rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
        activeProps={{ className: "text-foreground" }}
      >
        {t("legal.terms")}
      </Link>
    </nav>
  );
}

/** Who to write to, or a visible gap where that goes until it's decided. */
export function PrivacyContact() {
  const t = useT();
  if (PRIVACY_CONTACT_EMAIL) {
    return (
      <a
        className="font-semibold text-header-green underline"
        href={`mailto:${PRIVACY_CONTACT_EMAIL}`}
      >
        {PRIVACY_CONTACT_EMAIL}
      </a>
    );
  }
  return <strong>{t("legal.contactAddressToBeAdded")}</strong>;
}
