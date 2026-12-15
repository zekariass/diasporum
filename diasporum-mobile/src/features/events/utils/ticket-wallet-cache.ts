/**
 * Keeps the last tickets the server sent on the phone (AsyncStorage, per
 * signed-in user) so the wallet still opens, with its QR codes, where there is
 * no signal: at the door of a venue is exactly where that tends to happen.
 * Storage failures never block the wallet.
 */

import AsyncStorage from "@react-native-async-storage/async-storage";

import type { IssuedTicket } from "../types/ticket-types";

const PREFIX = "diasporum:ticket-wallet";

export function walletKey(userId: string): string {
  return `${PREFIX}:${userId}`;
}

function isTicket(v: unknown): v is IssuedTicket {
  if (!v || typeof v !== "object") return false;
  const t = v as Record<string, unknown>;
  return (
    typeof t.id === "string" &&
    typeof t.eventId === "string" &&
    typeof t.qrPayload === "string" &&
    typeof t.status === "string"
  );
}

export async function saveWalletTickets(userId: string, tickets: IssuedTicket[]): Promise<void> {
  if (!userId) return;
  try {
    await AsyncStorage.setItem(walletKey(userId), JSON.stringify({ savedAt: new Date().toISOString(), tickets }));
  } catch {
    /* best effort */
  }
}

export async function loadWalletTickets(userId: string): Promise<IssuedTicket[] | null> {
  if (!userId) return null;
  try {
    const raw = await AsyncStorage.getItem(walletKey(userId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const list = (parsed as { tickets?: unknown })?.tickets;
    return Array.isArray(list) ? list.filter(isTicket) : null;
  } catch {
    return null;
  }
}

export async function clearWalletTickets(userId: string): Promise<void> {
  if (!userId) return;
  try {
    await AsyncStorage.removeItem(walletKey(userId));
  } catch {
    /* best effort */
  }
}
