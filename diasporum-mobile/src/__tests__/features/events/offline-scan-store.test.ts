/**
 * Offline scan queue storage: encrypted keystore (SecureStore) with chunking
 * and a generation index, plus the one-off move out of plaintext AsyncStorage.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

import {
  CHUNK_SIZE,
  loadOfflineScans,
  queueKey,
  saveOfflineScans,
  splitChunks,
} from "@/features/events/utils/offline-scan-store";
import type { TicketScan } from "@/features/events/types/ticket-types";

const mockVault = new Map<string, string>();

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn((k: string) => Promise.resolve(mockVault.get(k) ?? null)),
  setItemAsync: jest.fn((k: string, v: string) => {
    mockVault.set(k, v);
    return Promise.resolve();
  }),
  deleteItemAsync: jest.fn((k: string) => {
    mockVault.delete(k);
    return Promise.resolve();
  }),
}));

const scan = (n: number, eventId = "e1"): TicketScan => ({
  eventId,
  qrPayload: `QR-${String(n).padStart(4, "0")}-${"x".repeat(60)}`,
  scannedAt: "2026-06-01T18:00:00Z",
});

describe("offline scan store", () => {
  beforeEach(async () => {
    mockVault.clear();
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  it("splits text into chunks that fit a keychain value", () => {
    expect(splitChunks("abcdef", 4)).toEqual(["abcd", "ef"]);
    expect(splitChunks("", 4)).toEqual([]);
    expect(CHUNK_SIZE).toBeLessThanOrEqual(2048);
  });

  it("round-trips a queue far larger than one keychain value", async () => {
    const scans = Array.from({ length: 120 }, (_, i) => scan(i));
    expect(JSON.stringify(scans).length).toBeGreaterThan(CHUNK_SIZE * 3);
    expect(await saveOfflineScans("me", "e1", scans)).toBe(true);
    expect(await loadOfflineScans("me", "e1")).toEqual(scans);
    for (const [key, value] of mockVault) {
      expect(key).toMatch(/^[A-Za-z0-9._-]+$/);
      expect(value.length).toBeLessThanOrEqual(CHUNK_SIZE);
    }
  });

  it("never writes scan payloads to plaintext AsyncStorage", async () => {
    await saveOfflineScans("me", "e1", [scan(1)]);
    expect(await AsyncStorage.getItem(queueKey("me", "e1"))).toBeNull();
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });

  it("replaces the previous generation and removes everything when emptied", async () => {
    await saveOfflineScans("me", "e1", Array.from({ length: 80 }, (_, i) => scan(i)));
    const first = mockVault.size;
    expect(first).toBeGreaterThan(2);
    await saveOfflineScans("me", "e1", [scan(1)]);
    // One chunk plus the index: the larger first generation is gone.
    expect(mockVault.size).toBe(2);
    expect(await loadOfflineScans("me", "e1")).toEqual([scan(1)]);
    await saveOfflineScans("me", "e1", []);
    expect(mockVault.size).toBe(0);
    expect(await loadOfflineScans("me", "e1")).toEqual([]);
  });

  it("keeps queues for different events and users apart", async () => {
    await saveOfflineScans("me", "e1", [scan(1)]);
    await saveOfflineScans("me", "e2", [scan(2, "e2")]);
    await saveOfflineScans("other", "e1", [scan(3)]);
    expect(await loadOfflineScans("me", "e1")).toEqual([scan(1)]);
    expect(await loadOfflineScans("me", "e2")).toEqual([scan(2, "e2")]);
    expect(await loadOfflineScans("other", "e1")).toEqual([scan(3)]);
  });

  it("moves a queue left in AsyncStorage by an older build into the keystore", async () => {
    await AsyncStorage.setItem(queueKey("me", "e1"), JSON.stringify([scan(7)]));
    expect(await loadOfflineScans("me", "e1")).toEqual([scan(7)]);
    expect(await AsyncStorage.getItem(queueKey("me", "e1"))).toBeNull();
    expect(mockVault.size).toBeGreaterThan(0);
    // The second read comes from the keystore.
    expect(await loadOfflineScans("me", "e1")).toEqual([scan(7)]);
  });

  it("keeps the old plaintext copy when the keystore write fails during migration", async () => {
    await AsyncStorage.setItem(queueKey("me", "e1"), JSON.stringify([scan(7)]));
    (SecureStore.setItemAsync as jest.Mock).mockRejectedValueOnce(new Error("keystore locked"));
    expect(await loadOfflineScans("me", "e1")).toEqual([scan(7)]);
    expect(await AsyncStorage.getItem(queueKey("me", "e1"))).not.toBeNull();
  });

  it("reports false when the device copy cannot be written", async () => {
    (SecureStore.setItemAsync as jest.Mock).mockRejectedValueOnce(new Error("keystore locked"));
    expect(await saveOfflineScans("me", "e1", [scan(1)])).toBe(false);
  });

  it("treats a damaged queue as empty instead of throwing", async () => {
    await saveOfflineScans("me", "e1", Array.from({ length: 60 }, (_, i) => scan(i)));
    const chunk = [...mockVault.keys()].find((k) => !k.endsWith(".idx"))!;
    mockVault.delete(chunk);
    expect(await loadOfflineScans("me", "e1")).toEqual([]);
    mockVault.set(chunk, "{not json");
    expect(await loadOfflineScans("me", "e1")).toEqual([]);
  });

  it("drops entries that belong to another event", async () => {
    await saveOfflineScans("me", "e1", [scan(1), scan(2, "e2")]);
    expect(await loadOfflineScans("me", "e1")).toEqual([scan(1)]);
  });
});
