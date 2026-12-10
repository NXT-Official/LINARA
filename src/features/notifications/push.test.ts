import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pushToHelper, type PushMessage } from "./push";
import { renderPush } from "./push.messages";
import { pushLocale } from "./push.utils";

/**
 * Pushes in each phone's own language (owner decision, 2026-12-10). Only the
 * boundaries are faked: Expo's push API (fetch) and the two RPCs the sender
 * calls. What is asserted is what Expo would receive, per phone.
 */

type Row = {
  token: string;
  last_ticket_id?: string | null;
  last_sent_at?: string | null;
  locale?: string | null;
};
type ExpoMessage = { to: string; title: string; body: string; priority: string; data: unknown };

function fakeClient(rows: unknown[] | null, error: { message: string } | null = null) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc: vi.fn(async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      if (fn === "helper_push_tokens") return { data: rows, error };
      return { data: null, error: null };
    }),
  } as unknown as SupabaseClient;
  return { client, calls };
}

let sent: ExpoMessage[][] = [];
let tickets: (n: number) => unknown[] = (n) =>
  Array.from({ length: n }, (_, i) => ({ status: "ok", id: `ticket-${i}` }));

beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { body: string }) => {
      if (url.endsWith("/getReceipts")) {
        return new Response(JSON.stringify({ data: {} }), { status: 200 });
      }
      const messages = JSON.parse(init.body) as ExpoMessage[];
      sent.push(messages);
      return new Response(JSON.stringify({ data: tickets(messages.length) }), { status: 200 });
    }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  tickets = (n) => Array.from({ length: n }, (_, i) => ({ status: "ok", id: `ticket-${i}` }));
});

const phone = (lang: string | null | undefined, extra: Partial<Row> = {}): Row => ({
  token: `ExponentPushToken[${String(lang)}]`,
  last_ticket_id: null,
  last_sent_at: null,
  ...(lang === undefined ? {} : { locale: lang }),
  ...extra,
});

