import { createServerFn } from "@tanstack/react-start";

import { createAuthedClient } from "@/lib/supabase";
import { R } from "@/lib/input-rules";
import { input } from "@/lib/input-validation";

import type { TawkVisitor } from "@/lib/support-chat/tawk";
import { signVisitorEmail } from "./support-visitor.server";

/**
 * Who the support chat says is writing: the signed-in account's own name and
 * email, read from Supabase with its token (never taken from the browser),
 * and the email's secure-mode signature. Anything going wrong gives null and
 * the chat stays anonymous rather than failing.
 */
export const getSupportVisitorFn = createServerFn({ method: "POST" })
  .validator(input<{ token: string }>({ token: R.token }))
  .handler(async ({ data }): Promise<TawkVisitor | null> => {
    try {
      const client = createAuthedClient(data.token);
      const { data: auth, error } = await client.auth.getUser();
      if (error || !auth.user?.email) return null;
      const { data: profile } = await client
        .from("user_profiles")
        .select("full_name")
        .eq("id", auth.user.id)
        .maybeSingle();
      const email = auth.user.email;
      return {
        name: (profile as { full_name?: string } | null)?.full_name ?? null,
        email,
        hash: signVisitorEmail(email, process.env.TAWK_API_KEY),
      };
    } catch {
      return null;
    }
  });
