/**
 * "Explore other communities" — read-only list of the other communities the
 * user's origin makes them eligible for. Joining extra communities happens
 * from the Communities tab once the home community is set up.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import { Sheet } from '@/shared/components/sheet';
import { PrimaryButton } from '@/shared/components/primary-button';
import { BorderRadius, Spacing } from '@/shared/theme/spacing';
import { useSession } from '@/core/session/session-provider';
import { ApiError } from '@/core/api/api-error';
import { createCommunityApi } from '@/features/communities/services/community-api';
import type { CommunityView } from '@/features/communities/types/community-types';

export function OtherCommunitiesSheet({
  visible,
  onClose,
  homeCommunityId,
}: {
  visible: boolean;
  onClose: () => void;
  homeCommunityId: string;
}) {
  const theme = useTheme();
  const { apiClient } = useSession();
  const [items, setItems] = useState<CommunityView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await createCommunityApi(apiClient).availableCommunities();
      setItems(res.items.filter((c) => c.active && c.id !== homeCommunityId));
    } catch (e) {
      setError(ApiError.isApiError(e) ? e.userMessage : 'Could not load communities.');
    }
  }, [apiClient, homeCommunityId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (visible && items === null) void load();
  }, [visible, items, load]);

  return (
    <Sheet visible={visible} title="Other communities" onClose={onClose}>
      <ThemedText style={styles.intro} themeColor="textSecondary">
        Your home community is chosen from your countries. Once you&apos;ve joined,
        you can add any of these from the Communities tab.
      </ThemedText>
      {error ? (
        <View style={styles.state}>
          <ThemedText style={{ color: theme.error }}>{error}</ThemedText>
          <PrimaryButton label="Try again" variant="secondary" onPress={() => void load()} />
        </View>
      ) : items === null ? (
        <View style={styles.state}>
          <ActivityIndicator color={theme.primary} />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.state}>
          <ThemedText themeColor="textSecondary" style={styles.center}>
            No other communities yet. More open up as the diaspora grows.
          </ThemedText>
        </View>
      ) : (
        <View style={styles.list}>
          {items.map((c) => (
            <View key={c.id} style={[styles.row, { borderColor: theme.border }]}>
              <View style={[styles.icon, { backgroundColor: theme.primarySurface }]}>
                <Ionicons name="people-outline" size={18} color={theme.primary} />
              </View>
              <View style={styles.rowText}>
                <ThemedText style={styles.name}>{c.name}</ThemedText>
                {c.description ? (
                  <ThemedText numberOfLines={2} style={styles.desc} themeColor="textSecondary">
                    {c.description}
                  </ThemedText>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  intro: { fontSize: 14, lineHeight: 20 },
  state: { paddingVertical: Spacing.four, alignItems: 'center', gap: Spacing.three },
  center: { textAlign: 'center' },
  list: { gap: Spacing.two },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three - 4,
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    padding: Spacing.three - 4,
  },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 2 },
  name: { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  desc: { fontSize: 13, lineHeight: 18 },
});
