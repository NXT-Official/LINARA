import { beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN } from "@/test/ids";

/**
 * A stale tab, or a second device, must never write into the household the
 * account switched to. Every manager write names the household its screen was
 * showing, and the server refuses (HOUSEHOLD_CHANGED) when the account is in
 * another one now.
 *
 * Boundaries only: the server-function wrapper (which runs the validator and
 * passes the client's context, as the real one does), the Supabase client, the
 * network (fetch) and the locale cookie. The handlers and the household check
 * are the real code. The Pay & HR switch is turned on so the pay writes reach
 * the household check (with it off they refuse earlier, which other tests
 * cover).
 */

const H1 = "10000000-0000-4000-8000-000000000001"; // the household the screen shows
const H2 = "10000000-0000-4000-8000-000000000002"; // where the account is now

vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate: (d: unknown) => unknown = (d) => d;
    const builder = {
      middleware: () => builder,
      validator: (fn: (d: unknown) => unknown) => {
        validate = fn;
        return builder;
      },
      inputValidator: (fn: (d: unknown) => unknown) => builder.validator(fn),
      handler: (fn: (ctx: { data: unknown; context: unknown }) => unknown) =>
        Object.assign(
          async (opts?: { data?: unknown; context?: unknown }) =>
            fn({ data: validate(opts?.data), context: opts?.context }),
          { __serverFn: true },
        ),
    };
    return builder;
  },
}));
vi.mock("@/lib/i18n/locale-cookie", () => ({ readLocale: () => "en" }));
vi.mock("@/lib/pay-hr", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/pay-hr")>()),
  assertPayHrEnabled: () => {},
}));

type Filter = [string, unknown];
type Mutation = {
  table: string;
  op: "insert" | "update" | "upsert" | "delete";
  payload: unknown;
  filters: Filter[];
  returning: boolean;
};

const db = vi.hoisted(() => ({
  user: { id: "00000000-0000-4000-8000-0000000000aa" } as { id: string } | null,
  profile: null as null | { household_id: string | null; user_type: string; full_name: string },
  householdName: "Beach House",
  /** What a write's .select() hands back: [] plays "RLS hid the row" (0 rows). */
  returned: [{ id: "row-1" }] as unknown[],
  mutations: [] as Mutation[],
  selects: [] as { table: string; filters: Filter[] }[],
  rpcs: [] as { name: string; args: unknown }[],
  uploads: [] as string[],
  fetches: [] as string[],
}));

