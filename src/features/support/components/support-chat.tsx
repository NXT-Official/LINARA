import { MessageCircle } from "lucide-react";
import { useEffect, useState } from "react";

import { openChatPanel } from "@/lib/support-chat/chat-panel";
import { buildTawkConfig, isPhoneBrowser, showChatBubble } from "@/lib/support-chat/tawk";
import { sayChatFailed } from "@/features/support/open-support-chat";
import { useT } from "@/lib/i18n/locale-context";

/**
 * The landing page's chat. On a desktop, Tawk's own bubble and small
 * window. On a phone, Linara's own button opening Linara's chat window
 * (chat-panel.ts): Tawk on the page itself goes full screen there and locks
 * the page. Without the two ids in this build's environment, nothing.
 * Managers open the chat from the account sheet (open-support-chat.ts).
 */
export function SupportChat() {
  const t = useT();
  const [phone, setPhone] = useState(false);

  useEffect(() => {
    const config = buildTawkConfig();
    if (!config) return;
    if (isPhoneBrowser()) setPhone(true);
    else showChatBubble(window, document, config);
  }, []);

  if (!phone) return null;
  const label = t("common.chatWithSupport");
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() =>
        openChatPanel(window, document, buildTawkConfig(), undefined, label, sayChatFailed)
      }
      className="fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 grid h-14 w-14 place-items-center rounded-full bg-header-green text-white shadow-lift outline-none transition-[scale,background-color] duration-150 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-header-green-deep focus-visible:ring-2 focus-visible:ring-header-green focus-visible:ring-offset-2 active:scale-95 animate-[ln-pop_350ms_cubic-bezier(0.2,0.9,0.3,1.2)_600ms_both] motion-reduce:animate-none motion-reduce:transition-none"
    >
      <MessageCircle className="h-6 w-6" aria-hidden />
    </button>
  );
}
