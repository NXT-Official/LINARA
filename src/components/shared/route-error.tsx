import { useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { useT } from "@/lib/i18n/locale-context";

/**
 * Page-level failure. Rendered in the outlet, so the header, the persona
 * switcher, and the nav stay usable while one page is broken.
 */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const t = useT();
  console.error(error);
  const router = useRouter();

  return (
    <section role="alert" className="rounded-card bg-card p-4 text-center shadow-soft">
      <h1 className="text-card-title text-foreground">{t("common.thisPageDidnTLoad")}</h1>
      <p className="mx-auto mt-1 max-w-md text-body text-muted-ink">
        {t("common.somethingWentWrongHereThe")}
      </p>
      <button
        onClick={() => {
          router.invalidate();
          reset();
        }}
        className="mt-4 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-button bg-header-green px-5 text-item font-semibold text-white transition-[background-color,transform] duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-header-green-deep active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2"
      >
        {t("common.tryAgain")}
      </button>
    </section>
  );
}
