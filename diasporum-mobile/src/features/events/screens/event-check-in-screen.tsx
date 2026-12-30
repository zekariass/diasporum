/**
 * EventCheckInScreen — door scanner for organisers and event staff
 * (route: /(app)/events/check-in/[id]).
 *
 * - Camera QR scanning (expo-camera): the camera pauses as soon as a code is
 *   captured — so one QR can't fire repeated check-ins. After a clean check-in
 *   it reopens by itself after a moment (the line keeps moving); anything that
 *   needs a decision (already checked in, refunded, wrong event…) stays on
 *   screen until staff tap "Scan next ticket". Torch toggle and a manual
 *   "enter code" fallback.
 * - Each scan shows a large colour-coded outcome with a plain verdict (let in /
 *   look closer / don't admit) and a short vibration: one buzz to admit, two to
 *   look closer, a long one to stop.
 * - "Checked in / sold" counter from the sales summary, plus recent scans.
 * - No connection: the scan is queued and synced through the offline batch
 *   endpoint (device time preserved) automatically or via "Sync now". The
 *   queue is kept on the device in the secure keystore (per user and event), so
 *   it survives leaving the scanner or restarting the app, and syncs when the
 *   scanner reopens. After a sync a summary lists the scans that clashed
 *   (already checked in elsewhere, refunded, …) so staff can follow them up.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  Vibration,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppStatusBar } from "@/shared/components/app-status-bar";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Crypto from "expo-crypto";

import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { ApiError } from "@/core/api/api-error";
import { safeBack } from "@/core/navigation/safe-back";
import { useSession } from "@/core/session/session-provider";
import { useTheme } from "@/hooks/use-theme";
import { StateView } from "@/shared/components/screen-states";
import { useThemedStyles } from '@/hooks/use-themed-styles';
import { type ThemeTokens, blackAlpha } from '@/constants/theme';
import { BorderRadius, Spacing } from "@/shared/theme/spacing";
import { useToneColors } from "../components/ticket-ui";
import { createCheckInApi } from "../services/check-in-api";
import { createEventApi } from "../services/event-api";
import { createTicketSalesApi } from "../services/ticket-sales-api";
import type { TicketScan, TicketScanResult } from "../types/ticket-types";
import {
  batches,
  classifySyncFailure,
  enqueueOffline,
  feedbackPattern,
  isRepeatScan,
  OFFLINE_VIEW,
  scanView,
  summariseSync,
  syncConflicts,
  syncSummaryLine,
  withoutScans,
  type ScanView,
  type SyncFailure,
  type SyncSummary,
} from "../utils/check-in";
import { loadOfflineScans, saveOfflineScans } from "../utils/offline-scan-store";

const SYNC_EVERY_MS = 20_000;
/** A clean check-in reopens the camera after this long; anything else waits for a tap. */
const AUTO_RESUME_MS = 2200;

const VERDICT_LABEL: Record<NonNullable<ScanView["verdict"]>, string> = {
  admit: "Let them in",
  check: "Look closer",
  stop: "Don't let them in",
  later: "Saved for later",
};

interface RecentScan {
  key: string;
  view: ScanView;
  at: number;
}

interface SyncReport {
  summary: SyncSummary;
  conflicts: RecentScan[];
  /** Saved scans the server refused outright (they could never succeed). */
  dropped: number;
}

function isOffline(err: unknown): boolean {
  return ApiError.isApiError(err) && (err.isNetworkError || err.code === "TIMEOUT" || err.code === "NETWORK_ERROR");
}

function failureOf(err: unknown): SyncFailure {
  if (!ApiError.isApiError(err)) return "retry";
  return classifySyncFailure({
    network: isOffline(err),
    status: err.httpStatus,
  });
}

function buzz(view: ScanView) {
  const pattern = feedbackPattern(view);
  if (!pattern) return;
  try {
    Vibration.vibrate(pattern);
  } catch {
    /* no vibration motor — the colour and text still tell the story */
  }
}

