/**
 * Ably realtime transport for messaging (M3 + M4).
 *
 * M4 adds: TYPING_STARTED, TYPING_STOPPED, PRESENCE_ONLINE, PRESENCE_OFFLINE.
 * All events remain on the personal user channel (user:{id}) — no new channel
 * types are introduced. Ably is transport only; REST is the source of truth.
 */

import * as Ably from 'ably';
import type { ApiClient } from '@/core/api/api-client';
import { ApiError } from '@/core/api/api-error';

/**
 * After the server says realtime is switched off (503 REALTIME_UNAVAILABLE),
 * wait this long before trying again instead of letting the client retry
 * every few seconds. REST stays authoritative meanwhile.
 */
const UNAVAILABLE_BACKOFF_MS = 10 * 60_000;

export type MessagingEventType =
  | 'MESSAGE_CREATED'
  | 'MESSAGE_READ'
  | 'CONVERSATION_UPDATED'
  | 'TYPING_STARTED'
  | 'TYPING_STOPPED'
  | 'PRESENCE_ONLINE'
  | 'PRESENCE_OFFLINE'
  | 'MATCHMAKING_MATCHED'
  | 'MATCHMAKING_UNMATCHED'
  | 'MATCHMAKING_REVEAL_UPDATED'
  | 'NOTIFICATION_CREATED';

export interface MessagingEvent {
  type: MessagingEventType;
  eventId?: string;
  matchId?: string;
  conversationId?: string;
  messageId?: string;
  sequenceNo?: number;
  senderId?: string;
  senderBusinessAccountId?: string;
  createdAt?: string;
  readerId?: string;
  lastReadSeq?: number;
  status?: string;
  userId?: string;
  online?: boolean;
  /** NOTIFICATION_CREATED: the new in-app notification (badge refresh only). */
  notificationId?: string;
  notificationType?: string;
}

type EventHandler = (event: MessagingEvent) => void;
type ConnectionHandler = (connected: boolean, recovered: boolean) => void;

const TOKEN_PATH = '/api/v1/realtime/token';

class MessagingRealtime {
  private realtime: Ably.Realtime | null = null;
  private channel: Ably.RealtimeChannel | null = null;
  private userId: string | null = null;
  private connecting: Promise<void> | null = null;
  private consumers = 0;
  private handlers = new Map<MessagingEventType, Set<EventHandler>>();
  private connHandlers = new Set<ConnectionHandler>();
  private seenEventIds = new Set<string>();
  private everConnected = false;
  private unavailableUntil = 0;

  async acquire(apiClient: ApiClient, userId: string): Promise<void> {
    this.consumers++;
    if (this.userId !== userId) {
      this.teardown();
      this.userId = userId;
    }
    if (this.realtime || this.connecting) {
      return this.connecting ?? Promise.resolve();
    }
    if (Date.now() < this.unavailableUntil) return Promise.resolve();
    this.connecting = this.connect(apiClient, userId)
      .catch(() => { /* realtime is best-effort; REST stays authoritative */ })
      .finally(() => {
        this.connecting = null;
      });
    return this.connecting;
  }

  release(): void {
    this.consumers = Math.max(0, this.consumers - 1);
    if (this.consumers === 0) {
      this.teardown();
      this.userId = null;
      this.everConnected = false;
    }
  }

  disconnect(): void {
    this.consumers = 0;
    this.unavailableUntil = 0;
    this.teardown();
    this.userId = null;
    this.everConnected = false;
    this.handlers.clear();
    this.connHandlers.clear();
    this.seenEventIds.clear();
  }

  isConnected(): boolean {
    return this.realtime?.connection.state === 'connected';
  }

  on(type: MessagingEventType, handler: EventHandler): () => void {
    let set = this.handlers.get(type);
    if (!set) { set = new Set(); this.handlers.set(type, set); }
    set.add(handler);
    return () => set!.delete(handler);
  }

  onConnection(handler: ConnectionHandler): () => void {
    this.connHandlers.add(handler);
    return () => this.connHandlers.delete(handler);
  }

  private async connect(apiClient: ApiClient, userId: string): Promise<void> {
    let realtime: Ably.Realtime;
    try {
      realtime = new Ably.Realtime({
        authCallback: (_params, callback) => {
          apiClient
            .post<Record<string, unknown>>(TOKEN_PATH, {}, { authenticated: true })
            .then(t => callback(null, t as never))
            .catch(e => {
              callback(e instanceof Error ? e.message : String(e), null);
              if (ApiError.isApiError(e) && e.httpStatus === 503
                  && e.backendCode === 'REALTIME_UNAVAILABLE') {
                // Switched off server-side: stop the client's retry loop.
                this.unavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
                setTimeout(() => this.teardown(), 0);
              }
            });
        },
        disconnectedRetryTimeout: 5000,
        suspendedRetryTimeout: 15000,
      });
    } catch { return; }

    realtime.connection.on((state) => {
      const recovered = this.everConnected
        && state.current === 'connected'
        && (state.previous === 'disconnected' || state.previous === 'suspended');
      if (state.current === 'connected') this.everConnected = true;
      this.connHandlers.forEach(h => h(state.current === 'connected', recovered));
    });

    const channel = realtime.channels.get(`user:${userId}`);
    // subscribe()'s promise rejects with "Connection closed" when teardown()
    // closes the socket while the attach is still pending — expected, swallow.
    channel.subscribe(msg => {
      try {
        const data = typeof msg.data === 'string'
          ? JSON.parse(msg.data) : (msg.data ?? {});
        const type = (msg.name ?? data.type) as MessagingEventType;
        const eventId = typeof data.eventId === 'string' ? data.eventId : null;
        if (eventId && this.seenEventIds.has(eventId)) return;
        if (eventId) {
          this.seenEventIds.add(eventId);
          if (this.seenEventIds.size > 500) {
            this.seenEventIds.delete(this.seenEventIds.values().next().value!);
          }
        }
        this.handlers.get(type)?.forEach(h => h(data as MessagingEvent));
      } catch { /* malformed — ignore */ }
    }).catch(() => { /* closed mid-attach — teardown already ran */ });

    this.realtime = realtime;
    this.channel = channel;
  }

  private teardown(): void {
    try { this.channel?.unsubscribe(); } catch { /* ok */ }
    try { this.realtime?.close(); } catch { /* ok */ }
    this.channel = null;
    this.realtime = null;
  }
}

export const messagingRealtime = new MessagingRealtime();
