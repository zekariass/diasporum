/**
 * Persists the door scanner's offline queue on the device so scans made without
 * a connection survive leaving the scanner or restarting the app. Keyed per
 * signed-in user and event; cleared as scans sync.
 *
 * A queued scan holds a ticket's QR payload, which is as good as the ticket
 * itself, so it is kept in the platform keystore (expo-secure-store: iOS
 * Keychain / Android Keystore-backed storage), not in plain AsyncStorage.
 *
 * SecureStore is meant for small values (older iOS releases warn above ~2 KB), a
 * queue can hold hundreds of scans, so the JSON is split into chunks:
 *
 *   <base>.idx          {"g": generation, "n": chunk count}
 *   <base>.<g>.<i>      chunk i of generation g
 *
 * A save writes a whole new generation first and only then repoints the index
 * and removes the old one, so a crash part-way through still leaves the
 * previous, complete queue readable. Saves for a key are serialised.
 *
 * Older builds kept the queue in AsyncStorage (`diasporum:check-in-queue:…`);
 * it is moved into the keystore, then deleted, the first time it is read. On
 * web (no SecureStore) AsyncStorage is still used.
 *
 * Storage failures never block scanning, the in-memory queue still works;
 * `saveOfflineScans` reports whether the device copy was written so the screen
 * can warn that scans would not survive closing the app.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import type { TicketScan } from "../types/ticket-types";

/** Legacy AsyncStorage key prefix (kept for the one-off migration). */
const LEGACY_PREFIX = "diasporum:check-in-queue";
const PREFIX = "diasporum.checkin";
/** Characters per chunk — comfortably under the ~2 KB keychain guidance. */
export const CHUNK_SIZE = 1800;

const hasKeystore = () => Platform.OS !== "web";

/** Legacy (plaintext AsyncStorage) key — exported for the migration and tests. */
export function queueKey(userId: string, eventId: string): string {
  return `${LEGACY_PREFIX}:${userId}:${eventId}`;
}

/** SecureStore keys may only contain letters, digits, ".", "-" and "_". */
const safe = (part: string) => part.replace(/[^A-Za-z0-9._-]/g, "_");
const baseKey = (userId: string, eventId: string) => `${PREFIX}.${safe(userId)}.${safe(eventId)}`;
const indexKey = (userId: string, eventId: string) => `${baseKey(userId, eventId)}.idx`;
const chunkKey = (userId: string, eventId: string, gen: string, i: number) =>
  `${baseKey(userId, eventId)}.${gen}.${i}`;

function isScan(v: unknown): v is TicketScan {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  return typeof s.eventId === "string" && (typeof s.qrPayload === "string" || typeof s.ticketCode === "string");
}

function parseScans(raw: string | null, eventId: string): TicketScan[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isScan).filter((s) => s.eventId === eventId) : [];
  } catch {
    return [];
  }
}

export function splitChunks(text: string, size = CHUNK_SIZE): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}

interface Index {
  g: string;
  n: number;
}

function parseIndex(raw: string | null): Index | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<Index>;
    return typeof v.g === "string" && Number.isInteger(v.n) && (v.n as number) >= 0 ? (v as Index) : null;
  } catch {
    return null;
  }
}

async function readKeystore(userId: string, eventId: string): Promise<TicketScan[] | null> {
  const index = parseIndex(await SecureStore.getItemAsync(indexKey(userId, eventId)));
  if (!index) return null;
  const parts: string[] = [];
  for (let i = 0; i < index.n; i++) {
    const part = await SecureStore.getItemAsync(chunkKey(userId, eventId, index.g, i));
    if (part == null) return []; // a missing chunk means the copy is unusable
    parts.push(part);
  }
  return parseScans(parts.join(""), eventId);
}

async function deleteGeneration(userId: string, eventId: string, index: Index | null): Promise<void> {
  if (!index) return;
  for (let i = 0; i < index.n; i++) {
    await SecureStore.deleteItemAsync(chunkKey(userId, eventId, index.g, i)).catch(() => undefined);
  }
}

let genCounter = 0;

async function writeKeystore(userId: string, eventId: string, scans: TicketScan[]): Promise<void> {
  const previous = parseIndex(await SecureStore.getItemAsync(indexKey(userId, eventId)));
  if (!scans.length) {
    await SecureStore.deleteItemAsync(indexKey(userId, eventId));
    await deleteGeneration(userId, eventId, previous);
    return;
  }
  const chunks = splitChunks(JSON.stringify(scans));
  // Never reuse the previous generation's name (two saves can land in one millisecond).
  genCounter += 1;
  const gen = `${Date.now().toString(36)}${genCounter.toString(36)}`;
  for (let i = 0; i < chunks.length; i++) {
    await SecureStore.setItemAsync(chunkKey(userId, eventId, gen, i), chunks[i]);
  }
  await SecureStore.setItemAsync(indexKey(userId, eventId), JSON.stringify({ g: gen, n: chunks.length } satisfies Index));
  await deleteGeneration(userId, eventId, previous);
}

/** Saves for one key run one after another, so a slow write can't overtake a newer one. */
const chains = new Map<string, Promise<unknown>>();

export async function loadOfflineScans(userId: string, eventId: string): Promise<TicketScan[]> {
  try {
    if (!hasKeystore()) {
      return parseScans(await AsyncStorage.getItem(queueKey(userId, eventId)), eventId);
    }
    const current = await readKeystore(userId, eventId);
    if (current) return current;
    // One-off migration of a queue left in plain AsyncStorage by an older build.
    const legacy = parseScans(await AsyncStorage.getItem(queueKey(userId, eventId)), eventId);
    // Only drop the plaintext copy once the keystore copy is safely written.
    if (!legacy.length || (await saveOfflineScans(userId, eventId, legacy))) {
      await AsyncStorage.removeItem(queueKey(userId, eventId)).catch(() => undefined);
    }
    return legacy;
  } catch {
    return [];
  }
}

/** Resolves to false when the device copy could not be written (scans stay in memory). */
export function saveOfflineScans(userId: string, eventId: string, scans: TicketScan[]): Promise<boolean> {
  const key = baseKey(userId, eventId);
  const run = async (): Promise<boolean> => {
    try {
      if (!hasKeystore()) {
        if (scans.length) await AsyncStorage.setItem(queueKey(userId, eventId), JSON.stringify(scans));
        else await AsyncStorage.removeItem(queueKey(userId, eventId));
        return true;
      }
      await writeKeystore(userId, eventId, scans);
      return true;
    } catch {
      return false;
    }
  };
  const next = (chains.get(key) ?? Promise.resolve()).then(run, run);
  chains.set(key, next);
  return next as Promise<boolean>;
}
