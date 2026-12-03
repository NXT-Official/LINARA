import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useAppointments } from "@/features/appointments/hooks/use-appointments";
import { manualFromRow, statusFor } from "@/features/availability/availability.utils";
import { useAvailability } from "@/features/availability/hooks/use-availability";
import { GroceryProvider } from "@/features/groceries/components/grocery-provider";
import { CommentActivityContext } from "@/features/tasks/comment-activity-context";
import { useCommentActivity } from "@/features/tasks/hooks/use-comment-activity";
import { useLedger } from "@/features/ledger/hooks/use-ledger";
import { useVales } from "@/features/ledger/hooks/use-vales";
import { usePantry } from "@/features/pantry/hooks/use-pantry";
import { usePayPeriods } from "@/features/pay/hooks/use-pay-periods";
import { usePayslips } from "@/features/pay/hooks/use-payslips";
import { useInvites } from "@/features/people/hooks/use-invites";
import { useSession } from "@/features/people/hooks/use-session";
import { toHelper } from "@/features/people/people.utils";
import { useSchedules } from "@/features/shifts/hooks/use-schedules";
import { useTimeOff } from "@/features/shifts/hooks/use-time-off";
import { useTaskBoard } from "@/features/tasks/hooks/use-task-board";
import { useStations } from "@/features/people/hooks/use-stations";
import { useTeams } from "@/features/teams/hooks/use-teams";
import { useSharing } from "@/features/sharing/hooks/use-sharing";
import { sharedToProfileRow } from "@/features/sharing/sharing.utils";
import { getServerNowFn } from "@/features/tasks/task.actions";
import type { Task } from "@/features/tasks/task.types";
import { useUtos } from "@/features/utos/hooks/use-utos";
import { clearAllUtosForHelpersFn } from "@/features/utos/utos.actions";
import { supabaseClient } from "@/lib/supabase";
import { getLoadedHousehold, isHouseholdChangePending } from "@/lib/household-scope";
import { getQueue, removeFromQueue, replayQueue } from "@/lib/offline-queue";
import { parseISODate, toHouseholdClock, toISODate } from "@/lib/time";
import { toast } from "sonner";

import { AppStoreContext, type AppStores } from "../app-store-context";
import { useSimClock } from "../hooks/use-sim-clock";
import { autoRolloverPending, rolloverDecision } from "./stale-day.logic";
import { useT } from "@/lib/i18n/locale-context";

// A device clock that's wildly wrong (stuck, epoch-adjacent, set years off)
// shouldn't be treated the same as a normal one-day catch-up --

/**
 * The composition root: every feature store is created here and shared with the
 * routed pages below it. Lives on the `_app` layout route so a page change never
 * remounts the day's state.
 */