vi.mock("@/lib/supabase", () => {
  const rowFor = (table: string, single = false): Record<string, unknown> | null => {
    if (table === "user_profiles") return db.profile ? { id: db.user?.id, ...db.profile } : null;
    // addTaskPhotoFn reads the one task it adds to (under row security): the
    // shown household's own. Lists of tickets stay empty, as before.
    if (table === "tickets" && single)
      return { id: "50000000-0000-4000-8000-000000000001", household_id: db.profile?.household_id };
    if (table === "households") {
      return {
        id: db.profile?.household_id,
        name: db.householdName,
        petty_cash_budget: 1500,
        board_closed: false,
        board_date: "2026-12-02",
        timezone: "Asia/Manila",
      };
    }
    return null;
  };

  const query = (table: string) => {
    const state = {
      filters: [] as Filter[],
      mutation: null as Mutation | null,
    };
    const result = (single: boolean) => {
      if (state.mutation) {
        const rows = db.returned;
        return single ? { data: rows[0] ?? null, error: null } : { data: rows, error: null };
      }
      db.selects.push({ table, filters: state.filters });
      const row = rowFor(table, single);
      if (single)
        return { data: row, error: row ? null : { message: "no rows", code: "PGRST116" } };
      return { data: row ? [row] : [], error: null, count: 0 };
    };
    const mutate = (op: Mutation["op"], payload?: unknown) => {
      state.mutation = { table, op, payload, filters: state.filters, returning: false };
      db.mutations.push(state.mutation);
      return q;
    };
    const filter =
      (name: string) =>
      (...args: unknown[]) => {
        state.filters.push([String(args[0]), name === "eq" ? args[1] : [name, ...args.slice(1)]]);
        return q;
      };
    const q: Record<string, unknown> = {
      select: () => {
        if (state.mutation) state.mutation.returning = true;
        return q;
      },
      insert: (p: unknown) => mutate("insert", p),
      update: (p: unknown) => mutate("update", p),
      upsert: (p: unknown) => mutate("upsert", p),
      delete: () => mutate("delete"),
      eq: filter("eq"),
      neq: filter("neq"),
      in: filter("in"),
      is: filter("is"),
      not: filter("not"),
      or: (expr: string) => {
        state.filters.push(["or", expr]);
        return q;
      },
      gte: filter("gte"),
      gt: filter("gt"),
      lt: filter("lt"),
      lte: filter("lte"),
      ilike: filter("ilike"),
      order: () => q,
      limit: () => q,
      range: () => q,
      single: async () => result(true),
      maybeSingle: async () => result(true),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(result(false)).then(resolve, reject),
    };
    return q;
  };

  const rpcResult = (name: string, args: unknown) => {
    db.rpcs.push({ name, args });
    const row = {
      id: "row-1",
      code: "ABCD2345",
      role: "co_manager",
      expires_at: "2026-12-09T00:00:00Z",
      helper_id: "h",
      household_id: H2,
      user_type: "primary_manager",
      payslip_id: "p",
      net_pay: 1,
      resulting_status: "approved",
      balance_after: 0,
    };
    const res = { data: [row], error: null };
    return {
      single: async () => ({ data: row, error: null }),
      maybeSingle: async () => ({ data: row, error: null }),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(res).then(resolve, reject),
    };
  };

  const client = {
    auth: { getUser: async () => ({ data: { user: db.user }, error: null }) },
    from: query,
    rpc: rpcResult,
    storage: {
      from: () => ({
        upload: async (path: string) => {
          db.uploads.push(path);
          return { data: { path }, error: null };
        },
        remove: async (paths: string[]) => {
          db.uploads.push(...paths.map((p) => `remove:${p}`));
          return { data: [], error: null };
        },
        createSignedUrls: async () => ({ data: [], error: null }),
      }),
    },
  };
  return { supabaseClient: client, createAuthedClient: () => client };
});

const fetchMock = vi.fn(async (url: unknown) => {
  db.fetches.push(String(url));
  return new Response(JSON.stringify({}), { status: 200 });
});
vi.stubGlobal("fetch", fetchMock);

import * as appointments from "@/features/appointments/appointment.actions";
import * as groceryRuns from "@/features/groceries/grocery-runs.actions";
import * as grocery from "@/features/groceries/grocery.actions";
import * as leave from "@/features/leave/leave.actions";
import * as ledger from "@/features/ledger/ledger.actions";
import * as restOff from "@/features/ledger/rest-off.actions";
import * as pantry from "@/features/pantry/pantry.actions";
import * as pay from "@/features/pay/pay.actions";
import * as payoutAccount from "@/features/pay/payout-account.actions";
import * as household from "@/features/people/household.actions";
import * as people from "@/features/people/people.actions";
import * as stations from "@/features/people/stations.actions";
import * as plan from "@/features/plan/plan.actions";
import * as sharing from "@/features/sharing/sharing.actions";
import * as tasks from "@/features/tasks/task.actions";
import * as taskPhotos from "@/features/tasks/task-photos.actions";
import * as teams from "@/features/teams/teams.actions";
import * as utos from "@/features/utos/utos.actions";

type ServerFn = (opts: { data?: unknown; context?: unknown }) => Promise<unknown>;

const MODULES: Record<string, Record<string, unknown>> = {
  appointments,
  groceryRuns,
  grocery,
  leave,
  ledger,
  restOff,
  pantry,
  pay,
  payoutAccount,
  household,
  people,
  stations,
  plan,
  sharing,
  tasks,
  taskPhotos,
  teams,
  utos,
};

/** Every server function the actions files export, by name. */
const SERVER_FNS: Record<string, ServerFn> = Object.fromEntries(
  Object.values(MODULES).flatMap((mod) =>
    Object.entries(mod).filter(
      ([, v]) => typeof v === "function" && (v as { __serverFn?: boolean }).__serverFn,
    ),
  ),
) as Record<string, ServerFn>;

// A real JPEG's first bytes, base64: what shrinkPhoto sends.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]).toString("base64");
const ISO = "2026-12-02T08:00:00.000Z";
const HP = "20000000-0000-4000-8000-000000000001";
const ROW = "50000000-0000-4000-8000-000000000001";

