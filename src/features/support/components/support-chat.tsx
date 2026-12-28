import { MessageCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { openChatPanel } from "@/lib/support-chat/chat-panel";
import { buildTawkConfig, isPhoneBrowser, openSupportChat } from "@/lib/support-chat/tawk";
import { sayChatFailed } from "@/features/support/open-support-chat";
import { useT } from "@/lib/i18n/locale-context";

/**
 * The landing page's chat: Linara's own button. Tawk loads only when it is
 * clicked, because once on the page Tawk opens its greeting by itself, over
 * the prices and the footer links. On a desktop it opens Tawk's small window;
 * on a phone, Linara's chat window (chat-panel.ts): Tawk on the page itself
 * goes full screen there and locks the page. Without the two ids in this
 * build's environment, nothing.
 * Managers open the chat from the account sheet (open-support-chat.ts).
 */
export function SupportChat() {
  const t = useT();
  const [ready, setReady] = useState(false);

  useEffect(() => setReady(buildTawkConfig() !== null), []);

  if (!ready) return null;
  const label = t("common.chatWithSupport");
  // From sm up it sits exactly behind Tawk's own round close button while the chat is open.
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        const config = buildTawkConfig();
        if (isPhoneBrowser())
          openChatPanel(window, document, config, undefined, label, sayChatFailed);
        else openSupportChat(window, document, config, undefined, sayChatFailed);
      }}
      className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] sm:right-[26px] sm:bottom-[22px] z-40 grid h-14 w-14 place-items-center rounded-full bg-header-green text-white shadow-lift outline-none transition-[scale,background-color] duration-150 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-header-green-deep focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-95 animate-[ln-pop_350ms_cubic-bezier(0.2,0.9,0.3,1.2)_600ms_both] motion-reduce:animate-none motion-reduce:transition-none"
    >
      <MessageCircle className="h-6 w-6" aria-hidden />
    </button>
  );
}
