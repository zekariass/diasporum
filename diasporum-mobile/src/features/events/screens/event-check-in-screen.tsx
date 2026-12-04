/**
 * EventCheckInScreen — door scanner for organisers and event staff
 * (route: /(app)/events/check-in/[id]).
 *
 * - Camera QR scanning (expo-camera): the camera pauses as soon as a code is
 *   captured — so one QR can't fire repeated check-ins — and staff tap
 *   "Scan next ticket" to reopen it. Torch toggle and a manual "enter code"
 *   fallback.
 * - Each scan shows a large colour-coded outcome: checked in (holder + ticket
 *   type), already checked in (and when), or why the ticket is not valid.
 * - "Checked in / sold" counter from the sales summary, plus recent scans.
 * - No connection: the scan is queued and synced through the offline batch
 *   endpoint (device time preserved) automatically or via "Sync now". The
 *   queue is kept on the device (per user and event), so it survives leaving
 *   the scanner or restarting the app, and syncs when the scanner reopens.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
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
  enqueueOffline,
  isRepeatScan,
  OFFLINE_VIEW,
  scanView,
  type ScanView,
} from "../utils/check-in";
import { loadOfflineScans, saveOfflineScans } from "../utils/offline-scan-store";

const SYNC_EVERY_MS = 20_000;

interface RecentScan {
  key: string;
  view: ScanView;
  at: number;
}

function isOffline(err: unknown): boolean {
  return ApiError.isApiError(err) && (err.isNetworkError || err.code === "TIMEOUT" || err.code === "NETWORK_ERROR");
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
  const busy = useRef(false);
  const last = useRef<{ code: string; at: number } | null>(null);
  const queueRef = useRef<TicketScan[]>([]);
  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  const refreshCounts = useCallback(() => {
    salesApi
      .summary(id)
      .then((s) => setCounts({ checkedIn: s.ticketsCheckedIn, sold: s.ticketsSold }))
      .catch(() => {});
  }, [salesApi, id]);

  useEffect(() => {
    eventApi
      .eventDetail(id)
      .then((d) => setTitle(d.event.title))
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

  const remember = useCallback((key: string, view: ScanView) => {
    setCurrent(view);
    setRecent((prev) => [{ key: `${key}:${Date.now()}`, view, at: Date.now() }, ...prev].slice(0, 15));
  }, []);

  const syncQueue = useCallback(async () => {
    const pending = queueRef.current;
    if (!pending.length || syncing) return;
    setSyncing(true);
    try {
      for (const batch of batches(pending)) {
        const res = await api.syncOffline(batch);
        res.items.forEach((r: TicketScanResult) => remember(r.ticketCode ?? "offline", scanView(r)));
        setQueue((q) => q.filter((s) => !batch.includes(s)));
      }
      refreshCounts();
    } catch {
      /* still offline — keep the queue and retry later */
    } finally {
      setSyncing(false);
    }
  }, [api, refreshCounts, remember, syncing]);

  useEffect(() => {
    if (!queue.length) return;
    const t = setInterval(() => void syncQueue(), SYNC_EVERY_MS);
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
    if (restored) void saveOfflineScans(userId, id, queue);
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
      try {
        const r = await api.checkIn(scan);
        remember(value, scanView(r));
        if (r.scanResult === "VALID") {
          setCounts((c) => (c ? { ...c, checkedIn: c.checkedIn + 1 } : c));
        }
        if (kind === "manual") setCode("");
        if (queueRef.current.length) void syncQueue();
      } catch (err) {
        if (isOffline(err)) {
          setQueue((q) => enqueueOffline(q, scan));
          remember(value, OFFLINE_VIEW);
          if (kind === "manual") setCode("");
        } else {
          const forbidden = ApiError.isApiError(err) && err.httpStatus === 403;
          remember(value, {
            tone: "error",
            icon: "close-circle",
            title: forbidden ? "You can't check people in here" : "Couldn't check this ticket",
            body: forbidden
              ? "Only this event's organisers and staff can scan its tickets."
              : ApiError.isApiError(err) && err.backendCode === "TICKET_CODE_REQUIRED"
                ? "Enter the code printed on the ticket."
                : "Please try again.",
          });
        }
      } finally {
        busy.current = false;
      }
    },
    [api, deviceId, id, remember, syncQueue],
  );

  const scanNext = useCallback(() => setScanning(true), []);

  // ── render ────────────────────────────────────────────────────────────────

  let camera: React.ReactNode;
  if (!permission) {
    camera = <View style={[styles.camera, { backgroundColor: theme.backgroundElement }]} />;
  } else if (!permission.granted) {
    camera = (
      <View style={[styles.camera, styles.cameraState, { backgroundColor: theme.backgroundElement }]}>
        <StateView
          icon="camera-outline"
          title="Allow the camera to scan tickets"
          body={
            permission.canAskAgain
              ? "Diasporum only uses the camera while this scanner is open."
              : "Camera access is off for Diasporum. Turn it on in Settings, or enter codes below."
          }
          actionLabel={permission.canAskAgain ? "Allow camera" : "Open Settings"}
          onAction={() => (permission.canAskAgain ? void requestPermission() : void Linking.openSettings())}
          style={styles.permission}
        />
      </View>
    );
  } else if (!scanning) {
    camera = (
      <View style={[styles.camera, styles.cameraState, { backgroundColor: theme.staticBlack }]}>
        {current ? (
          <View style={styles.pausedCard}>
            <ResultCard view={current} />
          </View>
        ) : (
          <ActivityIndicator size="large" color={theme.staticWhite} accessibilityLabel="Checking ticket" />
        )}
        <Pressable
          onPress={scanNext}
          style={styles.nextBtn}
          accessibilityRole="button"
          accessibilityLabel="Scan next ticket"
        >
          <Ionicons name="qr-code-outline" size={18} color={theme.textOnBrand} />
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
          <Ionicons name={torch ? "flash" : "flash-outline"} size={20} color={theme.staticWhite} />
        </Pressable>
      </View>
    );
  }

  return (
    <ThemedView style={styles.root}>
      <StatusBar style="auto" />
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
              <ThemedText style={styles.headerSub} themeColor="textSecondary" numberOfLines={1}>
                {title}
              </ThemedText>
            ) : null}
          </View>
          {counts ? (
            <View style={[styles.counter, { backgroundColor: theme.primarySurface }]} accessibilityLabel={`${counts.checkedIn} of ${counts.sold} checked in`}>
              <ThemedText style={[styles.counterText, { color: theme.primary }]}>
                {counts.checkedIn} / {counts.sold}
              </ThemedText>
            </View>
          ) : null}
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {camera}

          {scanning && current ? <ResultCard view={current} /> : scanning ? (
            <ThemedText style={styles.hint} themeColor="textSecondary">
              Point the camera at the QR code on the ticket.
            </ThemedText>
          ) : null}

          {queue.length ? (
            <View style={[styles.offline, { backgroundColor: theme.backgroundElement }]}>
              <Ionicons name="cloud-offline-outline" size={18} color={theme.textSecondary} />
              <ThemedText style={styles.offlineText}>
                {queue.length} scan{queue.length === 1 ? "" : "s"} saved on this device, waiting to sync
              </ThemedText>
              <Pressable
                onPress={() => void syncQueue()}
                disabled={syncing}
                style={[styles.syncBtn, { borderColor: theme.border }]}
                accessibilityRole="button"
                accessibilityLabel="Sync now"
              >
                <ThemedText style={styles.syncText}>{syncing ? "Syncing…" : "Sync now"}</ThemedText>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.manualRow}>
            <TextInput
              value={code}
              onChangeText={setCode}
              placeholder="Or enter the ticket code"
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="go"
              onSubmitEditing={() => void submit(code, "manual")}
              accessibilityLabel="Ticket code"
              style={[styles.manualInput, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
            />
            <Pressable
              onPress={() => void submit(code, "manual")}
              disabled={!code.trim()}
              style={[styles.manualBtn, { backgroundColor: code.trim() ? theme.brand : theme.backgroundSelected }]}
              accessibilityRole="button"
              accessibilityLabel="Check in code"
            >
              <ThemedText style={[styles.manualBtnText, { color: code.trim() ? theme.textOnBrand : theme.textSecondary }]}>
                Check in
              </ThemedText>
            </Pressable>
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
    <View style={[styles.result, { backgroundColor: c.bg }]} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Ionicons name={view.icon} size={40} color={c.fg} />
      <View style={styles.resultCopy}>
        <ThemedText style={[styles.resultTitle, { color: c.fg }]}>{view.title}</ThemedText>
        <ThemedText style={[styles.resultBody, { color: c.fg }]}>{view.body}</ThemedText>
      </View>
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
        <ThemedText style={styles.recentRowBody} themeColor="textSecondary" numberOfLines={1}>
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
  headerTitle: { fontSize: 17, fontWeight: "700" },
  headerSub: { fontSize: 13 },
  counter: { paddingHorizontal: Spacing.three, minHeight: 32, borderRadius: BorderRadius.full, justifyContent: "center" },
  counterText: { fontSize: 14, fontWeight: "800" },
  content: { padding: Spacing.three, gap: Spacing.three, paddingBottom: Spacing.six },
  camera: {
    width: "100%",
    aspectRatio: 1,
    maxHeight: 420,
    borderRadius: BorderRadius.lg,
    overflow: "hidden",
    backgroundColor: theme.staticBlack,
  },
  cameraState: { alignItems: "center", justifyContent: "center" },
  permission: { paddingTop: 0 },
  pausedCard: { alignSelf: "stretch" },
  nextBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.two,
    minHeight: 48,
    paddingHorizontal: Spacing.four,
    borderRadius: BorderRadius.full,
    backgroundColor: theme.brand,
  },
  nextBtnText: { color: theme.textOnBrand, fontSize: 15, fontWeight: "700" },
  frame: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center" },
  frameBox: { width: "62%", aspectRatio: 1, borderWidth: 3, borderRadius: 20, opacity: 0.85 },
  torch: {
    position: "absolute",
    right: Spacing.three,
    bottom: Spacing.three,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: blackAlpha(0.45),
  },
  hint: { fontSize: 14, textAlign: "center" },
  result: { flexDirection: "row", alignItems: "center", gap: Spacing.three, padding: Spacing.three, borderRadius: BorderRadius.lg },
  resultCopy: { flex: 1, minWidth: 0, gap: 2 },
  resultTitle: { fontSize: 20, lineHeight: 26, fontWeight: "800" },
  resultBody: { fontSize: 15, lineHeight: 21, fontWeight: "600" },
  offline: { flexDirection: "row", alignItems: "center", gap: Spacing.two, padding: Spacing.three, borderRadius: BorderRadius.lg },
  offlineText: { flex: 1, fontSize: 14, fontWeight: "600" },
  syncBtn: { minHeight: 36, paddingHorizontal: Spacing.three, borderRadius: BorderRadius.full, borderWidth: 1, justifyContent: "center" },
  syncText: { fontSize: 13, fontWeight: "700" },
  manualRow: { flexDirection: "row", gap: Spacing.two },
  manualInput: { flex: 1, height: 48, borderWidth: 1, borderRadius: BorderRadius.md, paddingHorizontal: Spacing.three, fontSize: 16, letterSpacing: 1 },
  manualBtn: { height: 48, paddingHorizontal: Spacing.four, borderRadius: BorderRadius.md, alignItems: "center", justifyContent: "center" },
  manualBtnText: { fontSize: 15, fontWeight: "700" },
  recent: { gap: 0 },
  recentTitle: { fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5, marginBottom: Spacing.one },
  recentRow: { flexDirection: "row", alignItems: "center", gap: Spacing.two, paddingVertical: Spacing.two, borderBottomWidth: StyleSheet.hairlineWidth },
  recentRowTitle: { fontSize: 14, fontWeight: "700" },
  recentRowBody: { fontSize: 13 },
  recentTime: { fontSize: 12 },
});
