/**
 * Realtime transport for messaging, notifications and matchmaking: one
 * self-hosted Centrifugo connection per signed-in user.
 *
 * Centrifugo is transport only; REST is the source of truth. Events are
 * metadata hints (MESSAGE_CREATED, TYPING_STARTED, NOTIFICATION_CREATED, ...)
 * that make screens refetch, and a reconnect makes them reload over REST.
 *
 * The backend's POST /api/v1/realtime/token returns a short-lived connection
 * JWT and the websocket URL. The JWT subscribes this connection to its own
 * personal channel `user:{id}` on the server side, so the client never
 * subscribes itself and never publishes. Payloads are JSON objects whose
 * `type` names the event; outbox events also carry an `eventId`.
 */

import {
  Centrifuge,
  State,
  UnauthorizedError,
  type ServerPublicationContext,
  type StateContext,
} from 'centrifuge';

import type { ApiClient } from '@/core/api/api-client';
import { ApiError } from '@/core/api/api-error';

/**
 * After the server says realtime is switched off (503 REALTIME_UNAVAILABLE),
 * refuses this account a token (401/403/404 USER_NOT_FOUND) or answers with
 * something that is not a token, wait this long before trying again instead
 * of retrying every few seconds. REST stays authoritative meanwhile.
 */
const UNAVAILABLE_BACKOFF_MS = 10 * 60_000;

/**
 * Retry delays for the first token, which also carries the websocket URL:
 * until it arrives there is no client whose own backoff could take over
 * (e.g. the app starts offline).
 */
const FIRST_TOKEN_RETRY_MIN_MS = 5_000;
const FIRST_TOKEN_RETRY_MAX_MS = 60_000;

const MAX_SEEN_EVENT_IDS = 500;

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
  | 'NOTIFICATION_CREATED'
  // Group chats (docs/design/group-chats.md §5).
  | 'GROUP_MESSAGE_CREATED'
  | 'GROUP_MESSAGE_DELETED'
  | 'GROUP_READ'
  | 'GROUP_UPDATED'
  | 'GROUP_MEMBERSHIP_CHANGED'
  | 'GROUP_INVITE_CREATED'
  | 'GROUP_TYPING_STARTED'
  | 'GROUP_TYPING_STOPPED';

export interface MessagingEvent {
  type: MessagingEventType;
  eventId?: string;
  matchId?: string;
  conversationId?: string;
  /** GROUP_* events: the group (chat room) the event is about. */
  groupId?: string;
  messageId?: string;
  sequenceNo?: number;
  senderId?: string;
  senderBusinessAccountId?: string;
  createdAt?: string;
  readerId?: string;
  lastReadSeq?: number;
  /** GROUP_MEMBERSHIP_CHANGED: ACTIVE, LEFT or REMOVED. */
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

/** Body of POST /api/v1/realtime/token. */
interface RealtimeToken {
  token: string;
  url: string;
  expiresAt?: string;
}

/** Thrown for a 200 that is not a usable token: retrying soon won't fix it. */
const MALFORMED_TOKEN = new Error('realtime token response is not usable');

async function fetchToken(apiClient: ApiClient): Promise<RealtimeToken> {
  const body = await apiClient.post<Partial<RealtimeToken> | null>(
    TOKEN_PATH, {}, { authenticated: true });
  if (!body || typeof body.token !== 'string' || !body.token
      || typeof body.url !== 'string' || !/^wss?:\/\//i.test(body.url)) {
    throw MALFORMED_TOKEN;
  }
  return { token: body.token, url: body.url };
}

/** Whether the token endpoint's answer means "don't keep trying". */
function stopsRealtime(e: unknown): boolean {
  if (e === MALFORMED_TOKEN) return true;
  if (!ApiError.isApiError(e)) return false;
  switch (e.httpStatus) {
    case 503: return e.backendCode === 'REALTIME_UNAVAILABLE';
    case 401:
    case 403: return true;
    case 404: return e.backendCode === 'USER_NOT_FOUND';
    default: return false;
  }
}

class MessagingRealtime {
  private client: Centrifuge | null = null;
  private userId: string | null = null;
  private connecting: Promise<void> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryDelay = FIRST_TOKEN_RETRY_MIN_MS;
  /** Bumped by teardown(), so late token answers of an old attempt are dropped. */
  private generation = 0;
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
      this.everConnected = false;
    }
    if (this.client || this.connecting || this.retryTimer) {
      return this.connecting ?? Promise.resolve();
    }
    if (Date.now() < this.unavailableUntil) return Promise.resolve();
    return this.start(apiClient, userId);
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
    return this.client?.state === State.Connected;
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

