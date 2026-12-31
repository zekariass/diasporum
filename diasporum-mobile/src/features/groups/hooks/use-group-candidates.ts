/**
 * People the viewer might add to a (new) group, filtered by name as they
 * type (debounced). `addMode` is display-only: the server re-checks on add.
 */
import { useEffect, useMemo, useRef, useState } from 'react';

import { useSession } from '@/core/session/session-provider';
import { createGroupsApi } from '../services/groups-api';
import { groupErrorMessage } from '../utils/group-errors';
import type { GroupCandidate } from '../types/group-types';
import { t } from '@/core/i18n';

const DEBOUNCE_MS = 250;

export function useGroupCandidates(q: string, groupId?: string) {
  const { apiClient } = useSession();
  const api = useMemo(() => createGroupsApi(apiClient), [apiClient]);
  const [candidates, setCandidates] = useState<GroupCandidate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(0);
  const needle = q.trim();

  useEffect(() => {
    const call = ++latest.current;
    const run = async () => {
      setLoading(true);
      try {
        const found = await api.candidates(needle || undefined, groupId);
        if (call !== latest.current) return;
        setCandidates(Array.isArray(found) ? found : []);
        setError(null);
      } catch (err) {
        if (call !== latest.current) return;
        setError(groupErrorMessage(err, t('groups.candidatesFailed')));
      } finally {
        if (call === latest.current) setLoading(false);
      }
    };
    // The first page loads at once; typing waits for a pause.
    if (!needle && attempt === 0) {
      void run();
      return;
    }
    const timer = setTimeout(() => void run(), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [api, needle, groupId, attempt]);

  return { candidates, loading, error, retry: () => setAttempt((n) => n + 1) };
}