/** Every kind, with the exact text each language must show. */
const CASES: { message: PushMessage; expect: Record<string, [string, string]> }[] = [
  {
    message: { kind: "newTask", task: "Maglaba", from: "Ben" },
    expect: {
      fil: ["Bagong task mula kay Ben", "Maglaba"],
      en: ["New task from Ben", "Maglaba"],
      es: ["Nueva tarea de Ben", "Maglaba"],
      "zh-CN": ["来自Ben的新任务", "Maglaba"],
      ja: ["Benさんから新しいタスク", "Maglaba"],
    },
  },
  {
    message: { kind: "newTask", task: "Maglaba", from: null },
    expect: {
      fil: ["Bagong task", "Maglaba"],
      en: ["New task", "Maglaba"],
      es: ["Nueva tarea", "Maglaba"],
      "zh-CN": ["新任务", "Maglaba"],
      ja: ["新しいタスク", "Maglaba"],
    },
  },
  {
    message: { kind: "emergencyTask", task: "Sunog!", from: "Ben" },
    expect: {
      fil: ["Emergency task mula kay Ben", "Sunog!"],
      en: ["Emergency task from Ben", "Sunog!"],
      es: ["Tarea urgente de Ben", "Sunog!"],
      "zh-CN": ["来自Ben的紧急任务", "Sunog!"],
      ja: ["Benさんから緊急タスク", "Sunog!"],
    },
  },
  {
    message: { kind: "emergencyTask", task: "Sunog!", from: "" },
    expect: {
      fil: ["Emergency task", "Sunog!"],
      en: ["Emergency task", "Sunog!"],
      es: ["Tarea urgente", "Sunog!"],
      "zh-CN": ["紧急任务", "Sunog!"],
      ja: ["緊急タスク", "Sunog!"],
    },
  },
  {
    message: { kind: "taskCancelled", task: "Plantsa" },
    expect: {
      fil: ["Kinansela ang task", "Plantsa"],
      en: ["Task cancelled", "Plantsa"],
      es: ["Tarea cancelada", "Plantsa"],
      "zh-CN": ["任务已取消", "Plantsa"],
      ja: ["タスクが取り消されました", "Plantsa"],
    },
  },
  {
    message: { kind: "taskMoved", task: "Plantsa" },
    expect: {
      fil: ["Inilipat ang task", "Plantsa: binago ang oras."],
      en: ["Task moved", "Plantsa: the time changed."],
      es: ["Tarea cambiada de hora", "Plantsa: cambió la hora."],
      "zh-CN": ["任务时间已更改", "Plantsa：时间已更改。"],
      ja: ["タスクの時間が変わりました", "Plantsa：時間が変わりました。"],
    },
  },
  {
    message: { kind: "scheduleMoved", appointment: "Dentist" },
    expect: {
      fil: [
        "May binago sa schedule mo",
        "Inilipat ang Dentist, kaya gumalaw din ang oras ng task mo. Tingnan sa Today.",
      ],
      en: [
        "Your schedule changed",
        "Dentist was moved, so your task times moved too. Check Today.",
      ],
      es: [
        "Tu horario cambió",
        "Se movió Dentist, así que también cambió la hora de tus tareas. Míralo en Hoy.",
      ],
      "zh-CN": ["你的日程有变动", "Dentist已调整，你的任务时间也随之变动。请在“今天”查看。"],
      ja: [
        "予定が変わりました",
        "Dentistが移動したため、タスクの時間も変わりました。「今日」で確認してください。",
      ],
    },
  },
  {
    message: { kind: "request", content: "Bili ng yelo", from: "Ben" },
    expect: {
      fil: ["Utos mula kay Ben", "Bili ng yelo"],
      en: ["Quick request from Ben", "Bili ng yelo"],
      es: ["Petición rápida de Ben", "Bili ng yelo"],
      "zh-CN": ["来自Ben的快捷请求", "Bili ng yelo"],
      ja: ["Benさんからクイックリクエスト", "Bili ng yelo"],
    },
  },
  {
    message: { kind: "emergencyRequest", content: "Tumawag ka!", from: "Ben" },
    expect: {
      fil: ["Emergency mula kay Ben", "Tumawag ka!"],
      en: ["Emergency from Ben", "Tumawag ka!"],
      es: ["Urgencia de Ben", "Tumawag ka!"],
      "zh-CN": ["来自Ben的紧急通知", "Tumawag ka!"],
      ja: ["Benさんから緊急の連絡", "Tumawag ka!"],
    },
  },
];

describe("renderPush", () => {
  for (const c of CASES) {
    for (const [lang, [title, body]] of Object.entries(c.expect)) {
      it(`${c.message.kind} in ${lang}${JSON.stringify(c.message).includes('"from":"Ben"') ? " (from Ben)" : ""}`, () => {
        expect(renderPush(c.message, pushLocale(lang))).toEqual({ title, body });
      });
    }
  }

  it("never interpolates or nests what a manager typed", () => {
    const hostile = "{name} {{task}} $t(push.newTask) <b>x</b> \u{1F373}";
    expect(renderPush({ kind: "newTask", task: hostile, from: "{task}" }, "en")).toEqual({
      title: "New task from {task}",
      body: hostile,
    });
    expect(renderPush({ kind: "taskMoved", task: hostile }, "fil").body).toBe(
      `${hostile}: binago ang oras.`,
    );
    expect(
      renderPush({ kind: "scheduleMoved", appointment: "$t(push.taskMoved)" }, "en").body,
    ).toBe("$t(push.taskMoved) was moved, so your task times moved too. Check Today.");
  });
});

describe("pushLocale", () => {
  it("keeps the five languages, reads the mobile app's tl as Filipino", () => {
    for (const l of ["en", "fil", "es", "zh-CN", "ja"]) expect(pushLocale(l)).toBe(l);
    expect(pushLocale("tl")).toBe("fil");
  });

  it("anything else is Filipino (what every push said before), never English", () => {
    for (const raw of [
      null,
      undefined,
      "",
      "fr",
      "EN",
      "zh",
      "en-US",
      42,
      {},
      "fil ".repeat(9999),
    ]) {
      expect(pushLocale(raw)).toBe("fil");
    }
  });
});