/** Enough of every field any write reads; each function picks what it needs. */
const BASE = {
  token: TOKEN,
  helperId: HP,
  helperIds: [HP],
  ticketId: ROW,
  itemId: ROW,
  itemIds: [ROW],
  id: ROW,
  entryId: ROW,
  valeId: ROW,
  flagId: ROW,
  requestId: ROW,
  payslipId: ROW,
  appointmentId: ROW,
  placeId: ROW,
  stationId: ROW,
  teamId: ROW,
  labelId: ROW,
  utoId: ROW,
  commentId: ROW,
  inviteId: ROW,
  routineId: ROW,
  userId: "00000000-0000-4000-8000-0000000000bb",
  householdId: "10000000-0000-4000-8000-000000000009",
  name: "MT Rice",
  qty: 1,
  unit: "kg",
  par: 2,
  category: "Pantry",
  title: "MT task",
  notes: "",
  note: "",
  content: "MT hi",
  senderName: "Ben",
  helperIdNull: null,
  scheduledStartIso: ISO,
  scheduledTimeIso: ISO,
  preps: [],
  fromIso: ISO,
  toIso: ISO,
  startDate: "2026-12-02",
  endDate: "2026-12-02",
  lastDay: "2026-12-02",
  date: "2026-12-02",
  closed: false,
  budget: 5000,
  amount: 100,
  reason: "vacation",
  decision: "approved",
  state: "seen",
  cost: 10,
  bought: true,
  status: "done",
  on: true,
  tone: "sand",
  employment: "live-in",
  pantryRole: "lead",
  role: "co_manager",
  payDaysPerYear: 313,
  policy: { silWaitsFirstYear: true, silDaysPerYear: 5 },
  location: "Clinic",
  body: "hello",
  patch: { title: "MT new title" },
  photo: JPEG,
  thumb: JPEG,
  shiftStart: "07:00",
  shiftEnd: "19:00",
  weeklyRestDay: 0,
  monthlyRate: 7000,
  paydayInterval: "monthly",
  station: "Cook",
  kind: "sil",
  adjustMinutes: 5,
  autoMinutes: 5,
  doneTsIso: ISO,
  resolution: "rest",
  method: "CASH",
  paidOn: "2026-12-01",
  channelCode: "PH_GCASH",
  description: "d",
  steps: [],
  toolsRequired: [],
  safetyProtocol: "s",
  reassignTo: null,
  shopOn: null,
  code: "ABCD2345",
  detail: "",
  draft: {
    title: "MT run",
    teamId: null,
    shopOn: null,
    ticketId: null,
    note: "",
    cashGiven: null,
    shopperIds: [],
    weekday: null,
    cashDefault: null,
    items: [],
  },
  tasks: [
    {
      series: ROW,
      dayIso: "2026-12-02",
      title: "MT routine",
      helperId: null,
      scheduledStartIso: ISO,
      recurrence: ["daily"],
    },
  ],
};

/** Per function, what differs from BASE. */
const OVERRIDES: Record<string, Record<string, unknown>> = {
  insertTicketFn: { helperId: null },
  insertLedgerEntryFn: { kind: "task", reason: "override" },
  recordLeaveFn: { kind: "sil", reason: "vacation" },
  moveGroceryItemsFn: { runId: null },
  recordOffAppPaymentFn: { kind: "regular" },
  initiatePayoutFn: { kind: "regular" },
  setGroceryRunStatusFn: { status: "done" },
  setGroceryBudgetFn: { teamId: null },
  setHelperExtraStationsFn: { extraStations: ["Driver"] },
};

/**
 * Every manager write that changes a household's rows. Each must go through
 * the household check. A new exported server function fails the suite until
 * it is added here, to READS, or to ACCOUNT (with a reason).
 */