export function AppStoreProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const session = useSession();
  const invites = useInvites({ token: session.token, ready: session.status === "authed" });
  const teams = useTeams({
    token: session.token,
    ready: session.status === "authed",
    onRosterChange: invites.refresh,
  });
  const stations = useStations({
    token: session.token,
    ready: session.status === "authed",
    onRosterChange: invites.refresh,
  });

  const sharing = useSharing({
    token: session.token,
    ready: session.status === "authed",
    householdId: session.householdId,
  });

  // Everyone who works here: this household's own helper_profiles rows, and
  // staff employed elsewhere in the family who also work here
  // (add-shared-staff-and-places.sql), as rows without pay. Schedules,
  // availability and the send gate read these.
  const staffProfiles = useMemo(
    () => [...invites.helperProfiles, ...sharing.sharedHelpers.map(sharedToProfileRow)],
    [invites.helperProfiles, sharing.sharedHelpers],
  );
  const sharedFrom = useMemo(
    () => new Map(sharing.sharedHelpers.map((r) => [r.id, r.home_household_name] as const)),
    [sharing.sharedHelpers],
  );
  const asHelper = useCallback(
    (row: (typeof staffProfiles)[number]) => {
      const h = toHelper(row);
      const from = sharedFrom.get(row.id);
      return from ? { ...h, sharedFrom: from } : h;
    },
    [sharedFrom],
  );

  // Every row, any status, for id -> Helper lookups; ACTIVE ones (shared staff
  // included) for lanes, pickers and the schedule; and only those this
  // household employs, for pay. "helper" stands in for "the one with a
  // first-class device" -- the first employed ACTIVE helper -- since there is
  // no real per-helper auth session yet (see KNOWN_GAPS.md); null until
  // someone has claimed their account.
  const helpers = useMemo(() => staffProfiles.map(asHelper), [staffProfiles, asHelper]);
  const activeHelpers = useMemo(
    () => staffProfiles.filter((p) => p.status === "ACTIVE").map(asHelper),
    [staffProfiles, asHelper],
  );
  const employedHelpers = useMemo(
    () => activeHelpers.filter((h) => !h.sharedFrom),
    [activeHelpers],
  );
  const helper = employedHelpers[0] ?? null;
  const currentHelperId = helper?.id ?? null;

  const pantry = usePantry({ token: session.token, ready: session.status === "authed" });
  const schedules = useSchedules({
    helperProfiles: staffProfiles,
    token: session.token,
    refresh: invites.refresh,
  });
  const timeOff = useTimeOff({ token: session.token, ready: session.status === "authed" });
  const vales = useVales({ token: session.token, ready: session.status === "authed" });
  const payslips = usePayslips({ token: session.token, ready: session.status === "authed" });
  const claimedHelperIds = useMemo(
    () => invites.helperProfiles.filter((p) => p.status !== "PENDING_CLAIM").map((p) => p.id),
    [invites.helperProfiles],
  );
  const payPeriods = usePayPeriods({
    token: session.token,
    ready: session.status === "authed",
    helperIds: claimedHelperIds,
    payslipsVersion: payslips.payslips
      .map((p) => `${p.id}:${p.payoutStatus}:${p.helperAck}`)
      .join(","),
  });
  const clock = useSimClock();
  const availability = useAvailability({
    nowTs: clock.nowTs,
    schedules,
    currentHelperId,
    helperProfiles: staffProfiles,
    timeOff: timeOff.list,
  });
  const ledger = useLedger({
    rosaStatus: availability.status,
    schedules,
    currentHelperId,
    token: session.token,
    ready: session.status === "authed",
  });

  // Physical and simulated online/offline tracking. Starts online on both
  // sides, and the effect below reads the browser after mount: Node 21+ has a
  // `navigator` with no `onLine`, so reading it here rendered "Offline" on
  // the server and nothing in the browser (React #418 on every manager page,
  // QA 2026-10-02).
  const [isPhysicalOnline, setIsPhysicalOnline] = useState(true);
  const [isOfflineSimulated, setOfflineSimulated] = useState(false);

  const isOnline = isPhysicalOnline && !isOfflineSimulated;

  const [_boardChannelStatus, setBoardChannelStatus] = useState<string>("INITIALIZING");
  const [_utosChannelStatus, setUtosChannelStatus] = useState<string>("INITIALIZING");

  const activeHelperIds = useMemo(() => activeHelpers.map((h) => h.id), [activeHelpers]);
  // Read at call time: reachability is worked out below, after the board exists.
  const reachableRef = useRef<string[]>([]);
  const board = useTaskBoard({
    nowTs: clock.nowTs,
    helpers,
    activeHelperIds,
    // No onComplete: a task's after-hours entry is written by the database
    // when it becomes done, from this app or her phone (add-ticket-ledger.sql,
    // KNOWN_GAPS.md O25), and the tickets listener below refreshes the ledger.
    isOnline,
    token: session.token,
    ready: session.status === "authed",
    isReachable: (helperId) => reachableRef.current.includes(helperId),
    timeOff: timeOff.list,
    // Who works here and who's away are known (for repeating tasks, O43).
    staffReady: invites.loaded && sharing.loaded && timeOff.loaded,
  });

  // Helpers who may be pinged right now (statusFor() != "off"). An appointment
  // move pushes to these only; the rest see the heads-up when they next open
  // the app (the concept doc's "no pings after hours").
  const reachableHelperIds = useMemo(
    () =>
      activeHelpers
        .filter((h) => {
          const row = staffProfiles.find((p) => p.id === h.id);
          return (
            statusFor(h.id, schedules, clock.nowTs, manualFromRow(row), timeOff.list).status !==
            "off"
          );
        })
        .map((h) => h.id),
    [activeHelpers, staffProfiles, schedules, clock.nowTs, timeOff.list],
  );
  reachableRef.current = reachableHelperIds;

  const appointments = useAppointments({
    token: session.token,
    ready: session.status === "authed",
    refreshTasks: board.refresh,
    reachableHelperIds,
  });

  // Who the next Quick Utos goes to -- defaults to whichever active helper is
  // actually reachable right now (statusFor() != "off"), falling back to
  // currentHelperId (most-recently-invited) only when nobody is, until a
  // manager explicitly picks someone else via the launcher (see
  // MULTI_HELPER_HANDLING.md). Kept as "explicit pick, or null" rather than
  // resolved eagerly, so a not-yet-loaded currentHelperId doesn't get baked
  // in as a stale default.
  const [pickedUtosHelperId, setPickedUtosHelperId] = useState<string | null>(null);
  const defaultUtosRecipientId = reachableHelperIds[0] ?? currentHelperId;
  const utosRecipientId = pickedUtosHelperId ?? defaultUtosRecipientId;
  const utosRecipientName =
    activeHelpers.find((h) => h.id === utosRecipientId)?.name ?? "your helper";

  const utos = useUtos({
    toHelperId: utosRecipientId,
    toHelperName: utosRecipientName,
    token: session.token,
    ready: session.status === "authed",
    // A quick utos finished off-shift is worth a token five minutes. Credited
    // to the utos's own real recipient, not whichever helper is "current" --
    // those can differ once a recipient has been explicitly picked.
    onDone: (u) => {
      ledger.record({
        sourceId: u.id,
        kind: "utos",
        title: u.content,
        helperId: u.toHelperId,
        startTs: u.timestamp,
        doneTs: clock.nowTs,
        autoMinutes: 5,
        emergency: !!u.emergency,
      });
    },
  });

  const boardRef = useRef(board);
  boardRef.current = board;

  const appointmentsRef = useRef(appointments);
  appointmentsRef.current = appointments;

  const utosRef = useRef(utos);
  utosRef.current = utos;

  const pantryRef = useRef(pantry);
  pantryRef.current = pantry;

  const ledgerRef = useRef(ledger);
  ledgerRef.current = ledger;

  // Bumped to rebuild both channels after one closes unexpectedly. A closed
  // channel is removed from the socket and can't be subscribed again.
  const [realtimeEpoch, setRealtimeEpoch] = useState(0);

  useEffect(() => {
    // Set by this effect's own cleanup. removeChannel() reports CLOSED too, and
    // treating that as an outage used to resubscribe the removed channel 5s
    // later -- "tried to join multiple times", plus a stray listener.
    let disposed = false;
    // A fresh topic per run: removeChannel() below is async, and channel(name)
    // hands back any not-yet-removed channel with that name -- already joined,
    // so a quick re-run would stack a second set of listeners on it and join
    // it twice.
    const run = crypto.randomUUID();
    // CHANNEL_ERROR / TIMED_OUT: the client's own rejoin timer retries, so
    // calling subscribe() again would double-join. Only an unexpected CLOSED
    // needs us: rebuild fresh channels.
    const rebuildIfClosed = (status: string) => {
      if (status !== "CLOSED" || disposed) return;
      setTimeout(() => {
        if (!disposed) setRealtimeEpoch((e) => e + 1);
      }, 5000);
    };

    // 1. household-board-channel -- as of Closed Gap C12, tickets is real, so
    // any change (INSERT/UPDATE/DELETE, from this device or another) just
    // triggers a refetch, same "refetch on any change" pattern as
    // quick-utos-channel below rather than hand-applying the payload. This
    // also replaced the old broadcast-based `board-action` tab-sync channel --
    // now that writes are real, Postgres Realtime alone covers every case
    // that broadcast used to (including tab-to-tab), so keeping both would
    // risk the same edit being applied twice under two different local copies.
    const boardChannel = supabaseClient.channel(`household-board-channel:${run}`);

    // Only the signed-in manager's session carries a real household_id
    // (see use-session.ts -- a helper's own session isn't tracked here).
    // Without one there's no real household to filter Postgres changes by.
    if (session.householdId) {
      boardChannel
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "tickets",
            filter: `household_id=eq.${session.householdId}`,
          },
          () => {
            boardRef.current.refresh().catch((err) => {
              console.error("[Realtime] Failed to refresh board:", err);
            });
            // A task done or undone may have added or removed rest owed.
            ledgerRef.current.refresh().catch((err) => {
              console.error("[Realtime] Failed to refresh ledger:", err);
            });
          },
        )
        // Appointments themselves (Closed Gap C14) -- same "any change ->
        // refetch" treatment, on the same channel as tickets since both are
        // filtered by the same household_id.
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "appointments",
            filter: `household_id=eq.${session.householdId}`,
          },
          () => {
            appointmentsRef.current.refresh().catch((err) => {
              console.error("[Realtime] Failed to refresh appointments:", err);
            });
          },
        )
        // Pantry stock (Closed Gap C23) -- same "any change -> refetch"
        // treatment, on the same channel/filter as tickets/appointments.
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "pantry_items",
            filter: `household_id=eq.${session.householdId}`,
          },
          () => {
            pantryRef.current.refresh().catch((err) => {
              console.error("[Realtime] Failed to refresh pantry:", err);
            });
          },
        )
        .subscribe((status) => {
          setBoardChannelStatus(status);
          rebuildIfClosed(status);
        });
    }

    // 2. quick-utos-channel -- unlike the board channel, this listener is the
    // *only* sync path for quick utos (no broadcast fallback, see useUtos's
    // doc comment), so it covers every change (INSERT/UPDATE/DELETE) and
    // just triggers a refetch rather than hand-reconstructing the row --
    // simpler, and avoids the sender's own optimistic copy and the
    // realtime-delivered copy ever coexisting under different ids.
    const utosChannel = supabaseClient.channel(`quick-utos-channel:${run}`);

    if (utosRecipientId) {
      utosChannel
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "quick_utos",
            filter: `recipient_id=eq.${utosRecipientId}`,
          },
          () => {
            utosRef.current.refresh().catch((err) => {
              console.error("[Realtime] Failed to refresh quick utos:", err);
            });
          },
        )
        .subscribe((status) => {
          setUtosChannelStatus(status);
          rebuildIfClosed(status);
        });
    }

    return () => {
      disposed = true;
      supabaseClient.removeChannel(boardChannel);
      supabaseClient.removeChannel(utosChannel);
    };
  }, [utosRecipientId, session.householdId, realtimeEpoch]);

  // Background Sync Daemon
  const syncOfflineQueue = async () => {
    try {
      const items = await getQueue();
      if (items.length === 0) return;

      // Only into the household each change was made in (replayQueue): a
      // change from before a household switch is dropped and said so, never
      // reported as synced.
      const result = await replayQueue({
        items,
        householdId: getLoadedHousehold(),
        stopped: isHouseholdChangePending,
        remove: removeFromQueue,
        replay: async (item) => {
          if (item.action !== "update_status") return true;
          const { id, status } = item.payload as { id: string; status: Task["status"] };
          // Now that we're back online, replay as a real write -- updateStatus's
          // online branch writes to `tickets` and refetches, which naturally
          // clears the local pendingSync flag (the refetched row has no such
          // field) without needing a manual clear step.
          return boardRef.current.updateStatus(id, status, item.binaryPhoto ?? undefined);
        },
      });

      // A refusal because the account moved household already shows the
      // reload notice; nothing else is said over it.
      if (isHouseholdChangePending()) return;
      if (result.elsewhere > 0) toast.error(t("common.queuedChangeDropped"));
      if (result.replayed > 0) toast.success(t("dashboard.nakaConnectNaUlitNa"));
    } catch (err) {
      console.error("[Offline Sync] Sync failed:", err);
    }
  };

  // Sync when transitioning back to online. Realtime doesn't replay what
  // changed while the connection was down, so also reload every list once it
  // comes back; otherwise the dashboard stays stale until the next change
  // event (same gap as the app's QA F-LM-008, device QA 2026-10-21).
  const wasOfflineRef = useRef(false);
  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }
    syncOfflineQueue();
    if (!wasOfflineRef.current) return;
    wasOfflineRef.current = false;
    const lists = [boardRef, ledgerRef, appointmentsRef, pantryRef, utosRef];
    for (const list of lists) {
      list.current.refresh().catch((err) => {
        console.error("[Reconnect] Failed to refresh:", err);
      });
    }
  }, [isOnline]);

  // Network connection status listeners
  useEffect(() => {
    const handleOnline = () => {
      setIsPhysicalOnline(true);
    };
    const handleOffline = () => {
      setIsPhysicalOnline(false);
    };

    if (typeof window !== "undefined") {
      setIsPhysicalOnline(navigator.onLine);
      window.addEventListener("online", handleOnline);
      window.addEventListener("offline", handleOffline);
    }

    return () => {
      if (typeof window !== "undefined") {
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
      }
    };
  }, []);

  // The day rollover, run automatically once the household's day has moved
  // on (there used to be a manual "Start new day" too; it moved the board to
  // TOMORROW, which confused the client, 2026-10-02). Clears every active helper's
  // pending Quick Utos household-wide -- not just utosRecipientId's, which
  // is all clearUtosForHelperFn used to cover (KNOWN_GAPS.md C30) -- and
  // rolls the board to targetDate, then refreshes utos so the current
  // recipient's list reflects the clear.
  const runDayRollover = async (
    targetDate: Date,
  ): Promise<{ routinesRespawned: number; utosCleared: boolean }> => {
    const helperIds = activeHelpers.map((h) => h.id);
    const [utosResult, boardResult] = await Promise.all([
      helperIds.length > 0 && session.token
        ? clearAllUtosForHelpersFn({ data: { token: session.token, helperIds } })
        : Promise.resolve(null),
      board.startNewDay(targetDate),
    ]);
    utos.refresh();
    return { routinesRespawned: boardResult.routinesRespawned, utosCleared: !!utosResult };
  };

  // Auto-rollover (KNOWN_GAPS.md C31): a board nobody manually advanced past
  // a real day boundary self-corrects on load/tick via
  // board.rolloverNeededFor, silently, with a passive notice -- not the same
  // blocking confirmation as the manual button, since the day has already
  // moved on by the time anyone's looking. Gated the same way
  // canStartNewDay is on the Pass page (only primary/co managers can
  // actually persist the rollover; a remote-only session leaves the flag set
  // for a real manager session to pick up instead of a guaranteed-403 call).
  //
  // KNOWN_GAPS.md O2: board.rolloverNeededFor is set purely off the device's
  // own Date.now() (see use-task-board.ts), which a manager can't be trusted
  // not to have wrong (bad clock, misconfigured timezone). Rather than poll
  // a server clock continuously (touching use-sim-clock.ts's nowTs, which
  // several other non-destructive features also read), this does one fresh
  // round trip to getServerNowFn right before actually firing the one action
  // that's destructive -- if the server's own day disagrees, the flag is
  // cleared without rolling over, same as a manual dismiss.
  const rollingOverRef = useRef(false);
  // Throttles retries to once per distinct device-perceived day, so a device
  // stuck on a permanently wrong clock doesn't hammer getServerNowFn on
  // every 30s nowTs tick -- cleared once the device's perceived day changes.
  const rejectedRolloverDayRef = useRef<string | null>(null);
  // Today's date when the board is more than two weeks behind: the Pass shows
  // StaleDayNotice and the manager moves it (no automatic jump that big).
  const [staleBoardToday, setStaleBoardToday] = useState<string | null>(null);
  // The device day whose automatic rollover ended without moving the board
  // (device clock wrong, too far behind, or the call failed): the Pass stops
  // holding its day back for it (autoRolloverPending).
  const [rolloverSettledDay, setRolloverSettledDay] = useState<string | null>(null);
  const catchUpToToday = async (): Promise<boolean> => {
    if (!staleBoardToday) return true;
    try {
      await runDayRollover(parseISODate(staleBoardToday));
      setStaleBoardToday(null);
      rejectedRolloverDayRef.current = null;
      toast.success(t("dashboard.theBoardIsOnToday"));
      return true;
    } catch (err) {
      console.error("[AppStoreProvider] Moving the board to today failed:", err);
      return false;
    }
  };
  useEffect(() => {
    if (!board.rolloverNeededFor || rollingOverRef.current) return;
    const canAutoRollover =
      session.status === "authed" &&
      (session.adminType === "primary" || session.adminType === "co") &&
      !!session.token;
    if (!canAutoRollover) return;

    const targetDay = toISODate(board.rolloverNeededFor);
    if (rejectedRolloverDayRef.current === targetDay) return;

    rollingOverRef.current = true;
    getServerNowFn({ data: { token: session.token! } })
      .then((res) => {
        // Session B: use the server's own civil date rather than rendering
        // res.serverNowIso to a day in the BROWSER's timezone. That
        // `toISODate(new Date(serverNowIso))` was C32's remaining hole -- a
        // device with a right clock but a wrong timezone still derived the
        // wrong day from a correct server answer. household_today() resolves
        // it in households.timezone, server side.
        const serverTodayIso = res.householdToday;
        // Local midnight of the server's civil day. Only used for the
        // day-count arithmetic and for runDayRollover's target, both of which
        // want a Date; the day itself is never re-derived from it.
        const serverToday = parseISODate(serverTodayIso);

        const decision = rolloverDecision(serverTodayIso, toISODate(board.simDate));
        if (decision.kind === "device_wrong") {
          // Server disagrees the day has moved -- the device's clock was
          // wrong. Expected false-positive path, not an error.
          console.warn(
            `[AppStoreProvider] Auto rollover skipped: device thinks it's ${targetDay}, server says ${serverTodayIso}.`,
          );
          rejectedRolloverDayRef.current = targetDay;
          setRolloverSettledDay(targetDay);
          board.dismissRollover();
          return;
        }

        if (decision.kind === "too_far") {
          // Server-confirmed, but more than two weeks: the Pass asks the
          // manager (StaleDayNotice). Remembered for this device day so it
          // isn't asked again on every 30s tick.
          rejectedRolloverDayRef.current = targetDay;
          setRolloverSettledDay(targetDay);
          setStaleBoardToday(decision.today);
          return;
        }

        rejectedRolloverDayRef.current = null;
        return runDayRollover(serverToday).then(({ routinesRespawned, utosCleared }) => {
          // The hourly job may already have made the day's routines (O43).
          toast.info(
            routinesRespawned > 0
              ? utosCleared
                ? t("dashboard.newDayRoutinesUtos", { count: routinesRespawned })
                : t("dashboard.newDayRoutines", { count: routinesRespawned })
              : utosCleared
                ? t("dashboard.newDayUtos")
                : t("dashboard.newDay"),
          );
        });
      })
      .catch((err) => {
        console.error("[AppStoreProvider] Auto rollover failed:", err);
        setRolloverSettledDay(targetDay);
      })
      .finally(() => {
        rollingOverRef.current = false;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [board.rolloverNeededFor, board.simDate, session.status, session.adminType, session.token]);

  const value: AppStores = {
    helper,
    helpers,
    activeHelpers,
    employedHelpers,
    staffProfiles,
    session,
    invites,
    teams,
    stations,
    sharing,
    pantry,
    schedules,
    timeOff,
    vales,
    payslips,
    payPeriods,
    clock,
    availability,
    ledger,
    board,
    appointments,
    utos,
    utosRecipientId,
    setUtosRecipientId: setPickedUtosHelperId,
    isOnline,
    isOfflineSimulated,
    setOfflineSimulated,
    staleBoardToday,
    catchUpToToday,
    dayRolloverPending: autoRolloverPending({
      boardDateKnown: board.boardDateKnown,
      canAutoRollover:
        session.status === "authed" &&
        (session.adminType === "primary" || session.adminType === "co") &&
        !!session.token,
      deviceTodayIso: toISODate(toHouseholdClock(clock.nowTs)),
      boardDayIso: toISODate(board.simDate),
      settledForDay: rolloverSettledDay,
    }),
  };

  const commentActivity = useCommentActivity({
    token: session.token,
    myUserId: session.userId,
    ready: session.status === "authed",
  });

  return (
    <AppStoreContext.Provider value={value}>
      <CommentActivityContext.Provider value={commentActivity}>
        <GroceryProvider pantry={pantry} token={session.token} ready={session.status === "authed"}>
          {children}
        </GroceryProvider>
      </CommentActivityContext.Provider>
    </AppStoreContext.Provider>
  );
}
