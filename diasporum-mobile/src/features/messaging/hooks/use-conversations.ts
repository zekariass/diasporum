/**
 * Conversation list hook — cursor pagination, refresh, and the incoming
 * message-request inbox (accept/decline).
 *
 * Three ways to (re)load the first page, so the list never jumps or storms:
 *  - `refresh`     pull-to-refresh / first mount: full reset to page one;
 *  - `revalidate`  realtime events, screen focus, becoming the visible tab:
 *                  merges page one into what is already loaded (older pages
 *                  the user scrolled through stay), skipped when a fetch
 *                  just finished;
 *  - `loadMore`    next page.
 * A hook with `enabled: false` (the hidden tab) neither fetches nor reacts to
 * realtime; it only remembers it went stale and catches up when enabled.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { ApiError } from '@/core/api/api-error';
import { useSession } from '@/core/session/session-provider';
import { createMessagingApi } from '../services/messaging-api';
import { useMessagingRealtime } from './use-realtime';
import type {
  ConversationMailbox,
  ConversationSection,
  ConversationView,
  MailboxFilter,
  MessageRequestView,
} from '../types/messaging-types';

interface ConversationsState {
  items: ConversationView[];
  cursor: string | null;
  loading: boolean;
  /** True once the first page request has settled (success or error). */
  loaded: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  requests: MessageRequestView[];
  requestsLoading: boolean;
  actingOnRequest: string | null;
}

const initial: ConversationsState = {
  items: [], cursor: null, loading: false, loaded: false, refreshing: false,
  loadingMore: false, error: null, hasMore: true,
  requests: [], requestsLoading: false, actingOnRequest: null,
};

/** Minimum gap between two background revalidations. */
const REVALIDATE_MIN_GAP_MS = 2000;

type FetchMode = 'append' | 'reset' | 'revalidate';

function message(err: unknown, fallback: string): string {
  return ApiError.isApiError(err) ? err.userMessage : fallback;
}

const activityAt = (c: ConversationView) => Date.parse(c.lastMessageAt ?? c.createdAt) || 0;

/**
 * Folds a freshly fetched first page into the loaded list: the fresh page
 * wins, and already-loaded items that are older than its last row stay (with
 * the cursor that continues after them).
 */
export function mergeFirstPage(
  prev: ConversationView[], fresh: ConversationView[],
  prevCursor: string | null, freshCursor: string | null,
): { items: ConversationView[]; cursor: string | null } {
  if (prev.length <= fresh.length || fresh.length === 0 || freshCursor === null) {
    return { items: fresh, cursor: freshCursor };
  }
  const ids = new Set(fresh.map(c => c.id));
  const tailTime = activityAt(fresh[fresh.length - 1]);
  const tail = prev.filter(c => !ids.has(c.id) && activityAt(c) < tailTime);
  return tail.length > 0
    ? { items: [...fresh, ...tail], cursor: prevCursor }
    : { items: fresh, cursor: freshCursor };
}

export interface UseConversationsOptions {
  /** false for a hidden tab: no fetching or realtime handling until enabled. */
  enabled?: boolean;
  /** Load the incoming message-request list too (default true). */
  requests?: boolean;
}

/**
 * Conversation inbox. `businessAccountId` scopes the list to one business's
 * workspace inbox — server-side enforces messaging-capable membership.
 * `filter` selects derived mailboxes / a section server-side (e.g. DATING for
 * the dating section, `section: 'MARKETPLACE'` for the marketplace tab).
 */