const WRITES = [
  // tasks
  "insertHouseSopFn",
  "unassignOpenTasksBetweenFn",
  "unassignForLeaveFn",
  "insertTicketFn",
  "spawnRoutineTasksFn",
  "insertRoutineTasksFn",
  "stopRepeatFn",
  "updateTicketFn",
  "deleteTicketFn",
  "openQueuedTicketsFn",
  "setBoardClosedFn",
  "setBoardDateFn",
  "addTicketCommentFn",
  "deleteTicketCommentFn",
  "addTaskPhotoFn",
  "deleteTaskPhotoFn",
  // pantry
  "insertPantryItemFn",
  "updatePantryItemQtyFn",
  "updatePantryItemFn",
  "deletePantryItemFn",
  // grocery list
  "insertGroceryItemFn",
  "updateGroceryItemFn",
  "setGroceryItemBoughtFn",
  "setGroceryItemCostFn",
  "deleteGroceryItemFn",
  "updateHouseholdBudgetFn",
  "addGroceryReceiptFn",
  // grocery runs
  "saveGroceryRunFn",
  "setGroceryRunStatusFn",
  "deleteGroceryRunFn",
  "moveGroceryItemsFn",
  "saveGroceryTemplateFn",
  "deleteGroceryTemplateFn",
  "startGroceryTemplateFn",
  "setGroceryBudgetFn",
  // leave
  "decideLeaveFn",
  "recordLeaveFn",
  "cancelLeaveFn",
  "setPayDaysPerYearFn",
  "setLeavePolicyFn",
  // ledger, vales, rest
  "insertLedgerEntryFn",
  "updateLedgerEntryFn",
  "setHelperDefaultResolutionFn",
  "insertValeFn",
  "decideValeFn",
  "decideRestOffRequestFn",
  // pay
  "recordOffAppPaymentFn",
  "withdrawOffAppPaymentFn",
  "initiatePayoutFn",
  "reconcilePayoutFn",
  // managers
  "leaveHouseholdFn",
  "setManagerRoleFn",
  "removeManagerFn",
  "createManagerInviteFn",
  "revokeManagerInviteFn",
  // people
  "inviteHelperFn",
  "renewHelperInviteFn",
  "resolveInviteFlagFn",
  "cancelInviteFn",
  "endEmploymentFn",
  "updateHelperScheduleFn",
  "updateHelperWageFn",
  "updateHelperPantryRoleFn",
  // stations
  "createStationFn",
  "renameStationFn",
  "deleteStationFn",
  "setHelperStationFn",
  "setHelperExtraStationsFn",
  "setHelperEmploymentFn",
  // sharing and places
  "setHelperHouseholdFn",
  "setSharedTeamFn",
  "setCoverFn",
  "createPlaceFn",
  "updatePlaceFn",
  "deletePlaceFn",
  // teams and labels
  "createTeamFn",
  "renameTeamFn",
  "deleteTeamFn",
  "createLabelFn",
  "updateLabelFn",
  "deleteLabelFn",
  "setHelpersTeamFn",
  "setLabelOnHelpersFn",
  // quick requests
  "insertUtoFn",
  "ackUtoFn",
  "clearAllUtosForHelpersFn",
  // appointments
  "createAppointmentFn",
  "rescheduleAppointmentFn",
  "deleteAppointmentFn",
  "setAppointmentLocationFn",
];

/** Read only (AI previews included: they suggest, nothing is saved). */
const READS = [
  "parseSchedulerFn",
  "listAppointmentsFn",
  "listGroceryBoardFn",
  "listGroceryHistoryFn",
  "listGroceryReceiptsFn",
  "signEvidenceDownloadsFn",
  "listLeaveFn",
  "getLeaveBalancesFn",
  "getLeavePolicyFn",
  "listLedgerEntriesFn",
  "listValesFn",
  "listRestOffRequestsFn",
  "getRestOwedBalanceFn",
  "getRestOwedBalancesFn",
  "listPantryItemsFn",
  "listPayslipsFn",
  "getHouseholdCutoffFn",
  "getHelperPayCutoffFn",
  "listPayPeriodsForFn",
  "getThirteenthMonthFn",
  "getUnpaidLeaveDueFn",
  "previewPaymentFn",
  "getPayoutAccountFn",
  "listMyHouseholdsFn",
  "managerRosterFn",
  "listManagerInvitesFn",
  "lookupManagerInviteFn",
  "getManagerProfileFn",
  "listHelperProfilesFn",
  "listInviteFlagsFn",
  "employmentEndPreviewFn",
  "getAccountDeletionFn",
  "listStationsFn",
  "getMyBillingFn",
  "getCatalogFn",
  "listSharedTimeOffFn",
  "listBusyElsewhereFn",
  "listSharingFn",
  "generateSopFn",
  "listTicketsFn",
  "listTicketsBetweenFn",
  "searchTicketsFn",
  "countOpenTasksBetweenFn",
  "listRepeatingTicketsFn",
  "getBoardClosedFn",
  "getServerNowFn",
  "listTicketCommentsFn",
  "listTaskPhotosFn",
  "getTaskPhotoRuleFn",
  "listCommentActivityFn",
  "listTeamsAndLabelsFn",
  "listUtosFn",
  "listUtosForHelpersFn",
  "routeUtosFn",
];

