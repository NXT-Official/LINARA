import { useEffect } from "react";

import { buildTawkConfig, showChatBubble } from "@/lib/support-chat/tawk";

/**
 * The Tawk.to chat bubble, for the landing page only. Renders nothing itself:
 * Tawk draws its own button. Without the two ids in this build's environment
 * it does nothing. Managers open the chat from the account sheet instead
 * (open-support-chat.ts).
 */
export function SupportChat() {
  useEffect(() => {
    showChatBubble(window, document, buildTawkConfig());
  }, []);
  return null;
}