export function useConversations(businessAccountId?: string,
    filter?: MailboxFilter, options: UseConversationsOptions = {}) {
  const { enabled = true, requests: withRequests = true } = options;
  const { apiClient } = useSession();
  const realtime = useMessagingRealtime();
  const api = useMemo(() => createMessagingApi(apiClient), [apiClient]);
  const [state, setState] = useState<ConversationsState>(initial);
  const requestRef = useRef(false);
  // A first-page reload requested while a page is in flight (realtime burst,
  // reconnect) runs right after it instead of being silently dropped.
  const reloadQueued = useRef(false);
  const lastFetchEnd = useRef(0);
  const stale = useRef(false);
  const loadedKey = useRef<string | null>(null);

  // Array props arrive unstable every render — key the filter on its CSV so
  // fetchPage/fetchRequests stay referentially stable between renders.
  const mailboxCsv = filter?.mailbox?.join(',');
  const excludeCsv = filter?.excludeMailbox?.join(',');
  const section: ConversationSection | undefined = filter?.section;
  const stableFilter = useMemo<MailboxFilter | undefined>(() => (
    mailboxCsv || excludeCsv || section ? {
      mailbox: mailboxCsv?.split(',') as ConversationMailbox[],
      excludeMailbox: excludeCsv?.split(',') as ConversationMailbox[],
      section,
    } : undefined
  ), [mailboxCsv, excludeCsv, section]);
  const fetchKey = `${businessAccountId ?? ''}|${mailboxCsv ?? ''}|${excludeCsv ?? ''}|${section ?? ''}`;

  const fetchPage = useCallback(async (cursor: string | null, mode: FetchMode) => {
    if (requestRef.current) {
      if (mode !== 'append') reloadQueued.current = true;
      return;
    }
    requestRef.current = true;
    // Counts from the start so a focus/tab revalidation right after the first
    // load does not fetch the same page twice.
    lastFetchEnd.current = Date.now();
    const append = mode === 'append';
    setState(s => ({ ...s, loading: mode === 'reset', loadingMore: append, error: null }));
    try {
      const page = await api.conversations(cursor ?? undefined, 20, false,
        businessAccountId, stableFilter);
      setState(s => {
        if (append) {
          return {
            ...s,
            items: [...s.items, ...page.items.filter(i => !s.items.some(e => e.id === i.id))],
            cursor: page.nextCursor, hasMore: page.nextCursor !== null,
            loading: false, loaded: true, loadingMore: false, refreshing: false,
          };
        }
        const merged = mode === 'revalidate'
          ? mergeFirstPage(s.items, page.items, s.cursor, page.nextCursor)
          : { items: page.items, cursor: page.nextCursor };
        return {
          ...s, items: merged.items, cursor: merged.cursor,
          hasMore: merged.cursor !== null,
          loading: false, loaded: true, loadingMore: false, refreshing: false,
        };
      });
    } catch (err) {
      setState(s => ({ ...s, loading: false, loaded: true, loadingMore: false,
        refreshing: false, error: message(err, 'Failed to load conversations.') }));
    } finally {
      requestRef.current = false;
      lastFetchEnd.current = Date.now();
      if (reloadQueued.current) {
        reloadQueued.current = false;
        void fetchPage(null, 'revalidate');
      }
    }
  }, [api, businessAccountId, stableFilter]);

  const fetchRequests = useCallback(async () => {
    if (!withRequests) return;
    setState(s => ({ ...s, requestsLoading: true }));
    try {
      const requests = await api.incomingRequests(businessAccountId,
        stableFilter);
      setState(s => ({ ...s, requests, requestsLoading: false }));
    } catch {
      setState(s => ({ ...s, requestsLoading: false }));
    }
  }, [api, businessAccountId, stableFilter, withRequests]);

  const refresh = useCallback(() => {
    setState(s => ({ ...s, refreshing: true, cursor: null, hasMore: true }));
    void fetchPage(null, 'reset');
    void fetchRequests();
  }, [fetchPage, fetchRequests]);

  /** Quiet catch-up: realtime, focus, tab switch. No spinner, no scroll jump. */
  const revalidate = useCallback((force = false) => {
    if (loadedKey.current !== fetchKey) return;          // first load not done yet
    if (!force && Date.now() - lastFetchEnd.current < REVALIDATE_MIN_GAP_MS) return;
    void fetchPage(null, 'revalidate');
    void fetchRequests();
  }, [fetchKey, fetchPage, fetchRequests]);

  const loadMore = useCallback(() => {
    if (state.hasMore && !state.loadingMore && !state.loading && state.cursor) {
      void fetchPage(state.cursor, 'append');
    }
  }, [state, fetchPage]);

  /** Accept or decline an incoming request, then refresh both lists. */
  const respondToRequest = useCallback(async (requestId: string, accept: boolean) => {
    setState(s => ({ ...s, actingOnRequest: requestId }));
    try {
      if (accept) {
        await api.acceptRequest(requestId);
      } else {
        await api.declineRequest(requestId);
      }
      setState(s => ({ ...s, actingOnRequest: null,
        requests: s.requests.filter(r => r.id !== requestId) }));
      void fetchPage(null, 'revalidate');
      void fetchRequests();
    } catch (err) {
      setState(s => ({ ...s, actingOnRequest: null,
        error: message(err, 'Could not respond to the request.') }));
    }
  }, [api, fetchPage, fetchRequests]);

  /**
   * Realtime inbox updates — a new message or status transition refreshes
   * the first page + request inbox (debounced so bursts coalesce), and a
   * reconnect triggers a reconcile since events may have been missed. A
   * hidden tab only records that it is stale.
   */
  useEffect(() => {
    if (!enabled) {
      const mark = () => { stale.current = true; };
      const offs = [
        realtime.on('MESSAGE_CREATED', mark),
        realtime.on('CONVERSATION_UPDATED', mark),
        realtime.on('MATCHMAKING_MATCHED', mark),
        realtime.on('MATCHMAKING_UNMATCHED', mark),
        realtime.on('MATCHMAKING_REVEAL_UPDATED', mark),
      ];
      return () => offs.forEach(off => off());
    }
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void fetchPage(null, 'revalidate');
        void fetchRequests();
      }, 400);
    };
    const offs = [
      realtime.on('MESSAGE_CREATED', schedule),
      realtime.on('CONVERSATION_UPDATED', schedule),
      realtime.on('MATCHMAKING_MATCHED', schedule),
      realtime.on('MATCHMAKING_UNMATCHED', schedule),
      realtime.on('MATCHMAKING_REVEAL_UPDATED', schedule),
      realtime.onConnection((connected, recovered) => {
        if (connected && recovered) schedule();
      }),
    ];
    return () => {
      if (timer) clearTimeout(timer);
      offs.forEach(off => off());
    };
  }, [enabled, realtime, fetchPage, fetchRequests]);

  // First load (and reload when the scope changes); a tab that was hidden
  // while events arrived catches up when it becomes visible again.
  useEffect(() => {
    if (!enabled) return;
    if (loadedKey.current !== fetchKey) {
      loadedKey.current = fetchKey;
      stale.current = false;
      refresh();
    } else if (stale.current) {
      stale.current = false;
      void fetchPage(null, 'revalidate');
      void fetchRequests();
    }
  }, [enabled, fetchKey, refresh, fetchPage, fetchRequests]);

  return { ...state, refresh, revalidate, loadMore, respondToRequest };
}
