import { toast } from "sonner";

import { currentT } from "@/lib/i18n/current-t";
import { openChatPanel } from "@/lib/support-chat/chat-panel";
import {
  buildTawkConfig,
  isPhoneBrowser,
  openSupportChat,
  type TawkVisitor,
} from "@/lib/support-chat/tawk";

/** The build has Tawk ids, so "Chat with support" has somewhere to go. */
export function supportChatAvailable(): boolean {
  return buildTawkConfig() !== null;
}

/** The chat was asked for and won't open (an ad blocker, the connection): say so. */
export function sayChatFailed(): void {
  toast.error(currentT()("common.chatDidntOpen"));
}

/**
 * "Chat with support" in the account sheet: opens the chat with the signed-in
 * manager named to the support team (name, email and the server's
 * secure-mode signature). If that lookup fails the chat still opens,
 * anonymous. On a desktop it is Tawk's own small window; on a phone,
 * Linara's chat window with Tawk inside (chat-panel.ts).
 */
export async function openManagerSupportChat(token: string | null, label: string): Promise<void> {
  const config = buildTawkConfig();
  if (!config) return;
  let visitor: TawkVisitor | undefined;
  if (token) {
    try {
      // Loaded on tap: the landing page never pulls in the server function.
      const { getSupportVisitorFn } = await import("./support-visitor.actions");
      visitor = (await getSupportVisitorFn({ data: { token } })) ?? undefined;
    } catch {
      visitor = undefined;
    }
  }
  if (isPhoneBrowser()) openChatPanel(window, document, config, visitor, label, sayChatFailed);
  else openSupportChat(window, document, config, visitor, sayChatFailed);
}
