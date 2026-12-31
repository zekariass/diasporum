/**
 * A group conversation's messages: newest-first pages (`beforeSeq`),
 * optimistic sends keyed by `clientMessageId` (the server makes them
 * idempotent, so a retry never duplicates), soft deletes, the read cursor,
 * typing, and the "Seen by" summary of the viewer's latest message.
 *
 * Realtime events are hints (docs/design/group-chats.md §5):
 * GROUP_MESSAGE_CREATED merges the newest page, GROUP_MESSAGE_DELETED
 * patches the row, GROUP_READ refreshes "Seen by", GROUP_TYPING_* drives the
 * typing line, and a reconnect reloads.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Crypto from 'expo-crypto';

import { useSession } from '@/core/session/session-provider';
import { useMessagingRealtime } from '@/features/messaging/hooks/use-realtime';
import { createGroupsApi } from '../services/groups-api';
import {
  groupErrorMessage,
  isGroupGone,
  isPermanentGroupSendError,
} from '../utils/group-errors';
import type {
  GroupMessage,
  GroupReplyTo,
  Person,
  SeenView,
} from '../types/group-types';

export interface PendingGroupMessage {
  /** Also the `clientMessageId` sent to the server. */
  localId: string;
  body: string;
  replyTo: GroupReplyTo | null;
  replyToMessageId: string | null;
  mentions: Person[];
  createdAt: string;
  status: 'sending' | 'failed';
}

export type GroupThreadItem =
  | { kind: 'server'; message: GroupMessage }
  | { kind: 'pending'; pending: PendingGroupMessage };

export interface SendOptions {
  replyTo?: GroupMessage | null;
  mentions?: Person[];
}

const TYPING_EXPIRY_MS = 8000;
const TYPING_RESEND_MS = 3000;
const TYPING_IDLE_MS = 5000;
const SEEN_DEBOUNCE_MS = 600;

const bySeqDesc = (a: GroupMessage, b: GroupMessage) => b.sequenceNo - a.sequenceNo;

/** Server rows win over what was loaded before. */
function mergeServer(prev: GroupMessage[], incoming: GroupMessage[]): GroupMessage[] {
  const byId = new Map(prev.map((m) => [m.id, m]));
  incoming.forEach((m) => byId.set(m.id, m));
  return [...byId.values()].sort(bySeqDesc);
}

/** A pending send disappears once its echo (same clientMessageId) arrives. */
function withoutEchoed(pending: PendingGroupMessage[], incoming: GroupMessage[]): PendingGroupMessage[] {
  const echoed = new Set(incoming.map((m) => m.clientMessageId).filter(Boolean));
  return pending.some((p) => echoed.has(p.localId)) ? pending.filter((p) => !echoed.has(p.localId)) : pending;
}

function previewOf(message: GroupMessage): GroupReplyTo {
  return {
    messageId: message.id,
    senderName: message.sender?.displayName ?? null,
    preview: message.body,
    deleted: message.deleted,
  };
}

