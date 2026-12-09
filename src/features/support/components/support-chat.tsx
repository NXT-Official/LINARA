import { useEffect } from "react";

import { buildTawkConfig, loadTawk } from "@/lib/support-chat/tawk";

/**
 * The Tawk.to chat bubble. Renders nothing itself: Tawk draws its own
 * button. Without the two ids in this build's environment it does nothing.
 * With a token, the support team sees the signed-in account's name and email.
 */
export function SupportChat({ token }: { token?: string | null }) {
  useEffect(() => {
    const config = buildTawkConfig();
    if (!config) return;
    if (!token) {
      loadTawk(window, document, config);
      return;
    }
    let live = true;
    // Loaded only for a signed-in manager: the landing page never pulls in
    // the server function or its Supabase client.
    import("../support-visitor.actions")
      .then(({ getSupportVisitorFn }) => getSupportVisitorFn({ data: { token } }))
      .catch(() => null)
      .then((visitor) => {
        if (live) loadTawk(window, document, config, visitor ?? undefined);
      });
    return () => {
      live = false;
    };
  }, [token]);
  return null;
}