describe("pushToHelper", () => {
  it("one message per phone, each in that phone's language", async () => {
    const { client } = fakeClient([
      phone("en"),
      phone("ja"),
      phone(null),
      phone("fr"),
      phone(undefined), // a database before add-push-locale.sql: no locale column
      phone("zh-CN"),
      phone("es"),
      phone("fil"),
    ]);
    await pushToHelper(client, "helper-1", {
      message: { kind: "newTask", task: "Maglaba", from: "Ben" },
      url: "/today",
      urgent: true,
    });
    expect(sent).toHaveLength(1);
    const byPhone = Object.fromEntries(sent[0].map((m) => [m.to, m.title]));
    expect(byPhone).toEqual({
      "ExponentPushToken[en]": "New task from Ben",
      "ExponentPushToken[ja]": "Benさんから新しいタスク",
      "ExponentPushToken[null]": "Bagong task mula kay Ben",
      "ExponentPushToken[fr]": "Bagong task mula kay Ben",
      "ExponentPushToken[undefined]": "Bagong task mula kay Ben",
      "ExponentPushToken[zh-CN]": "来自Ben的新任务",
      "ExponentPushToken[es]": "Nueva tarea de Ben",
      "ExponentPushToken[fil]": "Bagong task mula kay Ben",
    });
    expect(sent[0].every((m) => m.body === "Maglaba" && m.priority === "high")).toBe(true);
    expect(sent[0].every((m) => JSON.stringify(m.data) === JSON.stringify({ url: "/today" }))).toBe(
      true,
    );
  });

  it("still reads the bare-string tokens of a database before add-push-token-pruning.sql", async () => {
    const { client } = fakeClient(["ExponentPushToken[bare]"]);
    await pushToHelper(client, "helper-1", {
      message: { kind: "taskCancelled", task: "Plantsa" },
      url: "/week",
    });
    expect(sent[0]).toMatchObject([
      {
        to: "ExponentPushToken[bare]",
        title: "Kinansela ang task",
        body: "Plantsa",
        priority: "default",
      },
    ]);
  });

  it("settles tickets against the right phone when languages differ", async () => {
    tickets = () => [
      { status: "ok", id: "t-en" },
      { status: "error", details: { error: "DeviceNotRegistered" } },
      { status: "ok", id: "t-es" },
    ];
    const { client, calls } = fakeClient([phone("en"), phone("ja"), phone("es")]);
    await pushToHelper(client, "helper-1", {
      message: { kind: "taskMoved", task: "Plantsa" },
      url: "/week",
    });
    const settle = calls.find((c) => c.fn === "settle_helper_push_tokens");
    expect(settle?.args).toEqual({
      p_helper_id: "helper-1",
      p_dead: ["ExponentPushToken[ja]"],
      p_sent: [
        { token: "ExponentPushToken[en]", ticketId: "t-en" },
        { token: "ExponentPushToken[es]", ticketId: "t-es" },
      ],
    });
  });

  it("no phones, or the token read failing: nothing sent, nothing thrown", async () => {
    await pushToHelper(fakeClient([]).client, "h", {
      message: { kind: "taskCancelled", task: "x" },
      url: "/week",
    });
    await pushToHelper(fakeClient(null, { message: "Forbidden" }).client, "h", {
      message: { kind: "taskCancelled", task: "x" },
      url: "/week",
    });
    expect(sent).toEqual([]);
  });

  it("Expo down: the write it announces is not failed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      }),
    );
    await expect(
      pushToHelper(fakeClient([phone("en")]).client, "h", {
        message: { kind: "request", content: "x", from: "Ben" },
        url: "/today",
      }),
    ).resolves.toBeUndefined();
  });
});
