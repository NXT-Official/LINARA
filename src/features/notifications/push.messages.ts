import { translate } from "@/lib/i18n/instance";
import type { Locale } from "@/lib/i18n/locales";

/**
 * What a push to a helper says, as a kind and its values rather than text:
 * the sender writes it once per phone, in that phone's language
 * (supabase/add-push-locale.sql). The copy is src/locales/<language>/push.json;
 * Filipino is what every push said before.
 *
 * `task`, `appointment` and `content` are what the manager typed and go out as
 * they are. `from` is the manager's name; empty or missing drops "from ...".
 */
export type PushMessage =
  | { kind: "newTask"; task: string; from?: string | null }
  | { kind: "emergencyTask"; task: string; from?: string | null }
  | { kind: "taskCancelled"; task: string }
  | { kind: "taskMoved"; task: string }
  | { kind: "scheduleMoved"; appointment: string }
  | { kind: "request"; content: string; from: string }
  | { kind: "emergencyRequest"; content: string; from: string };

/**
 * The push's title and body in one language. Never `currentT()`: that is the
 * manager's language from the request, and these are read by the helper.
 */
export function renderPush(message: PushMessage, locale: Locale): { title: string; body: string } {
  const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string>) =>
    translate(locale, key, vars);
  switch (message.kind) {
    case "newTask":
      return {
        title: message.from ? t("push.newTaskFrom", { name: message.from }) : t("push.newTask"),
        body: message.task,
      };
    case "emergencyTask":
      return {
        title: message.from
          ? t("push.emergencyTaskFrom", { name: message.from })
          : t("push.emergencyTask"),
        body: message.task,
      };
    case "taskCancelled":
      return { title: t("push.taskCancelled"), body: message.task };
    case "taskMoved":
      return { title: t("push.taskMoved"), body: t("push.taskMovedBody", { task: message.task }) };
    case "scheduleMoved":
      return {
        title: t("push.scheduleMoved"),
        body: t("push.scheduleMovedBody", { appointment: message.appointment }),
      };
    case "request":
      return { title: t("push.requestFrom", { name: message.from }), body: message.content };
    case "emergencyRequest":
      return { title: t("push.emergencyFrom", { name: message.from }), body: message.content };
  }
}
