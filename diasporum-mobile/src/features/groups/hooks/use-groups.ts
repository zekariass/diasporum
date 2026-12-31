/**
 * My groups for the inbox (unpaged, newest activity first) and my pending
 * group invites, kept fresh by realtime hints: any group event refetches
 * (debounced, so bursts coalesce), and so does a reconnect, since events may
 * have been missed. A failed fetch keeps what was there — the DM inbox never
 * breaks because groups didn't load.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { FEATURE_FLAGS } from '@/core/config/feature-flags';
import { useSession } from '@/core/session/session-provider';
import { useMessagingRealtime } from '@/features/messaging/hooks/use-realtime';
import type {
  MessagingEvent,
  MessagingEventType,
} from '@/features/messaging/services/realtime-service';
import { createGroupsApi } from '../services/groups-api';
import type { GroupInvite, GroupSummary } from '../types/group-types';

const DEBOUNCE_MS = 400;

const LIST_EVENTS: MessagingEventType[] = [
  'GROUP_MESSAGE_CREATED', 'GROUP_MESSAGE_DELETED', 'GROUP_READ', 'GROUP_UPDATED',
  'GROUP_MEMBERSHIP_CHANGED',
];
const INVITE_EVENTS: MessagingEventType[] = ['GROUP_INVITE_CREATED', 'GROUP_MEMBERSHIP_CHANGED'];

/**
 * A REST list refreshed on the given realtime events and on reconnect.
 * `enabled: false` (feature off, hidden tab) neither fetches nor listens.
 */
function useLiveList<T>(load: () => Promise<T[]>, events: MessagingEventType[], enabled: boolean,
    accept?: (event: MessagingEvent) => boolean) {
  const realtime = useMessagingRealtime();
  const [items, setItems] = useState<T[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await load();
      if (!alive.current) return;
      setItems(Array.isArray(next) ? next : []);
      setFailed(false);
    } catch {
      if (alive.current) setFailed(true);
    } finally {
      if (alive.current) setLoaded(true);
    }
  }, [load]);

  const eventsKey = events.join(',');
  useEffect(() => {
    if (!enabled) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void refresh(), DEBOUNCE_MS);
    };
    const onEvent = (event: MessagingEvent) => {
      if (!accept || accept(event)) schedule();
    };
    const offs = [
      ...eventsKey.split(',').map((type) => realtime.on(type as MessagingEventType, onEvent)),
      realtime.onConnection((connected, recovered) => {
        if (connected && recovered) schedule();
      }),
    ];
    return () => {
      if (timer) clearTimeout(timer);
      offs.forEach((off) => off());
    };
  }, [enabled, eventsKey, realtime, refresh, accept]);

  // Callers refresh on focus and pull; a disabled list stays untouched.
  const refreshIfEnabled = useCallback(async () => {
    if (enabled) await refresh();
  }, [enabled, refresh]);

  return { items: enabled ? items : [], loaded: enabled ? loaded : true, failed, refresh: refreshIfEnabled };
}

export function useGroups(options: { enabled?: boolean } = {}) {
  const enabled = FEATURE_FLAGS.groupChats && (options.enabled ?? true);
  const { apiClient, session } = useSession();
  const viewerId = session?.me.id;
  const api = useMemo(() => createGroupsApi(apiClient), [apiClient]);
  const load = useCallback(() => api.list(), [api]);
  // Someone else reading changes nothing in my list; my own read clears a count.
  const accept = useCallback((e: MessagingEvent) =>
    e.type !== 'GROUP_READ' || !e.readerId || e.readerId === viewerId, [viewerId]);
  const { items, loaded, failed, refresh } = useLiveList<GroupSummary>(load, LIST_EVENTS, enabled, accept);
  return { groups: items, loaded, failed, refresh };
}

export function useGroupInvites(options: { enabled?: boolean } = {}) {
  const enabled = FEATURE_FLAGS.groupChats && (options.enabled ?? true);
  const { apiClient } = useSession();
  const api = useMemo(() => createGroupsApi(apiClient), [apiClient]);
  const load = useCallback(() => api.invites(), [api]);
  const { items, loaded, refresh } = useLiveList<GroupInvite>(load, INVITE_EVENTS, enabled);
  return { invites: items, loaded, refresh };
}
