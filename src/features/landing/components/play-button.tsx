import { Link } from "@tanstack/react-router";

import { useT } from "@/lib/i18n/locale-context";
import { cn } from "@/lib/utils";

import { GOOGLE_PLAY_URL } from "../landing.constants";
import { GooglePlayLogo } from "./brand-logos";

/** "Get it on Google Play": the store page, or sign-up until the app is listed. */
export function PlayButton({ className, smallClass }: { className: string; smallClass: string }) {
  const t = useT();
  const look = cn("ln-btn flex items-center gap-3 rounded-[14px]", className);
  const body = (
    <>
      <GooglePlayLogo />
      <span className="flex flex-col leading-[1.15]">
        <span className={cn("text-[11px]", smallClass)}>{t("landing.play.small")}</span>{" "}
        <span className="text-[17px] font-bold">{t("landing.play.name")}</span>
      </span>
    </>
  );
  return GOOGLE_PLAY_URL ? (
    <a href={GOOGLE_PLAY_URL} className={look}>
      {body}
    </a>
  ) : (
    <Link to="/signup" className={look}>
      {body}
    </Link>
  );
}
