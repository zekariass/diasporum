/**
 * Door check-in: outcome copy, repeat-scan suppression and the offline queue
 * helpers; the scanner screen (QR scan → checked in + counter, already
 * checked in, manual code entry, offline queue → batch sync, camera
 * permission state).
 */
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiError } from "@/core/api/api-error";
import EventCheckInScreen from "@/features/events/screens/event-check-in-screen";
import { createCheckInApi } from "@/features/events/services/check-in-api";
import type { TicketScanResult } from "@/features/events/types/ticket-types";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { batches, enqueueOffline, isRepeatScan, scanView } from "@/features/events/utils/check-in";
import { queueKey } from "@/features/events/utils/offline-scan-store";

jest.setTimeout(20000);

const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
const mockPermission = { current: { granted: true, canAskAgain: true } as { granted: boolean; canAskAgain: boolean } };
const mockRequest = jest.fn();

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-status-bar", () => ({ StatusBar: () => null }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "device-1" }));
jest.mock("expo-router", () => {
  const router = { push: jest.fn(), back: jest.fn(), canGoBack: () => true };
  return {
    router,
    useRouter: () => router,
    useLocalSearchParams: () => ({ id: "e1" }),
    useFocusEffect: (cb: () => void) => jest.requireActual("react").useEffect(cb, [cb]),
  };
});
jest.mock("expo-camera", () => {
  const { Pressable: P, Text: T } = jest.requireActual("react-native");
  return {
    useCameraPermissions: () => [mockPermission.current, mockRequest],
    // A press "scans" the code in the accessibility label.
    CameraView: ({ onBarcodeScanned }: { onBarcodeScanned: (e: { data: string }) => void }) => (
      <>
        <P accessibilityLabel="scan QR-A" onPress={() => onBarcodeScanned({ data: "QR-A" })}>
          <T>camera</T>
        </P>
        <P accessibilityLabel="scan QR-B" onPress={() => onBarcodeScanned({ data: "QR-B" })}>
          <T>camera</T>
        </P>
      </>
    ),
  };
});
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({ apiClient: mockClient, session: { me: { id: "me" } } }),
}));


const result = (over: Partial<TicketScanResult> = {}): TicketScanResult => ({
  scanResult: "VALID",
  ticketId: "t1",
  eventId: "e1",
  ticketCode: "ABC123",
  holderName: "Selam T.",
  ticketTypeName: "General admission",
  checkedInAt: "2026-06-01T18:42:00Z",
  logged: true,
  ...over,
});