/** Writes about the account, not a household's rows: a stale tab can't misplace them. */
const ACCOUNT: Record<string, string> = {
  switchHouseholdFn: "moves the account; it is how a household is chosen",
  createHouseholdFn: "makes a new household and moves the account into it",
  claimManagerInviteFn: "joins a household by code and moves the account into it",
  resolveManagerLoginFn: "sign-in",
  refreshManagerSessionFn: "token renewal",
  finishBootstrapFn: "first set-up, before there is a household",
  completePasswordResetFn: "the account's password",
  requestAccountDeletionFn: "the whole account, every household",
  cancelAccountDeletionFn: "the whole account, every household",
  changeToFreeFn: "billing is per manager account (billing_subscriptions.manager_id)",
  startTrialFn: "billing is per manager account",
  cancelPlanFn: "billing is per manager account",
  resumePlanFn: "billing is per manager account",
  removeAddonsFn: "billing is per manager account",
  saveSelectionFn: "billing is per manager account",
  startCheckoutFn: "billing is per manager account",
};

const input = (name: string) => ({ ...BASE, ...(OVERRIDES[name] ?? {}) });
const call = (name: string, context?: unknown, data: unknown = input(name)) =>
  SERVER_FNS[name]({ data, context });
const shown = (id: unknown) => ({ shownHouseholdId: id });
const writesIssued = () =>
  db.mutations.length + db.rpcs.length + db.uploads.length + db.fetches.length;

beforeEach(() => {
  db.user = { id: "00000000-0000-4000-8000-0000000000aa" };
  db.profile = { household_id: H2, user_type: "primary_manager", full_name: "Ben" };
  db.householdName = "Beach House";
  db.returned = [{ id: "row-1" }];
  db.mutations = [];
  db.selects = [];
  db.rpcs = [];
  db.uploads = [];
  db.fetches = [];
  fetchMock.mockClear();
});

describe("every exported server function is classified", () => {
  it("is a household write, a read, or an account write; nothing is left out", () => {
    const known = new Set([...WRITES, ...READS, ...Object.keys(ACCOUNT)]);
    const unclassified = Object.keys(SERVER_FNS).filter((n) => !known.has(n));
    expect(unclassified).toEqual([]);
    // And no name in the lists that doesn't exist (a rename would hide it).
    expect([...known].filter((n) => !(n in SERVER_FNS))).toEqual([]);
  });

  it.each(READS)("%s, listed as a read, changes no table and uploads nothing", async (name) => {
    db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
    await call(name, shown(H1)).catch(() => undefined);
    expect(db.mutations).toEqual([]);
    expect(db.uploads).toEqual([]);
  });
});

describe("a write from a screen showing another household", () => {
  it.each(WRITES)(
    "%s: refused with HOUSEHOLD_CHANGED and the current household, nothing written",
    async (name) => {
      const err = await call(name, shown(H1)).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toMatchObject({
        code: "HOUSEHOLD_CHANGED",
        householdId: H2,
        householdName: "Beach House",
        message: "You switched to Beach House on another device. This page will reload.",
      });
      expect(db.mutations).toEqual([]);
      expect(db.rpcs).toEqual([]);
      expect(db.uploads).toEqual([]);
      expect(db.fetches).toEqual([]);
    },
  );

  it.each(WRITES)("%s: an account with no household now is refused too", async (name) => {
    db.profile = { household_id: null, user_type: "primary_manager", full_name: "Ben" };
    await expect(call(name, shown(H1))).rejects.toMatchObject({
      code: "HOUSEHOLD_CHANGED",
      householdId: null,
    });
    expect(writesIssued()).toBe(0);
  });

  it.each(WRITES)(
    "%s: a household id that isn't a uuid is rejected, nothing written",
    async (n) => {
      db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
      await expect(call(n, shown("not-a-household"))).rejects.toThrow(/out of date/);
      expect(writesIssued()).toBe(0);
    },
  );

  it.each([
    "",
    " ",
    `${H1} `,
    `${H1}x`,
    H1.replace(/-/g, ""),
    "10000000-0000-4000-8000-00000000000g",
    "'; delete from tickets; --",
    null,
    0,
    123,
    true,
    {},
    [H1],
    { id: H1 },
  ])("rejects %j as the shown household before touching the database", async (bad) => {
    db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
    for (const name of ["insertPantryItemFn", "updateTicketFn", "removeManagerFn"]) {
      await expect(call(name, shown(bad))).rejects.toThrow(/out of date/);
    }
    expect(writesIssued()).toBe(0);
  });
});

