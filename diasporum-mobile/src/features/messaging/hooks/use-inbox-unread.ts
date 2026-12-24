/**
 * Unread counts for the inbox chips: Social and Marketplace, and their sum
 * on Unread. Social excludes dating (those chats have their own inbox and
 * badge), so the two numbers add up to the tab-bar Messages badge. Refreshed on focus and, debounced, on realtime
 * message / read / conversation events; a failed call keeps the last value.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { useSession } from '@/core/session/session-provider';
import { createMessagingApi } from '../services/messaging-api';
import { useMessagingRealtime } from './use-realtime';
import type { ConversationSection } from '../types/messaging-types';

export type SectionCounts = Record<ConversationSection, number>;

export function useInboxUnread(): SectionCounts {
  const { apiClient } = useSession();
  const realtime = useMessagingRealtime();
  const api = useMemo(() => createMessagingApi(apiClient), [apiClient]);
  const [counts, setCounts] = useState<SectionCounts>({ SOCIAL: 0, MARKETPLACE: 0 });
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const load = useCallback(async () => {
    const [social, market] = await Promise.allSettled([
      api.unreadCount({ section: 'SOCIAL', excludeMailbox: ['DATING'] }),
      api.unreadCount({ section: 'MARKETPLACE' }),
    ]);
    if (!alive.current) return;
    setCounts(prev => ({
      SOCIAL: social.status === 'fulfilled' ? social.value.total : prev.SOCIAL,
      MARKETPLACE: market.status === 'fulfilled' ? market.value.total : prev.MARKETPLACE,
    }));
  }, [api]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void load(), 500);
    };
    const offs = [
      realtime.on('MESSAGE_CREATED', schedule),
      realtime.on('MESSAGE_READ', schedule),
      realtime.on('CONVERSATION_UPDATED', schedule),
      realtime.onConnection((connected, recovered) => {
        if (connected && recovered) schedule();
      }),
    ];
    return () => {
      if (timer) clearTimeout(timer);
      offs.forEach(off => off());
    };
  }, [realtime, load]);

  return counts;
}