export default function EventCheckInScreen() {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { apiClient, session } = useSession();
  const userId = session?.me.id ?? "";
  const api = useMemo(() => createCheckInApi(apiClient), [apiClient]);
  const eventApi = useMemo(() => createEventApi(apiClient), [apiClient]);
  const salesApi = useMemo(() => createTicketSalesApi(apiClient), [apiClient]);
  const [permission, requestPermission] = useCameraPermissions();

  const [deviceId] = useState(() => Crypto.randomUUID());
  const [title, setTitle] = useState("");
  const [eventNote, setEventNote] = useState<string | null>(null);
  const [counts, setCounts] = useState<{ checkedIn: number; sold: number } | null>(null);
  const [focused, setFocused] = useState(true);
  const [scanning, setScanning] = useState(true);
  const [torch, setTorch] = useState(false);
  const [code, setCode] = useState("");
  const [current, setCurrent] = useState<ScanView | null>(null);
  const [recent, setRecent] = useState<RecentScan[]>([]);
  const [queue, setQueue] = useState<TicketScan[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [restored, setRestored] = useState(false);
  const [persistFailed, setPersistFailed] = useState(false);
  const [syncReport, setSyncReport] = useState<SyncReport | null>(null);
  const [syncBlocked, setSyncBlocked] = useState(false);
  const busy = useRef(false);
  const syncingRef = useRef(false);
  const blockedRef = useRef(false);
  const last = useRef<{ code: string; at: number } | null>(null);
  const queueRef = useRef<TicketScan[]>([]);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  const clearResume = useCallback(() => {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = null;
  }, []);
  useEffect(() => clearResume, [clearResume]);

  const refreshCounts = useCallback(() => {
    salesApi
      .summary(id)
      .then((s) => setCounts({ checkedIn: s.ticketsCheckedIn, sold: s.ticketsSold }))
      .catch(() => {});
  }, [salesApi, id]);

  useEffect(() => {
    eventApi
      .eventDetail(id)
      .then((d) => {
        setTitle(d.event.title);
        if (d.event.cancelledAt) {
          setEventNote("This event was cancelled. Its tickets are being refunded, so don't let anyone in.");
        } else if (d.event.status === "DRAFT") {
          setEventNote("This event isn't published yet, so no tickets have been sold.");
        }
      })
      .catch(() => {});
    refreshCounts();
  }, [eventApi, id, refreshCounts]);

  // The camera only runs while this screen is on top.
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
        setTorch(false);
      };
    }, []),
  );

  const addRecent = useCallback((key: string, view: ScanView) => {
    setRecent((prev) => [{ key: `${key}:${Date.now()}:${prev.length}`, view, at: Date.now() }, ...prev].slice(0, 15));
  }, []);

  const remember = useCallback(
    (key: string, view: ScanView) => {
      setCurrent(view);
      addRecent(key, view);
    },
    [addRecent],
  );

  const syncQueue = useCallback(async () => {
    if (syncingRef.current) return;
    const pending = queueRef.current;
    if (!pending.length) return;
    syncingRef.current = true;
    setSyncing(true);
    const results: TicketScanResult[] = [];
    let dropped = 0;
    let blocked = false;
    try {
      outer: for (const batch of batches(pending)) {
        try {
          const res = await api.syncOffline(batch);
          results.push(...res.items);
          setQueue((q) => withoutScans(q, batch));
        } catch (err) {
          const kind = failureOf(err);
          if (kind === "offline" || kind === "retry") break;
          if (kind === "forbidden") {
            blocked = true;
            break;
          }
          // One bad scan makes the server refuse the whole batch: send them
          // one at a time so the good ones still get through.
          for (const scan of batch) {
            try {
              const res = await api.syncOffline([scan]);
              results.push(...res.items);
              setQueue((q) => withoutScans(q, [scan]));
            } catch (inner) {
              const innerKind = failureOf(inner);
              if (innerKind === "rejected") {
                dropped += 1;
                setQueue((q) => withoutScans(q, [scan]));
              } else {
                blocked = innerKind === "forbidden";
                break outer;
              }
            }
          }
        }
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
    blockedRef.current = blocked;
    setSyncBlocked(blocked);
    if (results.length || dropped) {
      const conflicts = syncConflicts(results)
        .slice(0, 25)
        .map((r, i) => ({ key: `sync:${r.ticketId ?? i}:${i}`, view: scanView(r), at: Date.now() }));
      setSyncReport({ summary: summariseSync(results), conflicts, dropped });
      // Clean check-ins join the recent list; problems are called out in the report.
      results.slice(0, 15).forEach((r) => addRecent(r.ticketCode ?? "offline", scanView(r)));
      if (conflicts.length) buzz(conflicts[0].view);
      refreshCounts();
    }
  }, [addRecent, api, refreshCounts]);

  useEffect(() => {
    if (!queue.length) return;
    const t = setInterval(() => {
      // Don't hammer the server while it keeps saying we're not allowed.
      if (!blockedRef.current) void syncQueue();
    }, SYNC_EVERY_MS);
    return () => clearInterval(t);
  }, [queue.length, syncQueue]);

  // Restore scans saved offline in an earlier session, then keep the device
  // copy in step with the queue (cleared as scans sync).
  useEffect(() => {
    let cancelled = false;
    void loadOfflineScans(userId, id).then((saved) => {
      if (cancelled) return;
      setQueue((q) => saved.reduce(enqueueOffline, q));
      setRestored(true);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, id]);

  useEffect(() => {
    if (!restored) return;
    let cancelled = false;
    void saveOfflineScans(userId, id, queue).then((ok) => {
      if (!cancelled) setPersistFailed(!ok && queue.length > 0);
    });
    return () => {
      cancelled = true;
    };
  }, [restored, userId, id, queue]);

  useEffect(() => {
    if (restored) void Promise.resolve().then(syncQueue);
    // Only once, right after restoring — the interval handles later retries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored]);

  const submit = useCallback(
    async (raw: string, kind: "qr" | "manual") => {
      const value = raw.trim();
      if (!value || busy.current) return;
      const now = Date.now();
      if (kind === "qr" && isRepeatScan(last.current, value, now)) return;
      last.current = { code: value, at: now };
      busy.current = true;
      clearResume();
      if (kind === "qr") {
        setScanning(false);
        setTorch(false);
      }
      const scan: TicketScan = {
        eventId: id,
        deviceId,
        scannedAt: new Date(now).toISOString(),
        ...(kind === "qr" ? { qrPayload: value } : { ticketCode: value.toUpperCase() }),
      };
      const show = (view: ScanView) => {
        remember(value, view);
        buzz(view);
        // The line keeps moving after a clean check-in; anything else waits for a tap.
        if (kind === "qr" && view.verdict === "admit") {
          resumeTimer.current = setTimeout(() => setScanning(true), AUTO_RESUME_MS);
        }
      };
      try {
        const r = await api.checkIn(scan);
        show(scanView(r));
        if (r.scanResult === "VALID") {
          setCounts((c) => (c ? { ...c, checkedIn: c.checkedIn + 1 } : c));
        }
        if (kind === "manual") setCode("");
        if (queueRef.current.length) void syncQueue();
      } catch (err) {
        if (isOffline(err)) {
          setQueue((q) => enqueueOffline(q, scan));
          show(OFFLINE_VIEW);
          if (kind === "manual") setCode("");
        } else {
          const forbidden = ApiError.isApiError(err) && err.httpStatus === 403;
          show({
            tone: "error",
            icon: "close-circle",
            title: forbidden ? "You can't check people in here" : "Couldn't check this ticket",
            body: forbidden
              ? "Only this event's organisers and staff can scan its tickets."
              : ApiError.isApiError(err) && err.backendCode === "TICKET_CODE_REQUIRED"
                ? "Enter the code printed on the ticket."
                : "Please try again, or enter the code under the QR.",
            verdict: "check",
          });
        }
      } finally {
        busy.current = false;
      }
    },
    [api, clearResume, deviceId, id, remember, syncQueue],
  );

  const scanNext = useCallback(() => {
    clearResume();
    setScanning(true);
  }, [clearResume]);

  // ── render ────────────────────────────────────────────────────────────────

  let camera: React.ReactNode;
  if (!permission) {
    camera = <View style={[styles.camera, { backgroundColor: theme.backgroundElement }]} />;
  } else if (!permission.granted) {
    camera = (
      <View style={[styles.cameraPlain, { backgroundColor: theme.backgroundElement }]}>
        <StateView
          icon="camera-outline"
          title="Allow the camera to scan tickets"
          body={
            permission.canAskAgain
              ? "Diasporum only uses the camera while this scanner is open. You can also type the code printed on the ticket below."
              : "Camera access is off for Diasporum. Turn it on in Settings, or type the ticket codes below."
          }
          actionLabel={permission.canAskAgain ? "Allow camera" : "Open Settings"}
          onAction={() => (permission.canAskAgain ? void requestPermission() : void Linking.openSettings())}
          style={styles.permission}
        />
      </View>
    );
  } else if (!scanning) {
    camera = (
      <View style={[styles.cameraPlain, styles.paused, { backgroundColor: theme.staticBlack }]}>
        {current ? (
          <ResultCard view={current} />
        ) : (
          <ActivityIndicator size="large" color={theme.staticWhite} accessibilityLabel="Checking ticket" />
        )}
        <Pressable
          onPress={scanNext}
          style={({ pressed }) => [styles.nextBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Scan next ticket"
        >
          <Ionicons name="qr-code-outline" size={20} color={theme.textOnBrand} />
          <ThemedText style={styles.nextBtnText}>Scan next ticket</ThemedText>
        </Pressable>
      </View>
    );
  } else {
    camera = (
      <View style={styles.camera}>
        {focused ? (
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            enableTorch={torch}
            barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
            onBarcodeScanned={(e) => void submit(e.data, "qr")}
            testID="check-in-camera"
          />
        ) : null}
        <View style={styles.frame} pointerEvents="none">
          <View style={[styles.frameBox, { borderColor: theme.canvas }]} />
        </View>
        <Pressable
          onPress={() => setTorch((t) => !t)}
          style={styles.torch}
          accessibilityRole="button"
          accessibilityLabel={torch ? "Turn torch off" : "Turn torch on"}
          accessibilityState={{ selected: torch }}
        >
          <Ionicons name={torch ? "flash" : "flash-outline"} size={22} color={theme.staticWhite} />
        </Pressable>
      </View>
    );
  }

  const canCheckCode = code.trim().length > 0;

  return (
    <ThemedView style={styles.root}>
      <AppStatusBar />
      <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <Pressable
            onPress={safeBack}
            hitSlop={8}
            style={[styles.backBtn, { backgroundColor: theme.backgroundElement }]}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={20} color={theme.text} />
          </Pressable>
          <View style={styles.headerCopy}>
            <ThemedText style={styles.headerTitle}>Check in</ThemedText>
            {title ? (
              <ThemedText style={styles.headerSub} themeColor="textSecondary" numberOfLines={2}>
                {title}
              </ThemedText>
            ) : null}
          </View>
          {counts ? (
            <View
              style={[styles.counter, { backgroundColor: theme.brandSubtle }]}
              accessibilityLabel={`${counts.checkedIn} of ${counts.sold} checked in`}
            >
              <ThemedText style={[styles.counterText, { color: theme.brand }]}>
                {counts.checkedIn} / {counts.sold}
              </ThemedText>
            </View>
          ) : null}
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {eventNote ? (
            <View style={[styles.note, { backgroundColor: theme.warningSurface }]} accessibilityRole="alert">
              <Ionicons name="alert-circle-outline" size={20} color={theme.warning} />
              <ThemedText style={[styles.noteText, { color: theme.warning }]}>{eventNote}</ThemedText>
            </View>
          ) : null}

          {camera}

          {scanning && current ? (
            <ResultCard view={current} />
          ) : scanning && permission?.granted ? (
            <ThemedText style={styles.hint} themeColor="textSecondary">
              Point the camera at the QR code on the ticket.
            </ThemedText>
          ) : null}

          {syncReport ? <SyncReportCard report={syncReport} onDismiss={() => setSyncReport(null)} /> : null}

          {queue.length ? (
            <View style={[styles.offline, { backgroundColor: theme.backgroundElement }]}>
              <View style={styles.offlineTop}>
                <Ionicons name="cloud-offline-outline" size={20} color={theme.textSecondary} />
                <ThemedText style={styles.offlineText}>
                  {queue.length} scan{queue.length === 1 ? "" : "s"} saved on this device, waiting to sync
                </ThemedText>
              </View>
              {syncBlocked ? (
                <ThemedText style={[styles.offlineNote, { color: theme.error }]}>
                  Diasporum wouldn&apos;t accept these scans because you can no longer check people in for this event.
                  They&apos;re still saved here; ask the organiser for access.
                </ThemedText>
              ) : null}
              {persistFailed ? (
                <ThemedText style={[styles.offlineNote, { color: theme.warning }]}>
                  This phone couldn&apos;t keep a copy of these scans, so sync before you close the app.
                </ThemedText>
              ) : null}
              <Pressable
                onPress={() => void syncQueue()}
                disabled={syncing}
                style={({ pressed }) => [styles.syncBtn, { borderColor: theme.border }, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Sync now"
              >
                <ThemedText style={styles.syncText}>{syncing ? "Syncing…" : "Sync now"}</ThemedText>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.manualBlock}>
            <ThemedText style={styles.manualLabel} themeColor="textSecondary">
              No QR? Type the ticket code
            </ThemedText>
            <View style={styles.manualRow}>
              <TextInput
                value={code}
                onChangeText={setCode}
                placeholder="Ticket code"
                placeholderTextColor={theme.textSecondary}
                autoCapitalize="characters"
                autoCorrect={false}
                returnKeyType="go"
                onSubmitEditing={() => void submit(code, "manual")}
                accessibilityLabel="Ticket code"
                style={[
                  styles.manualInput,
                  { color: theme.text, borderColor: theme.border, backgroundColor: theme.background },
                ]}
              />
              <Pressable
                onPress={() => void submit(code, "manual")}
                disabled={!canCheckCode}
                style={({ pressed }) => [
                  styles.manualBtn,
                  { backgroundColor: canCheckCode ? theme.brand : theme.backgroundSelected },
                  pressed && styles.pressed,
                ]}
                accessibilityRole="button"
                accessibilityLabel="Check in code"
                accessibilityState={{ disabled: !canCheckCode }}
              >
                <ThemedText
                  style={[styles.manualBtnText, { color: canCheckCode ? theme.textOnBrand : theme.textSecondary }]}
                >
                  Check in
                </ThemedText>
              </Pressable>
            </View>
          </View>

          {recent.length ? (
            <View style={styles.recent}>
              <ThemedText style={styles.recentTitle} themeColor="textSecondary">
                Recent scans
              </ThemedText>
              {recent.map((r) => (
                <RecentRow key={r.key} scan={r} />
              ))}
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function ResultCard({ view }: { view: ScanView }) {
  const styles = useThemedStyles(createStyles);
  const c = useToneColors(view.tone);
  return (
    <View
      style={[styles.result, { backgroundColor: c.bg }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
    >
      <Ionicons name={view.icon} size={40} color={c.fg} />
      <View style={styles.resultCopy}>
        {view.verdict ? (
          <ThemedText style={[styles.verdict, { color: c.fg }]}>{VERDICT_LABEL[view.verdict]}</ThemedText>
        ) : null}
        <ThemedText style={[styles.resultTitle, { color: c.fg }]}>{view.title}</ThemedText>
        <ThemedText style={[styles.resultBody, { color: c.fg }]}>{view.body}</ThemedText>
      </View>
    </View>
  );
}

function SyncReportCard({ report, onDismiss }: { report: SyncReport; onDismiss: () => void }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const needsLook = report.conflicts.length > 0 || report.dropped > 0;
  return (
    <View
      style={[
        styles.report,
        { backgroundColor: needsLook ? theme.warningSurface : theme.successSurface },
      ]}
      accessibilityRole="summary"
    >
      <View style={styles.reportHead}>
        <Ionicons
          name={needsLook ? "alert-circle-outline" : "checkmark-circle-outline"}
          size={22}
          color={needsLook ? theme.warning : theme.success}
        />
        <ThemedText style={[styles.reportTitle, { color: needsLook ? theme.warning : theme.success }]}>
          {report.summary.total > 0 ? syncSummaryLine(report.summary) : "Saved scans checked."}
        </ThemedText>
      </View>
      {report.conflicts.length ? (
        <View style={styles.reportList}>
          <ThemedText style={styles.reportSub} themeColor="textSecondary">
            These people were scanned while you were offline. Check with them if they are still at the door:
          </ThemedText>
          {report.conflicts.map((c) => (
            <View key={c.key} style={styles.reportRow}>
              <Ionicons name={c.view.icon} size={18} color={theme.text} />
              <ThemedText style={styles.reportRowText}>
                <ThemedText style={styles.reportRowStrong}>{c.view.title}. </ThemedText>
                {c.view.body}
              </ThemedText>
            </View>
          ))}
        </View>
      ) : null}
      {report.dropped > 0 ? (
        <ThemedText style={styles.reportSub} themeColor="textSecondary">
          {report.dropped === 1
            ? "1 saved scan couldn't be read and was removed."
            : `${report.dropped} saved scans couldn't be read and were removed.`}
        </ThemedText>
      ) : null}
      <Pressable
        onPress={onDismiss}
        style={({ pressed }) => [styles.reportDismiss, { borderColor: theme.border }, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Dismiss sync summary"
      >
        <ThemedText style={styles.syncText}>Got it</ThemedText>
      </Pressable>
    </View>
  );
}

function RecentRow({ scan }: { scan: RecentScan }) {
  const styles = useThemedStyles(createStyles);
  const theme = useTheme();
  const c = useToneColors(scan.view.tone);
  return (
    <View style={[styles.recentRow, { borderBottomColor: theme.border }]}>
      <Ionicons name={scan.view.icon} size={20} color={c.fg} />
      <View style={styles.resultCopy}>
        <ThemedText style={styles.recentRowTitle}>{scan.view.title}</ThemedText>
        <ThemedText style={styles.recentRowBody} themeColor="textSecondary">
          {scan.view.body}
        </ThemedText>
      </View>
      <ThemedText style={styles.recentTime} themeColor="textSecondary">
        {new Date(scan.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
      </ThemedText>
    </View>
  );
}

const createStyles = (theme: ThemeTokens) => StyleSheet.create({
  root: { flex: 1 },
  pressed: { opacity: 0.75 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  headerCopy: { flex: 1, minWidth: 0 },
  headerTitle: { fontSize: 17, lineHeight: 22, fontWeight: "700" },
  headerSub: { fontSize: 13, lineHeight: 18 },
  counter: {
    paddingHorizontal: Spacing.three,
    minHeight: 36,
    borderRadius: BorderRadius.full,
    justifyContent: "center",
  },
  counterText: { fontSize: 15, lineHeight: 20, fontWeight: "800" },
  content: { padding: Spacing.three, gap: Spacing.three, paddingBottom: Spacing.six },
  note: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two, padding: Spacing.three, borderRadius: BorderRadius.lg },
  noteText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600" },
  camera: {
    width: "100%",
    aspectRatio: 1,
    maxHeight: 420,
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
    backgroundColor: theme.staticBlack,
  },
  // Result / permission states grow with their content (large text sizes).
  cameraPlain: {
    width: "100%",
    minHeight: 260,
    borderRadius: BorderRadius.lg,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.three,
  },
  paused: { gap: Spacing.three },
  permission: { paddingTop: 0 },
  nextBtn: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: Spacing.two,
    minHeight: 56,
    paddingHorizontal: Spacing.four,
    borderRadius: BorderRadius.full,
    backgroundColor: theme.brand,
  },
  nextBtnText: { color: theme.textOnBrand, fontSize: 17, lineHeight: 22, fontWeight: "800" },
  frame: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  frameBox: { width: "62%", aspectRatio: 1, borderWidth: 3, borderRadius: 20, opacity: 0.85 },
  torch: {
    position: "absolute",
    right: Spacing.three,
    bottom: Spacing.three,
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: blackAlpha(0.5),
  },
  hint: { fontSize: 14, lineHeight: 20, textAlign: "center" },
  result: { alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: Spacing.three, padding: Spacing.three, borderRadius: BorderRadius.lg },
  resultCopy: { flex: 1, minWidth: 0, gap: 2 },
  verdict: { fontSize: 12, lineHeight: 16, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.6 },
  resultTitle: { fontSize: 20, lineHeight: 26, fontWeight: "800" },
  resultBody: { fontSize: 15, lineHeight: 21, fontWeight: "600" },
  offline: { gap: Spacing.two, padding: Spacing.three, borderRadius: BorderRadius.lg },
  offlineTop: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  offlineText: { flex: 1, fontSize: 14, lineHeight: 20, fontWeight: "600" },
  offlineNote: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  syncBtn: {
    minHeight: 48,
    paddingHorizontal: Spacing.four,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  syncText: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  report: { gap: Spacing.two, padding: Spacing.three, borderRadius: BorderRadius.lg },
  reportHead: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  reportTitle: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: "800" },
  reportList: { gap: Spacing.two },
  reportSub: { fontSize: 13, lineHeight: 18 },
  reportRow: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.two },
  reportRowText: { flex: 1, fontSize: 14, lineHeight: 20 },
  reportRowStrong: { fontWeight: "800" },
  reportDismiss: {
    alignSelf: "flex-start",
    minHeight: 44,
    paddingHorizontal: Spacing.four,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  manualBlock: { gap: Spacing.one },
  manualLabel: { fontSize: 13, lineHeight: 18, fontWeight: "600" },
  manualRow: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.two },
  manualInput: {
    flexGrow: 1,
    flexBasis: 160,
    minHeight: 52,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.three,
    fontSize: 17,
    letterSpacing: 1,
  },
  manualBtn: {
    flexGrow: 1,
    minHeight: 52,
    paddingHorizontal: Spacing.four,
    borderRadius: BorderRadius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  manualBtnText: { fontSize: 16, lineHeight: 22, fontWeight: "700" },
  recent: { gap: 0 },
  recentTitle: { fontSize: 12, lineHeight: 16, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: Spacing.one },
  recentRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two, paddingVertical: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth },
  recentRowTitle: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  recentRowBody: { fontSize: 13, lineHeight: 18 },
  recentTime: { fontSize: 12, lineHeight: 16 },
});
