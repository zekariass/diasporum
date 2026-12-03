/**
 * Persists the door scanner's offline queue on the device (AsyncStorage) so
 * scans made without a connection survive leaving the scanner or restarting
 * the app. Keyed per signed-in user and event; cleared as scans sync. Storage
 * failures never block scanning — the in-memory queue still works.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";

import type { TicketScan } from "../types/ticket-types";

const PREFIX = "diasporum:check-in-queue";

export function queueKey(userId: string, eventId: string): string {
  return `${PREFIX}:${userId}:${eventId}`;
}

function isScan(v: unknown): v is TicketScan {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  return typeof s.eventId === "string" && (typeof s.qrPayload === "string" || typeof s.ticketCode === "string");
}

export async function loadOfflineScans(userId: string, eventId: string): Promise<TicketScan[]> {
  try {
    const raw = await AsyncStorage.getItem(queueKey(userId, eventId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isScan).filter((s) => s.eventId === eventId) : [];
  } catch {
    return [];
  }
}

export async function saveOfflineScans(userId: string, eventId: string, scans: TicketScan[]): Promise<void> {
  try {
    if (scans.length) await AsyncStorage.setItem(queueKey(userId, eventId), JSON.stringify(scans));
    else await AsyncStorage.removeItem(queueKey(userId, eventId));
  } catch {
    /* best effort — the in-memory queue keeps working */
  }
}