describe("a write from a screen showing the household the account is in", () => {
  // These stop before their write for a reason of their own when the
  // database answers with the test's generic rows; the household check let
  // them through, which is what this block is about.
  const STOPS_EARLY: Record<string, string> = {
    initiatePayoutFn: "Xendit payouts are off unless XENDIT_PAYOUTS=on",
    reconcilePayoutFn: "no payout attempt in the generic rows",
    recordOffAppPaymentFn: "no helper row in the generic rows",
  };

  it.each(WRITES)("%s: goes through, and writes", async (name) => {
    db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
    const err = await call(name, shown(H1)).then(
      () => null,
      (e: unknown) => e,
    );
    expect((err as { code?: string } | null)?.code).not.toBe("HOUSEHOLD_CHANGED");
    if (!(name in STOPS_EARLY)) {
      expect(err).toBeNull();
      expect(writesIssued()).toBeGreaterThan(0);
    }
  });

  it.each(WRITES)(
    "%s: a tab from before this release (no household sent) still works",
    async (n) => {
      db.profile = { household_id: H2, user_type: "primary_manager", full_name: "Ben" };
      const err = await call(n, undefined).then(
        () => null,
        (e: unknown) => e,
      );
      expect((err as { code?: string } | null)?.code).not.toBe("HOUSEHOLD_CHANGED");
      if (!(n in STOPS_EARLY)) expect(err).toBeNull();
    },
  );
});

describe("inserts name the household the screen showed", () => {
  const INSERTS: [string, string][] = [
    ["insertTicketFn", "tickets"],
    ["insertRoutineTasksFn", "tickets"],
    ["insertHouseSopFn", "house_sops"],
    ["insertPantryItemFn", "pantry_items"],
    ["insertGroceryItemFn", "grocery_items"],
    ["addGroceryReceiptFn", "grocery_receipts"],
    ["inviteHelperFn", "helper_profiles"],
    ["createStationFn", "household_stations"],
    ["createTeamFn", "household_teams"],
    ["createLabelFn", "household_labels"],
    ["insertUtoFn", "quick_utos"],
    ["saveGroceryRunFn", "grocery_runs"],
    ["saveGroceryTemplateFn", "grocery_templates"],
    ["setGroceryBudgetFn", "grocery_budgets"],
  ];

  it.each(INSERTS)("%s sets %s.household_id to the shown household", async (name, table) => {
    db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
    db.returned = [];
    const data =
      name === "saveGroceryRunFn" || name === "saveGroceryTemplateFn"
        ? { ...input(name), id: undefined }
        : input(name);
    await call(name, shown(H1), data).catch(() => undefined);
    const inserts = db.mutations.filter((m) => m.table === table && m.op === "insert");
    expect(inserts.length).toBeGreaterThan(0);
    for (const m of inserts) {
      for (const row of [m.payload].flat()) {
        expect(row).toMatchObject({ household_id: H1 });
      }
    }
  });

  it("puts a receipt in the shown household's folder", async () => {
    db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
    await call("addGroceryReceiptFn", shown(H1));
    expect(db.uploads.length).toBeGreaterThan(0);
    for (const path of db.uploads) expect(path.startsWith(`${H1}/receipts/`)).toBe(true);
  });

  it("a legacy tab's insert still lands in the account's household, as before", async () => {
    db.profile = { household_id: H2, user_type: "primary_manager", full_name: "Ben" };
    await call("insertPantryItemFn", undefined);
    const insert = db.mutations.find((m) => m.table === "pantry_items");
    expect(insert?.payload).toMatchObject({ household_id: H2, name: "MT Rice" });
  });
});