export function useGroupMessages(groupId: string, viewerId: string, options: { active?: boolean } = {}) {
  const active = options.active ?? true;
  const { apiClient } = useSession();
  const realtime = useMessagingRealtime();
  const api = useMemo(() => createGroupsApi(apiClient), [apiClient]);
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const [pending, setPending] = useState<PendingGroupMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [typing, setTyping] = useState<Record<string, boolean>>({});
  const [seen, setSeen] = useState<(SeenView & { messageId: string }) | null>(null);
  const alive = useRef(true);
  const lastMarked = useRef(0);
  const typingTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const typingSentAt = useRef(0);
  const typingIdle = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const fail = useCallback((err: unknown, fallback?: string) => {
    if (!alive.current) return;
    if (isGroupGone(err)) setGone(true);
    else setError(groupErrorMessage(err, fallback));
  }, []);

  const load = useCallback(async () => {
    try {
      const page = await api.messages(groupId);
      if (!alive.current) return;
      const items = page.items ?? [];
      setMessages((prev) => mergeServer(prev, items));
      setPending((ps) => withoutEchoed(ps, items));
      setHasMore(!!page.hasMore);
      setError(null);
    } catch (err) {
      fail(err);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [api, groupId, fail]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const loadOlder = useCallback(async () => {
    if (!hasMore || loadingOlder || loading || messages.length === 0) return;
    const oldest = messages[messages.length - 1].sequenceNo;
    setLoadingOlder(true);
    try {
      const page = await api.messages(groupId, oldest);
      if (!alive.current) return;
      setMessages((prev) => mergeServer(prev, page.items ?? []));
      setHasMore(!!page.hasMore);
    } catch (err) {
      fail(err);
    } finally {
      if (alive.current) setLoadingOlder(false);
    }
  }, [api, groupId, hasMore, loadingOlder, loading, messages, fail]);

  const newestSeq = messages[0]?.sequenceNo ?? 0;

  // Read cursor: everything on screen is read while the conversation is open.
  useEffect(() => {
    if (!active || newestSeq <= lastMarked.current) return;
    lastMarked.current = newestSeq;
    api.markRead(groupId, newestSeq).catch(() => { /* next view retries */ });
  }, [active, newestSeq, api, groupId]);

  const post = useCallback(async (local: PendingGroupMessage) => {
    try {
      const sent = await api.send(groupId, {
        body: local.body,
        clientMessageId: local.localId,
        ...(local.replyToMessageId ? { replyToMessageId: local.replyToMessageId } : {}),
        ...(local.mentions.length ? { mentionedUserIds: local.mentions.map((p) => p.userId) } : {}),
      });
      if (!alive.current) return;
      if (sent?.id) setMessages((prev) => mergeServer(prev, [sent]));
      setPending((ps) => ps.filter((p) => p.localId !== local.localId));
    } catch (err) {
      if (!alive.current) return;
      const permanent = isPermanentGroupSendError(err);
      setPending((ps) => (permanent
        ? ps.filter((p) => p.localId !== local.localId)
        : ps.map((p) => (p.localId === local.localId ? { ...p, status: 'failed' as const } : p))));
      fail(err);
    }
  }, [api, groupId, fail]);

  const stopTyping = useCallback(() => {
    if (typingIdle.current) clearTimeout(typingIdle.current);
    typingIdle.current = null;
    if (typingSentAt.current) {
      typingSentAt.current = 0;
      void api.typing(groupId, false);
    }
  }, [api, groupId]);

  /** Call on every composer change: sends typing at most every few seconds. */
  const notifyTyping = useCallback((text: string) => {
    if (!text.trim()) {
      stopTyping();
      return;
    }
    const now = Date.now();
    if (now - typingSentAt.current > TYPING_RESEND_MS) {
      typingSentAt.current = now;
      void api.typing(groupId, true);
    }
    if (typingIdle.current) clearTimeout(typingIdle.current);
    typingIdle.current = setTimeout(stopTyping, TYPING_IDLE_MS);
  }, [api, groupId, stopTyping]);

  useEffect(() => () => {
    if (typingIdle.current) clearTimeout(typingIdle.current);
  }, []);

  const send = useCallback(async (body: string, opts: SendOptions = {}) => {
    const text = body.trim();
    if (!text) return;
    stopTyping();
    setError(null);
    const local: PendingGroupMessage = {
      localId: Crypto.randomUUID(),
      body: text,
      replyTo: opts.replyTo ? previewOf(opts.replyTo) : null,
      replyToMessageId: opts.replyTo?.id ?? null,
      mentions: opts.mentions ?? [],
      createdAt: new Date().toISOString(),
      status: 'sending',
    };
    setPending((ps) => [...ps, local]);
    await post(local);
  }, [post, stopTyping]);

  const retry = useCallback(async (localId: string) => {
    const local = pending.find((p) => p.localId === localId);
    if (!local || local.status !== 'failed') return;
    setPending((ps) => ps.map((p) => (p.localId === localId ? { ...p, status: 'sending' as const } : p)));
    await post(local);
  }, [pending, post]);

  const deleteMessage = useCallback(async (messageId: string) => {
    const before = messages.find((m) => m.id === messageId);
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, deleted: true, body: null } : m)));
    try {
      await api.deleteMessage(groupId, messageId);
    } catch (err) {
      if (alive.current && before) {
        setMessages((prev) => prev.map((m) => (m.id === messageId ? before : m)));
      }
      fail(err);
    }
  }, [api, groupId, messages, fail]);

  const report = useCallback((messageId: string, reason: string, details?: string) =>
    api.reportMessage(groupId, messageId, { reason, ...(details ? { details } : {}) }), [api, groupId]);

  // "Seen by" for my newest message.
  const latestOwn = useMemo(
    () => messages.find((m) => m.type === 'TEXT' && !m.deleted && m.sender?.userId === viewerId) ?? null,
    [messages, viewerId],
  );
  const latestOwnId = latestOwn?.id ?? null;
  const loadSeen = useCallback(async (messageId: string) => {
    try {
      const view = await api.seen(groupId, messageId);
      if (!alive.current) return;
      setSeen({ messageId, seenBy: view?.seenBy ?? [], notSeen: view?.notSeen ?? [] });
    } catch { /* the count stays as it was */ }
  }, [api, groupId]);

  useEffect(() => {
    if (!latestOwnId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadSeen(latestOwnId);
  }, [latestOwnId, loadSeen]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ownSeq = latestOwn?.sequenceNo ?? Infinity;
    const offs = [
      realtime.on('GROUP_MESSAGE_CREATED', (e) => {
        if (e.groupId !== groupId) return;
        // A new message from someone ends their typing line.
        const sender = e.senderId;
        if (sender) {
          clearTimeout(typingTimers.current[sender]);
          setTyping((s) => (s[sender] ? { ...s, [sender]: false } : s));
        }
        void load();
      }),
      realtime.on('GROUP_MESSAGE_DELETED', (e) => {
        if (e.groupId !== groupId || !e.messageId) return;
        setMessages((prev) => prev.map((m) => (m.id === e.messageId ? { ...m, deleted: true, body: null } : m)));
      }),
      realtime.on('GROUP_READ', (e) => {
        if (e.groupId !== groupId || !latestOwnId || e.readerId === viewerId) return;
        if (e.lastReadSeq !== undefined && e.lastReadSeq < ownSeq) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void loadSeen(latestOwnId), SEEN_DEBOUNCE_MS);
      }),
      realtime.on('GROUP_TYPING_STARTED', (e) => {
        if (e.groupId !== groupId || !e.userId || e.userId === viewerId) return;
        const uid = e.userId;
        setTyping((s) => ({ ...s, [uid]: true }));
        clearTimeout(typingTimers.current[uid]);
        typingTimers.current[uid] = setTimeout(() => {
          setTyping((s) => ({ ...s, [uid]: false }));
        }, TYPING_EXPIRY_MS);
      }),
      realtime.on('GROUP_TYPING_STOPPED', (e) => {
        if (e.groupId !== groupId || !e.userId) return;
        const uid = e.userId;
        clearTimeout(typingTimers.current[uid]);
        setTyping((s) => ({ ...s, [uid]: false }));
      }),
      realtime.onConnection((connected, recovered) => {
        if (connected && recovered) {
          void load();
          if (latestOwnId) void loadSeen(latestOwnId);
        }
      }),
    ];
    return () => {
      if (timer) clearTimeout(timer);
      offs.forEach((off) => off());
    };
  }, [realtime, groupId, viewerId, load, loadSeen, latestOwnId, latestOwn?.sequenceNo]);

  useEffect(() => {
    const timers = typingTimers.current;
    return () => Object.values(timers).forEach(clearTimeout);
  }, []);

  const items: GroupThreadItem[] = useMemo(() => [
    ...[...pending].reverse().map((p) => ({ kind: 'pending' as const, pending: p })),
    ...messages.map((m) => ({ kind: 'server' as const, message: m })),
  ], [messages, pending]);

  const typingUserIds = useMemo(
    () => Object.entries(typing).filter(([uid, on]) => on && uid !== viewerId).map(([uid]) => uid),
    [typing, viewerId],
  );

  return {
    items,
    messages,
    loading,
    loadingOlder,
    hasMore,
    error,
    gone,
    typingUserIds,
    latestOwn,
    seen: seen && seen.messageId === latestOwnId ? seen : null,
    reload: load,
    loadOlder,
    send,
    retry,
    deleteMessage,
    report,
    notifyTyping,
    dismissError: () => setError(null),
  };
}