  private start(apiClient: ApiClient, userId: string): Promise<void> {
    const generation = this.generation;
    const attempt = this.connect(apiClient, userId, generation)
      .catch(() => { /* realtime is best-effort; REST stays authoritative */ })
      .finally(() => {
        if (this.connecting === attempt) this.connecting = null;
      });
    this.connecting = attempt;
    return attempt;
  }

  private async connect(
      apiClient: ApiClient, userId: string, generation: number): Promise<void> {
    let first: RealtimeToken;
    try {
      first = await fetchToken(apiClient);
    } catch (e) {
      if (generation !== this.generation) return;
      if (stopsRealtime(e)) {
        this.unavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
      } else {
        this.scheduleRetry(apiClient, userId, generation);
      }
      return;
    }
    if (generation !== this.generation) return;
    this.retryDelay = FIRST_TOKEN_RETRY_MIN_MS;

    const client = new Centrifuge(first.url, {
      token: first.token,
      // Called when the token is about to expire or was refused as expired.
      // UnauthorizedError stops the client; any other error is retried by
      // the SDK with its own backoff.
      getToken: () => this.renewToken(apiClient, generation),
    });
    const channel = `user:${userId}`;
    client.on('state', (ctx: StateContext) => this.onState(ctx));
    client.on('publication', (ctx: ServerPublicationContext) => {
      if (ctx.channel === channel) this.dispatch(ctx.data);
    });
    this.client = client;
    client.connect();
  }

  private async renewToken(apiClient: ApiClient, generation: number): Promise<string> {
    try {
      return (await fetchToken(apiClient)).token;
    } catch (e) {
      if (generation === this.generation && stopsRealtime(e)) {
        this.unavailableUntil = Date.now() + UNAVAILABLE_BACKOFF_MS;
        // Drop the stopped client, so a later acquire() can start afresh.
        setTimeout(() => {
          if (generation === this.generation) this.teardown();
        }, 0);
        throw new UnauthorizedError('realtime refused');
      }
      throw e;
    }
  }

  private scheduleRetry(apiClient: ApiClient, userId: string, generation: number): void {
    if (this.consumers === 0) return;
    const delay = this.retryDelay;
    this.retryDelay = Math.min(delay * 2, FIRST_TOKEN_RETRY_MAX_MS);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (generation !== this.generation) return;
      void this.start(apiClient, userId);
    }, delay);
  }

  /** Handlers must never throw into the SDK: it disconnects for good if they do. */
  private onState({ newState }: StateContext): void {
    const connected = newState === State.Connected;
    // Connected again after having been connected: events may have been
    // missed while away, so consumers reload over REST.
    const recovered = connected && this.everConnected;
    if (connected) this.everConnected = true;
    this.connHandlers.forEach(h => {
      try { h(connected, recovered); } catch { /* a consumer's bug stays local */ }
    });
  }

  private dispatch(raw: unknown): void {
    let data: unknown;
    try {
      data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch { return; /* malformed — ignore */ }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    const event = data as MessagingEvent;
    if (typeof event.type !== 'string') return;
    const eventId = typeof event.eventId === 'string' ? event.eventId : null;
    if (eventId) {
      if (this.seenEventIds.has(eventId)) return;
      this.seenEventIds.add(eventId);
      if (this.seenEventIds.size > MAX_SEEN_EVENT_IDS) {
        this.seenEventIds.delete(this.seenEventIds.values().next().value!);
      }
    }
    this.handlers.get(event.type)?.forEach(h => {
      try { h(event); } catch { /* a consumer's bug stays local */ }
    });
  }

  private teardown(): void {
    this.generation++;
    this.connecting = null;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    this.retryDelay = FIRST_TOKEN_RETRY_MIN_MS;
    const client = this.client;
    this.client = null;
    if (!client) return;
    try {
      client.removeAllListeners('state');
      client.removeAllListeners('publication');
    } catch { /* ok */ }
    try { client.disconnect(); } catch { /* ok */ }
  }
}

export const messagingRealtime = new MessagingRealtime();