describe("household-row updates and bulk writes are pinned to the shown household", () => {
  it.each([
    ["updateHouseholdBudgetFn", { petty_cash_budget: 5000 }],
    ["setLeavePolicyFn", { sil_waits_first_year: true, sil_days_per_year: 5 }],
    ["setBoardClosedFn", { board_closed: false }],
    ["setBoardDateFn", { board_date: "2026-12-02" }],
  ])("%s updates households where id = the shown household", async (name, patch) => {
    db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
    await call(name, shown(H1));
    const updates = db.mutations.filter((m) => m.table === "households");
    expect(updates).toHaveLength(1);
    expect(updates[0].payload).toEqual(patch);
    expect(updates[0].filters).toContainEqual(["id", H1]);
  });

  it.each(["updateHouseholdBudgetFn", "setLeavePolicyFn", "setBoardClosedFn", "setBoardDateFn"])(
    "%s says so when no row changed, instead of reporting success",
    async (name) => {
      db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
      db.returned = [];
      await expect(call(name, shown(H1))).rejects.toThrow(/Nothing was changed/);
    },
  );

  it.each([
    ["openQueuedTicketsFn", "tickets"],
    ["unassignOpenTasksBetweenFn", "tickets"],
    ["stopRepeatFn", "tickets"],
  ])("%s filters %s by the shown household", async (name, table) => {
    db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
    await call(name, shown(H1));
    const writes = db.mutations.filter((m) => m.table === table);
    expect(writes).toHaveLength(1);
    expect(writes[0].filters).toContainEqual(["household_id", H1]);
  });

  it("clearAllUtosForHelpersFn clears the shown household's quick requests (and pre-column rows) only", async () => {
    db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
    await call("clearAllUtosForHelpersFn", shown(H1));
    const writes = db.mutations.filter((m) => m.table === "quick_utos");
    expect(writes).toHaveLength(1);
    expect(writes[0].op).toBe("delete");
    expect(writes[0].filters).toContainEqual(["or", `household_id.eq.${H1},household_id.is.null`]);
  });

  it("the house grocery budget is looked up and changed in the shown household only", async () => {
    db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
    await call("setGroceryBudgetFn", shown(H1));
    const lookup = db.selects.find((s) => s.table === "grocery_budgets");
    expect(lookup?.filters).toContainEqual(["household_id", H1]);
  });
});

describe("an edit or delete by id that changes no row is an error, not a success", () => {
  const BY_ID = [
    "updateTicketFn",
    "deleteTicketFn",
    "ackUtoFn",
    "updateGroceryItemFn",
    "setGroceryItemBoughtFn",
    "setGroceryItemCostFn",
    "deleteGroceryItemFn",
    "updatePantryItemFn",
    "updatePantryItemQtyFn",
    "deletePantryItemFn",
    "updateLedgerEntryFn",
    "decideValeFn",
    "resolveInviteFlagFn",
    "cancelInviteFn",
    "updateHelperScheduleFn",
    "updateHelperPantryRoleFn",
    "setPayDaysPerYearFn",
    "renameTeamFn",
    "deleteTeamFn",
    "updateLabelFn",
    "deleteLabelFn",
    "deletePlaceFn",
    "setGroceryRunStatusFn",
    "deleteGroceryTemplateFn",
    "renameStationFn",
    "deleteStationFn",
    "setHelperStationFn",
    "setHelperExtraStationsFn",
    "setHelperEmploymentFn",
    "updatePlaceFn",
    "deleteGroceryRunFn",
    "setSharedTeamFn",
    "deleteTaskPhotoFn",
  ];

  it.each(BY_ID)("%s: 0 rows -> rejected", async (name) => {
    db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
    db.returned = [];
    await expect(call(name, shown(H1))).rejects.toThrow();
    const writes = db.mutations.filter((m) => m.op === "update" || m.op === "delete");
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((m) => m.returning)).toBe(true);
  });

  it.each(BY_ID)("%s: 1 row -> resolves", async (name) => {
    db.profile = { household_id: H1, user_type: "primary_manager", full_name: "Ben" };
    db.returned = [{ id: "row-1" }];
    await expect(call(name, shown(H1))).resolves.not.toBeInstanceOf(Error);
  });
});