describe("check-in helpers", () => {
  it("describes each outcome for door staff", () => {
    expect(scanView(result())).toMatchObject({ tone: "success", title: "Checked in", body: "Selam T. · General admission" });
    expect(scanView(result({ scanResult: "ALREADY_CHECKED_IN" }))).toMatchObject({ tone: "warning", title: "Already checked in" });
    expect(scanView(result({ scanResult: "REFUNDED" }))).toMatchObject({ tone: "error", title: "Ticket refunded" });
    expect(scanView(result({ scanResult: "INVALID", ticketId: null })).body).toBe("No ticket matches this code.");
    expect(scanView(result({ scanResult: "INVALID" })).body).toBe("This ticket is for a different event.");
  });

  it("ignores the same code within the window and de-duplicates the queue", () => {
    expect(isRepeatScan({ code: "A", at: 1000 }, "A", 2000)).toBe(true);
    expect(isRepeatScan({ code: "A", at: 1000 }, "A", 5000)).toBe(false);
    expect(isRepeatScan({ code: "A", at: 1000 }, "B", 1100)).toBe(false);
    const q = enqueueOffline([], { eventId: "e1", qrPayload: "A" });
    expect(enqueueOffline(q, { eventId: "e1", qrPayload: "A" })).toBe(q);
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it("calls the check-in endpoints", async () => {
    mockClient.post.mockResolvedValue({ items: [] });
    const api = createCheckInApi(mockClient as never);
    await api.checkIn({ eventId: "e1", qrPayload: "QR" });
    expect(mockClient.post).toHaveBeenCalledWith("/api/v1/tickets/check-in", { eventId: "e1", qrPayload: "QR" }, { authenticated: true });
    await api.syncOffline([{ eventId: "e1", ticketCode: "X" }]);
    expect(mockClient.post).toHaveBeenLastCalledWith(
      "/api/v1/tickets/check-in/batch",
      { scans: [{ eventId: "e1", ticketCode: "X" }] },
      { authenticated: true },
    );
  });
});

function routeGets() {
  mockClient.get.mockImplementation((path: string) => {
    if (path === "/api/v1/events/e1") return Promise.resolve({ event: { id: "e1", title: "Leeds Habesha Night" } });
    if (path === "/api/v1/events/e1/ticketing/summary") return Promise.resolve({ ticketsCheckedIn: 4, ticketsSold: 10 });
    return Promise.reject(new Error("unexpected " + path));
  });
}

async function mount() {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <EventCheckInScreen />
    </SafeAreaProvider>,
  );
}

describe("EventCheckInScreen", () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    mockPermission.current = { granted: true, canAskAgain: true };
    routeGets();
  });

  it("checks in a scanned ticket, bumps the counter and ignores the repeat", async () => {
    mockClient.post.mockResolvedValue(result());
    await mount();
    expect(await screen.findByText("4 / 10")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("scan QR-A"));
    expect(await screen.findAllByText("Checked in")).toBeTruthy();
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/tickets/check-in",
      expect.objectContaining({ eventId: "e1", qrPayload: "QR-A", deviceId: "device-1" }),
      { authenticated: true },
    );
    expect(screen.getByText("5 / 10")).toBeTruthy();
    // The camera closed on capture — reopen it, then the repeat is ignored.
    expect(screen.queryByLabelText("scan QR-A")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Scan next ticket"));
    await fireEvent.press(screen.getByLabelText("scan QR-A"));
    expect(mockClient.post).toHaveBeenCalledTimes(1);
  });

  it("closes the camera after a scan and reopens it for the next ticket", async () => {
    mockClient.post.mockResolvedValue(result());
    await mount();
    await fireEvent.press(await screen.findByLabelText("scan QR-A"));
    expect(await screen.findAllByText("Checked in")).toBeTruthy();
    expect(screen.queryByLabelText("scan QR-B")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Scan next ticket"));
    await fireEvent.press(await screen.findByLabelText("scan QR-B"));
    await waitFor(() => expect(mockClient.post).toHaveBeenCalledTimes(2));
    expect(mockClient.post).toHaveBeenLastCalledWith(
      "/api/v1/tickets/check-in",
      expect.objectContaining({ qrPayload: "QR-B" }),
      { authenticated: true },
    );
  });

  it("warns about a ticket that was already checked in", async () => {
    mockClient.post.mockResolvedValue(result({ scanResult: "ALREADY_CHECKED_IN" }));
    await mount();
    await fireEvent.press(await screen.findByLabelText("scan QR-B"));
    expect((await screen.findAllByText("Already checked in")).length).toBeGreaterThan(0);
    expect(screen.getByText("4 / 10")).toBeTruthy();
  });

  it("checks in a typed code", async () => {
    mockClient.post.mockResolvedValue(result());
    await mount();
    await fireEvent.changeText(await screen.findByLabelText("Ticket code"), "abc123");
    await fireEvent.press(screen.getByLabelText("Check in code"));
    expect(mockClient.post).toHaveBeenCalledWith(
      "/api/v1/tickets/check-in",
      expect.objectContaining({ eventId: "e1", ticketCode: "ABC123" }),
      { authenticated: true },
    );
  });

  it("queues scans while offline and syncs them in a batch", async () => {
    mockClient.post.mockImplementation((path: string) =>
      path.endsWith("/batch")
        ? Promise.resolve({ items: [result()] })
        : Promise.reject(new ApiError({ code: "NETWORK_ERROR" })),
    );
    await mount();
    await fireEvent.press(await screen.findByLabelText("scan QR-A"));
    expect((await screen.findAllByText("Saved offline")).length).toBeGreaterThan(0);
    expect(screen.getByText("1 scan saved on this device, waiting to sync")).toBeTruthy();
    // Kept on the device so it survives leaving the scanner.
    await waitFor(async () =>
      expect(JSON.parse((await AsyncStorage.getItem(queueKey("me", "e1"))) ?? "[]")).toEqual([
        expect.objectContaining({ qrPayload: "QR-A" }),
      ]),
    );
    await fireEvent.press(screen.getByLabelText("Sync now"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/tickets/check-in/batch",
        { scans: [expect.objectContaining({ qrPayload: "QR-A", scannedAt: expect.any(String) })] },
        { authenticated: true },
      ),
    );
    await waitFor(() => expect(screen.queryByText(/waiting to sync/)).toBeNull());
    await waitFor(async () => expect(await AsyncStorage.getItem(queueKey("me", "e1"))).toBeNull());
  });

  it("restores scans saved offline earlier and syncs them on open", async () => {
    await AsyncStorage.setItem(
      queueKey("me", "e1"),
      JSON.stringify([{ eventId: "e1", qrPayload: "QR-SAVED", scannedAt: "2026-06-01T18:00:00Z" }]),
    );
    mockClient.post.mockResolvedValue({ items: [result({ holderName: "Abebe K." })] });
    await mount();
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/tickets/check-in/batch",
        { scans: [{ eventId: "e1", qrPayload: "QR-SAVED", scannedAt: "2026-06-01T18:00:00Z" }] },
        { authenticated: true },
      ),
    );
    expect((await screen.findAllByText(/Abebe K\./)).length).toBeGreaterThan(0);
    await waitFor(async () => expect(await AsyncStorage.getItem(queueKey("me", "e1"))).toBeNull());
  });

  it("asks for the camera and still allows typed codes", async () => {
    mockPermission.current = { granted: false, canAskAgain: true };
    await mount();
    expect(await screen.findByText("Allow the camera to scan tickets")).toBeTruthy();
    await fireEvent.press(screen.getByText("Allow camera"));
    expect(mockRequest).toHaveBeenCalled();
    expect(screen.getByLabelText("Ticket code")).toBeTruthy();
  });
});
