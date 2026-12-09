import { buildTawkConfig, openSupportChat, type TawkVisitor } from "@/lib/support-chat/tawk";

/** The build has Tawk ids, so "Chat with support" has somewhere to go. */
export function supportChatAvailable(): boolean {
  return buildTawkConfig() !== null;
}

/**
 * "Chat with support" in the account sheet: opens the chat window with the
 * signed-in manager named to the support team (name, email and the server's
 * secure-mode signature). If that lookup fails the chat still opens, anonymous.
 */
export async function openManagerSupportChat(token: string | null): Promise<void> {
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
  openSupportChat(window, document, config, visitor);
}
