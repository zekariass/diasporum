/**
 * One group's detail (members, settings, my role and notification level)
 * with the admin and member actions. GROUP_UPDATED refetches; a 404 or a
 * GROUP_MEMBERSHIP_CHANGED that takes the viewer out (LEFT / REMOVED) marks
 * the group `gone`, so screens can say so and leave. Reconnect refetches.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useSession } from '@/core/session/session-provider';
import { useMessagingRealtime } from '@/features/messaging/hooks/use-realtime';
import { createGroupsApi } from '../services/groups-api';
import { groupErrorMessage, isGroupGone } from '../utils/group-errors';
import type {
  GroupDetail,
  GroupRole,
  NotificationLevel,
  UpdateGroupRequest,
} from '../types/group-types';

export type GoneReason = 'REMOVED' | 'LEFT' | 'NOT_FOUND';

export function useGroup(groupId: string, options: { enabled?: boolean } = {}) {
  const enabled = options.enabled ?? true;
  const { apiClient } = useSession();
  const realtime = useMessagingRealtime();
  const api = useMemo(() => createGroupsApi(apiClient), [apiClient]);
  const [group, setGroup] = useState<GroupDetail | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState<GoneReason | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const reload = useCallback(async () => {
    try {
      const detail = await api.detail(groupId);
      if (!alive.current) return;
      setGroup(detail);
      setError(null);
    } catch (err) {
      if (!alive.current) return;
      if (isGroupGone(err)) setGone((g) => g ?? 'NOT_FOUND');
      else setError(groupErrorMessage(err));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [api, groupId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (enabled) void reload();
  }, [enabled, reload]);

  useEffect(() => {
    if (!enabled) return;
    const offs = [
      realtime.on('GROUP_UPDATED', (e) => {
        if (e.groupId === groupId) void reload();
      }),
      realtime.on('GROUP_MEMBERSHIP_CHANGED', (e) => {
        if (e.groupId !== groupId) return;
        if (e.status === 'REMOVED' || e.status === 'LEFT') setGone(e.status);
        else void reload();
      }),
      realtime.onConnection((connected, recovered) => {
        if (connected && recovered) void reload();
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [enabled, realtime, groupId, reload]);

  /** Runs an action, then refetches; rejects with the user-facing message. */
  const act = useCallback(async <T,>(run: () => Promise<T>): Promise<T> => {
    try {
      const result = await run();
      void reload();
      return result;
    } catch (err) {
      if (isGroupGone(err)) setGone((g) => g ?? 'NOT_FOUND');
      throw new Error(groupErrorMessage(err));
    }
  }, [reload]);

  const update = useCallback((changes: UpdateGroupRequest) => act(async () => {
    const detail = await api.update(groupId, changes);
    if (alive.current && detail?.id) setGroup(detail);
    return detail;
  }), [act, api, groupId]);

  const setNotificationLevel = useCallback(async (level: NotificationLevel) => {
    const before = group?.notificationLevel;
    setGroup((g) => (g ? { ...g, notificationLevel: level } : g));
    try {
      await api.setNotificationLevel(groupId, level);
    } catch (err) {
      if (alive.current && before) setGroup((g) => (g ? { ...g, notificationLevel: before } : g));
      throw new Error(groupErrorMessage(err));
    }
  }, [api, groupId, group?.notificationLevel]);

  const setRole = useCallback((userId: string, role: GroupRole) => act(async () => {
    const detail = await api.setRole(groupId, userId, role);
    if (alive.current && detail?.id) setGroup(detail);
    return detail;
  }), [act, api, groupId]);

  const removeMember = useCallback((userId: string) => act(() => api.removeMember(groupId, userId)),
    [act, api, groupId]);

  const addMembers = useCallback((userIds: string[]) => act(() => api.addMembers(groupId, userIds)),
    [act, api, groupId]);

  const leave = useCallback(async () => {
    try {
      await api.leave(groupId);
    } catch (err) {
      throw new Error(groupErrorMessage(err));
    }
  }, [api, groupId]);

  const report = useCallback((reason: string, details?: string) =>
    api.reportGroup(groupId, { reason, ...(details ? { details } : {}) }), [api, groupId]);

  return {
    group, loading, error, gone, reload,
    update, setNotificationLevel, setRole, removeMember, addMembers, leave, report,
  };
}
